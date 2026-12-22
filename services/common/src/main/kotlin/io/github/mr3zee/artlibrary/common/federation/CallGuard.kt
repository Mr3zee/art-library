package io.github.mr3zee.artlibrary.common.federation

import io.grpc.Context
import io.grpc.Contexts
import io.grpc.ForwardingServerCall.SimpleForwardingServerCall
import io.grpc.Grpc
import io.grpc.Metadata
import io.grpc.ServerCall
import io.grpc.ServerCallHandler
import io.grpc.ServerInterceptor
import io.grpc.Status
import org.slf4j.LoggerFactory
import java.net.SocketAddress
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit
import kotlin.time.Duration

/** Decides about each call of another instance. It runs on a thread of the server and must not wait for the network. */
internal fun interface CallGuard {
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
    /** The handler runs, and [sign] signs the answer. */
    class Accept(val caller: VerifiedCaller, val sign: (AnswerSummary) -> Metadata) : GuardDecision

    /** The handler doesn't run. Without [sign], the answer has no signature. */
    class Reject(
        val status: Status,
        val trailers: Metadata = Metadata(),
        val sign: ((AnswerSummary) -> Metadata)? = null,
    ) : GuardDecision
}

/** The instance that signed the request. A handler gets it with [current]. */
internal data class VerifiedCaller(val domain: String, val key: InstancePublicKey) {
    companion object {
        internal val CONTEXT: Context.Key<VerifiedCaller> = Context.key("federation-caller")

        fun current(): VerifiedCaller = checkNotNull(CONTEXT.get()) { "This isn't a call of another instance." }
    }
}

/** Runs [guard] when the request is complete, then the handler, and signs the end of the answer. */
internal class GuardInterceptor(private val guard: CallGuard, private val limits: (method: String) -> CallLimits) :
    ServerInterceptor {
    fun wrap(handler: ServerCallHandler<ByteArray, ByteArray>) =
        ServerCallHandler<ByteArray, ByteArray> { call, headers -> start(call, headers, handler) }

    /** The messages must be byte arrays, see [ByteArrayMarshaller]. */
    @Suppress("UNCHECKED_CAST")
    override fun <Request, Response> interceptCall(
        call: ServerCall<Request, Response>,
        headers: Metadata,
        next: ServerCallHandler<Request, Response>,
    ): ServerCall.Listener<Request> = start(
        call as ServerCall<ByteArray, ByteArray>,
        headers,
        next as ServerCallHandler<ByteArray, ByteArray>,
    ) as ServerCall.Listener<Request>

    private fun start(
        call: ServerCall<ByteArray, ByteArray>,
        headers: Metadata,
        next: ServerCallHandler<ByteArray, ByteArray>,
    ): ServerCall.Listener<ByteArray> {
        val limit = limits(call.methodDescriptor.fullMethodName)
        val answer = SignedCall(call, limit.compressed)
        // The second one is never valid. Without the request for it, a caller with two messages waits for the time limit.
        call.request(2)
        return GuardListener(answer, headers, next, limit.time)
    }

    private inner class GuardListener(
        private val call: SignedCall,
        private val headers: Metadata,
        private val next: ServerCallHandler<ByteArray, ByteArray>,
        time: Duration,
    ) : ServerCall.Listener<ByteArray>() {
        private var message: ByteArray? = null

        @Volatile
        private var handler: ServerCall.Listener<ByteArray>? = null
        private val timer = timeLimits.schedule(::expire, time.inWholeMilliseconds, TimeUnit.MILLISECONDS)

        private fun expire() {
            call.close(Status.DEADLINE_EXCEEDED, Metadata())
            handler?.onCancel()
        }

        override fun onMessage(message: ByteArray) {
            if (this.message == null) this.message = message
            else call.close(Status.UNAUTHENTICATED, Metadata())
        }

        override fun onHalfClose() {
            if (call.isClosed) return
            val message = message ?: return call.close(Status.UNAUTHENTICATED, Metadata())
            val path = "/${call.methodDescriptor.fullMethodName}"
            val address = call.attributes.get(Grpc.TRANSPORT_ATTR_REMOTE_ADDR)
            val decision = try {
                guard.check(IncomingCall(path, headers, message, address))
            } catch (e: Exception) {
                log.error("The check of the call {} failed", path, e)
                GuardDecision.Reject(Status.INTERNAL)
            }
            when (decision) {
                is GuardDecision.Reject -> {
                    decision.sign?.let(call::signWith)
                    call.close(decision.status, decision.trailers)
                }

                is GuardDecision.Accept -> {
                    call.signWith(decision.sign)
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
            } catch (e: Exception) {
                log.debug("A request isn't a valid message", e)
                call.close(Status.INVALID_ARGUMENT, Metadata())
                handler.onCancel()
                return
            }
            handler.onHalfClose()
            // The time limit can end before the handler exists.
            if (call.isClosed) handler.onCancel()
        }

        override fun onReady() {
            handler?.onReady()
        }

        override fun onCancel() {
            timer.cancel(false)
            handler?.onCancel()
        }

        override fun onComplete() {
            timer.cancel(false)
            handler?.onComplete()
        }
    }

    private companion object {
        val log = LoggerFactory.getLogger(GuardInterceptor::class.java)

        val timeLimits = ScheduledThreadPoolExecutor(1) { task ->
            Thread(task, "federation-time-limits").apply { isDaemon = true }
        }.apply { removeOnCancelPolicy = true }
    }
}

/** Adds the signature to the trailers. After the first [close], it ignores the handler, which can end later. */
private class SignedCall(call: ServerCall<ByteArray, ByteArray>, private val compressed: Boolean) :
    SimpleForwardingServerCall<ByteArray, ByteArray>(call) {
    private val digest = AnswerDigest()
    private var sign: ((AnswerSummary) -> Metadata)? = null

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
        if (compressed) setCompression("gzip")
        super.sendHeaders(headers)
    }

    @Synchronized
    override fun sendMessage(message: ByteArray) {
        if (isClosed) return
        digest.add(message)
        super.sendMessage(message)
    }

    @Synchronized
    override fun close(status: Status, trailers: Metadata) {
        if (isClosed) return
        isClosed = true
        val signature = sign?.let { sign -> digest.finish(status, trailers)?.let(sign) }
        super.close(status, Metadata().apply { merge(trailers); signature?.let(::merge) })
    }
}
