package io.github.mr3zee.artlibrary.common.federation

import io.grpc.Context
import io.grpc.Contexts
import io.grpc.ForwardingServerCall.SimpleForwardingServerCall
import io.grpc.Grpc
import io.grpc.InternalMetadata
import io.grpc.Metadata
import io.grpc.ServerCall
import io.grpc.ServerCallHandler
import io.grpc.ServerInterceptor
import io.grpc.Status
import io.grpc.SynchronizationContext
import org.slf4j.LoggerFactory
import java.net.SocketAddress
import java.util.concurrent.Executor
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

/** Decides about each call of another instance. It runs on a thread of the server and must not wait for the network. */
internal fun interface CallGuard {
    /** Decides at the start of a call, before the message arrives. `null` means that the call can continue. */
    fun start(headers: Metadata, address: SocketAddress?): GuardDecision.Reject? = null

    /** Decides when the request is complete. */
    fun check(call: IncomingCall): GuardDecision
}

/**
 * A complete request, before a handler sees it.
 *
 * @property path the path of the call, with `/` at the start
 * @property message the bytes that the caller sent
 * @property address the other end of the connection, which is the reverse proxy
 */
internal class IncomingCall(val path: String, val headers: Metadata, val message: ByteArray, val address: SocketAddress?)

internal sealed interface GuardDecision {
    /** The handler runs, and [sign] signs the answer. [onEnd] runs one time at the end of the call. */
    class Accept(
        val caller: VerifiedCaller,
        val onEnd: () -> Unit = {},
        val sign: (AnswerSummary) -> Metadata,
    ) : GuardDecision

    /** The handler doesn't run. Without [sign], the answer has no signature. [afterAnswer] runs when the answer is sent. */
    class Reject(
        val status: Status,
        val trailers: Metadata = Metadata(),
        val sign: ((AnswerSummary) -> Metadata)? = null,
        val afterAnswer: () -> Unit = {},
    ) : GuardDecision
}

/**
 * The instance that signed the request. A handler gets it with [current].
 *
 * @property key the key of the signature. For a call with a friendship, it must be the key of this friendship.
 */
class VerifiedCaller internal constructor(val domain: FederationDomain, val key: InstancePublicKey) {
    override fun equals(other: Any?) = other is VerifiedCaller && domain == other.domain && key == other.key
    override fun hashCode() = 31 * domain.hashCode() + key.hashCode()
    override fun toString() = "$domain#${key.id}"

    companion object {
        internal val CONTEXT: Context.Key<VerifiedCaller> = Context.key("federation-caller")

        /** Works in each handler of [federationServer]. */
        fun current(): VerifiedCaller = checkNotNull(CONTEXT.get()) { "This isn't a call of another instance." }
    }
}

/**
 * The limits for requests that aren't complete. All callers share them, because nothing proves the caller at this time.
 *
 * @property time the time to send the request
 * @property calls all calls of the server together. Each one can hold two messages of 64 KiB. For one more call, the server
 *   ends the oldest one. An honest request is complete after a short time, so slow strangers can't keep all places.
 */
internal data class UncheckedLimits(val time: Duration, val calls: Int)

/**
 * Runs [guard] when the request is complete, then the handler, and signs the end of the answer.
 *
 * @param executor for the time limits. It is the executor of the server.
 */
internal class GuardInterceptor(
    private val guard: CallGuard,
    private val limits: (method: String) -> CallLimits,
    private val unchecked: UncheckedLimits,
    private val clock: FederationClock,
    private val executor: Executor,
) : ServerInterceptor {
    private val uncheckedCalls = UncheckedCalls(unchecked.calls)
    private val log = LimitedLog(LoggerFactory.getLogger(GuardInterceptor::class.java), clock)

    /** [path] is the name that the caller sent, because the method can have another one. */
    fun wrap(path: String, handler: ServerCallHandler<ByteArray, ByteArray>) =
        ServerCallHandler<ByteArray, ByteArray> { call, headers -> start(call, path, headers, handler) }

    /** The messages must be byte arrays, see [ByteArrayMarshaller]. */
    @Suppress("UNCHECKED_CAST")
    override fun <Request, Response> interceptCall(
        call: ServerCall<Request, Response>,
        headers: Metadata,
        next: ServerCallHandler<Request, Response>,
    ): ServerCall.Listener<Request> = start(
        call as ServerCall<ByteArray, ByteArray>,
        call.methodDescriptor.fullMethodName,
        headers,
        next as ServerCallHandler<ByteArray, ByteArray>,
    ) as ServerCall.Listener<Request>

    private fun start(
        call: ServerCall<ByteArray, ByteArray>,
        path: String,
        headers: Metadata,
        next: ServerCallHandler<ByteArray, ByteArray>,
    ): ServerCall.Listener<ByteArray> {
        val limit = limits(call.methodDescriptor.fullMethodName)
        val answer = SignedCall(call, limit, log)
        val rejection = try {
            guard.start(headers, call.attributes.get(Grpc.TRANSPORT_ATTR_REMOTE_ADDR))
                ?: GuardDecision.Reject(Status.RESOURCE_EXHAUSTED)
                    .takeIf { size(path, call.authority, headers) > FederationLimits.REQUEST_HEADER_BYTES }
        } catch (e: Exception) {
            log.write { error("The check at the start of a call failed", e) }
            generalRejection()
        }
        if (rejection != null) {
            answer.close(rejection.status, rejection.trailers)
            return object : ServerCall.Listener<ByteArray>() {}
        }
        val listener = GuardListener(answer, "/$path", headers, next, limit)
        uncheckedCalls.add(listener)?.evict()
        // The second one is never valid. Without the request for it, a caller with two messages waits for the time limit.
        call.request(2)
        return listener
    }

    /** All callbacks and time limits of one call run one after the other. */
    private inner class GuardListener(
        private val call: SignedCall,
        private val path: String,
        private val headers: Metadata,
        private val next: ServerCallHandler<ByteArray, ByteArray>,
        private val limit: CallLimits,
    ) : ServerCall.Listener<ByteArray>() {
        private val sequential = SynchronizationContext { _, e ->
            log.write { error("A call of another instance failed", e) }
            end(Status.INTERNAL)
        }
        private var message: ByteArray? = null
        private var handler: ServerCall.Listener<ByteArray>? = null
        private var onEnd: () -> Unit = {}
        private var cancelTimer = startTimer(unchecked.time)
        private val reset = StreamReset.current()

        private fun startTimer(time: Duration): () -> Unit = clock.schedule(time) {
            executor.execute { sequential.execute { end(Status.DEADLINE_EXCEEDED) } }
        }

        private fun end(status: Status, trailers: Metadata = Metadata()) {
            uncheckedCalls.remove(this)
            cancelTimer()
            message = null
            call.close(status, trailers)
            handler?.onCancel()
            // The end of the answer waits behind the messages. With a peer that doesn't read, it waits forever.
            cancelTimer = clock.schedule(RESET_TIME) { reset?.run() }
        }

        fun evict() = executor.execute {
            sequential.execute { end(FederationError.RATE_LIMITED.toStatus(), FederationError.RATE_LIMITED.toTrailers()) }
        }

        override fun onMessage(message: ByteArray) = sequential.execute {
            if (call.isClosed) return@execute
            if (this.message == null) this.message = message else end(Status.UNAUTHENTICATED)
        }

        override fun onHalfClose() = sequential.execute {
            if (call.isClosed) return@execute
            uncheckedCalls.remove(this)
            cancelTimer()
            val message = message ?: return@execute end(Status.UNAUTHENTICATED)
            this.message = null
            val decision = try {
                guard.check(IncomingCall(path, headers, message, call.attributes.get(Grpc.TRANSPORT_ATTR_REMOTE_ADDR)))
            } catch (e: Exception) {
                log.write { error("The check of a call failed", e) }
                generalRejection()
            }
            when (decision) {
                is GuardDecision.Reject -> {
                    decision.sign?.let(call::signWith)
                    call.close(decision.status, decision.trailers)
                    decision.afterAnswer()
                }

                is GuardDecision.Accept -> {
                    onEnd = decision.onEnd
                    call.signWith(decision.sign)
                    cancelTimer = startTimer(limit.time)
                    runHandler(decision.caller, message)
                }
            }
        }

        private fun runHandler(caller: VerifiedCaller, message: ByteArray) {
            val context = Context.current().withValue(VerifiedCaller.CONTEXT, caller)
            val handler = Contexts.interceptCall(context, call, headers, next)
            this.handler = handler
            try {
                handler.onMessage(message)
            } catch (_: Exception) {
                return end(Status.INVALID_ARGUMENT)
            }
            handler.onHalfClose()
        }

        override fun onReady() = sequential.execute {
            handler?.onReady()
        }

        override fun onCancel() = sequential.execute {
            finish()
            handler?.onCancel()
        }

        override fun onComplete() = sequential.execute {
            finish()
            handler?.onComplete()
        }

        /** The transport calls [onCancel] or [onComplete] one time, also after [end]. */
        private fun finish() {
            uncheckedCalls.remove(this)
            cancelTimer()
            onEnd()
            onEnd = {}
        }
    }

    /** The calls whose request isn't complete, in the order of their start. */
    private class UncheckedCalls(private val limit: Int) {
        private val calls = LinkedHashSet<GuardListener>()

        /** Returns the call that lost its place. */
        @Synchronized
        fun add(call: GuardListener): GuardListener? {
            val oldest = if (calls.size == limit) calls.first().also(calls::remove) else null
            calls += call
            return oldest
        }

        @Synchronized
        fun remove(call: GuardListener) {
            calls -= call
        }
    }

    internal companion object {
        /** The time for the end of an answer after the time limit. */
        val RESET_TIME: Duration = 2.seconds

        /** Counts as HTTP/2 does: 32 bytes for each header in addition to its name and value (RFC 9113, section 6.5.2). */
        private fun size(path: String, authority: String?, headers: Metadata): Long {
            val fields = InternalMetadata.serialize(headers)
            return fields.sumOf { it.size.toLong() } + (fields.size / 2 + 2) * 32L + path.length + (authority?.length ?: 0)
        }

        /** The one answer for all failures before a valid signature. */
        fun generalRejection(afterAnswer: () -> Unit = {}) =
            GuardDecision.Reject(Status.UNAUTHENTICATED, afterAnswer = afterAnswer)
    }
}

/** Adds the signature to the trailers. After the first [close], it ignores the handler, which can end later. */
private class SignedCall(
    call: ServerCall<ByteArray, ByteArray>,
    private val limit: CallLimits,
    private val log: LimitedLog,
) : SimpleForwardingServerCall<ByteArray, ByteArray>(call) {
    private val digest = AnswerDigest()
    private var sign: ((AnswerSummary) -> Metadata)? = null
    private var messages = 0
    private var size = 0L

    @get:Synchronized
    var isClosed = false
        private set

    @Synchronized
    fun signWith(sign: (AnswerSummary) -> Metadata) {
        this.sign = sign
    }

    @Synchronized
    override fun sendHeaders(headers: Metadata) {
        if (isClosed) return
        if (limit.compressed) setCompression("gzip")
        super.sendHeaders(headers)
    }

    @Synchronized
    override fun sendMessage(message: ByteArray) {
        if (isClosed) return
        messages++
        size += message.size
        val isTooLarge = message.size > FederationLimits.ANSWER_MESSAGE_BYTES || size > limit.answerBytes ||
            messages > limit.answerMessages
        if (isTooLarge) {
            log.write { error("The answer to {} breaks a limit of the contract", methodDescriptor.fullMethodName) }
            // kotlinx-rpc ends the handler and closes the call with this status.
            throw Status.INTERNAL.asRuntimeException()
        }
        digest.add(message)
        super.sendMessage(message)
    }

    /** The text of [status] isn't signed and can have internal data, so it stays here. */
    @Synchronized
    override fun close(status: Status, trailers: Metadata) {
        if (isClosed) return
        isClosed = true
        val signature = try {
            sign?.let { sign ->
                sign(checkNotNull(digest.finish(status, trailers)) { "The trailers have the reason two times." })
            }
        } catch (e: Exception) {
            log.write { error("The signature of an answer failed", e) }
            return super.close(Status.INTERNAL, Metadata())
        }
        super.close(Status.fromCode(status.code), Metadata().apply { merge(trailers); signature?.let(::merge) })
    }
}
