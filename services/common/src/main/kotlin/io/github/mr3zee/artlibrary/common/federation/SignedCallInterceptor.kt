package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.common.SafeMessage
import io.grpc.CallOptions
import io.grpc.Channel
import io.grpc.ClientCall
import io.grpc.ClientInterceptor
import io.grpc.Deadline
import io.grpc.Metadata
import io.grpc.MethodDescriptor
import io.grpc.Status
import io.grpc.SynchronizationContext
import kotlinx.coroutines.ThreadContextElement
import kotlinx.coroutines.asContextElement
import org.slf4j.LoggerFactory
import java.util.concurrent.TimeUnit
import kotlin.coroutines.cancellation.CancellationException

/** Signs a request and checks its answer. Each call can have another key of the other instance. */
internal fun interface CallSigner {
    /**
     * @param path the path of the call, with `/` at the start
     * @param message the bytes that the client sends
     */
    fun sign(path: String, message: ByteArray): SignedRequest
}

/**
 * @property headers the headers with the signature
 * @property owner the registrable domain of the other instance, for its part of the memory
 * @property namesAnotherKey tells if the trailers have the ID of another key of the other instance
 * @property held gets the memory of a verified answer. `null`: the memory is free at the end of the call.
 * @property verify tells if the trailers have a valid signature of the answer
 */
internal class SignedRequest(
    val headers: Metadata,
    val owner: String = "",
    val namesAnotherKey: (trailers: Metadata) -> Boolean = { false },
    val held: HeldAnswer? = null,
    val verify: (answer: AnswerSummary, trailers: Metadata) -> Boolean,
)

/** The memory of an answer after its call. The code still uses the parsed objects, so the memory stays reserved until [release]. */
internal class HeldAnswer {
    private var releases: MutableList<() -> Unit>? = mutableListOf()

    /** Calls [release] at the end, or now when the end is over. */
    fun keep(release: () -> Unit) {
        synchronized(this) { releases?.add(release) } ?: release()
    }

    fun release() {
        val all = synchronized(this) { releases.orEmpty().also { releases = null } }
        all.forEach { it() }
    }
}

private val currentSigner = ThreadLocal<CallSigner?>()

/** Use it with `withContext` around a call, also around the collection of a stream. */
internal fun CallSigner.asContextElement(): ThreadContextElement<CallSigner?> = currentSigner.asContextElement(this)

/**
 * The answer has no valid signature, or it breaks a limit. It proves nothing about the other instance.
 *
 * @property status the status that arrived, or the local reason. Its text isn't for a user.
 * @property trailers the trailers that arrived, for example with `art-library-reason`
 * @property namesAnotherKey the answer has the ID of another key of the other instance
 */
internal class UnverifiedAnswerException(
    val status: Status,
    val trailers: Metadata,
    val namesAnotherKey: Boolean = false,
) :
    Exception("The answer has no valid signature: ${status.code}"), SafeMessage

/** The other instance signed the status of a call that [signer] signed. Only the check of the signature makes it. */
internal class SignedAnswerProof(val signer: CallSigner) : Exception("The other instance signed this status.")

/**
 * Serializes the request one time, and signs and sends these bytes. It holds the complete answer until the check of the
 * signature, so no code sees a part of an answer that isn't valid.
 *
 * @param memory for all answers that the clients of this instance hold
 */
internal class SignedCallInterceptor(
    private val limits: (method: String) -> CallLimits,
    private val memory: MemoryBudget,
    private val clock: FederationClock,
) : ClientInterceptor {
    override fun <Request, Response> interceptCall(
        method: MethodDescriptor<Request, Response>,
        options: CallOptions,
        next: Channel,
    ): ClientCall<Request, Response> {
        val signer = checkNotNull(currentSigner.get()) { "The call ${method.fullMethodName} has no signer." }
        val limit = limits(method.fullMethodName)
        val onBytes = method.toBuilder(ByteArrayMarshaller, ByteArrayMarshaller).build()
        val own = Deadline.after(limit.time.inWholeMilliseconds, TimeUnit.MILLISECONDS)
        val timed = options.withDeadline(options.deadline?.minimum(own) ?: own)
        return SignedClientCall(method, next.newCall(onBytes, timed), signer, limit, memory, clock)
    }
}

private class SignedClientCall<Request, Response>(
    private val method: MethodDescriptor<Request, Response>,
    private val call: ClientCall<ByteArray, ByteArray>,
    private val signer: CallSigner,
    private val limit: CallLimits,
    private val memory: MemoryBudget,
    private val clock: FederationClock,
) : ClientCall<Request, Response>() {
    /** Guards all state below and calls the listener. */
    private val sequential = SynchronizationContext { _, e ->
        log.error("The call {} failed", method.fullMethodName, e)
        if (isStarted) call.cancel("The call failed", e)
        endUnverified(Status.INTERNAL, Metadata())
    }

    private lateinit var listener: Listener<Response>
    private lateinit var headers: Metadata
    private var isStarted = false
    private var demand = 0L
    private var verified: VerifiedAnswer? = null
    private var isEnded = false

    /** The part of [memory] that this call holds for [owner]. */
    private var reserved = 0L
    private var owner = ""
    private var held: HeldAnswer? = null

    private class VerifiedAnswer(val messages: ArrayDeque<ByteArray>, val status: Status, val trailers: Metadata)

    override fun start(listener: Listener<Response>, headers: Metadata) = sequential.execute {
        this.listener = listener
        this.headers = headers
    }

    override fun sendMessage(message: Request) {
        val bytes = method.streamRequest(message).use { it.readBytes() }
        require(bytes.size <= FederationLimits.REQUEST_BYTES) { "The request has ${bytes.size} bytes." }
        val request = signer.sign("/${method.fullMethodName}", bytes)
        sequential.execute {
            check(!isStarted) { "A call between instances has one request message." }
            if (isEnded) return@execute
            isStarted = true
            owner = request.owner
            held = request.held
            headers.merge(request.headers)
            call.start(AnswerListener(request), headers)
            call.request(1)
            call.sendMessage(bytes)
        }
    }

    override fun halfClose() = sequential.execute {
        if (isStarted) call.halfClose()
    }

    override fun request(count: Int) = sequential.execute {
        demand += count
        deliver()
    }

    override fun cancel(message: String?, cause: Throwable?) = sequential.execute {
        if (isStarted) call.cancel(message, cause)
        // Before the start and after the end of the stream, the transport doesn't report the end.
        if (!isStarted || verified != null) end(Status.CANCELLED.withDescription(message).withCause(cause), Metadata())
    }

    private fun deliver() {
        val answer = verified ?: return
        while (demand > 0 && !isEnded) {
            val message = answer.messages.removeFirstOrNull() ?: break
            demand--
            val parsed = try {
                method.parseResponse(message.inputStream())
            } catch (e: Exception) {
                log.debug("A signed answer isn't a valid message", e)
                return endUnverified(Status.INTERNAL, answer.trailers)
            }
            listener.onMessage(parsed)
        }
        if (answer.messages.isEmpty()) end(answer.status, answer.trailers)
    }

    private fun endUnverified(status: Status, trailers: Metadata, namesAnotherKey: Boolean = false) = end(
        Status.UNAVAILABLE.withCause(UnverifiedAnswerException(status, trailers, namesAnotherKey)), Metadata(),
    )

    private fun releaseAll() {
        val bytes = reserved
        reserved = 0
        val held = held
        if (verified == null || held == null) memory.release(bytes, owner) else held.keep { memory.release(bytes, owner) }
    }

    private fun end(status: Status, trailers: Metadata) {
        if (isEnded) return
        isEnded = true
        try {
            releaseAll()
        } finally {
            // Without this call, the code of the caller waits forever.
            listener.onClose(status, trailers)
        }
    }

    private inner class AnswerListener(private val request: SignedRequest) : Listener<ByteArray>() {
        private val messages = ArrayDeque<ByteArray>()
        private val digest = AnswerDigest()
        private var size = 0L
        private var cancelTimer: () -> Unit = {}

        /** The local reason for the end. */
        private var failure: Status? = null

        private fun fail(status: Status) {
            if (failure != null || verified != null || isEnded) return
            failure = status
            cancelTimer()
            messages.clear()
            releaseAll()
            call.cancel("The answer breaks a limit: ${status.code}", null)
        }

        override fun onMessage(message: ByteArray) = sequential.execute {
            if (failure != null || isEnded) return@execute
            cancelTimer()
            size += message.size
            if (size > limit.answerBytes || messages.size == limit.answerMessages) {
                return@execute fail(Status.RESOURCE_EXHAUSTED)
            }
            val needed = limit.memoryOf(message) ?: return@execute fail(Status.INTERNAL)
            if (reserved + needed > limit.answerMemory || !memory.tryReserve(needed, owner)) return@execute fail(Status.RESOURCE_EXHAUSTED)
            reserved += needed
            digest.add(message)
            messages += message
            limit.timeBetweenMessages?.let { time ->
                cancelTimer = clock.schedule(time) { sequential.execute { fail(Status.DEADLINE_EXCEEDED) } }
            }
            call.request(1)
        }

        override fun onClose(status: Status, trailers: Metadata) = sequential.execute {
            cancelTimer()
            val failure = failure
            when {
                isEnded -> Unit
                failure != null -> endUnverified(failure, Metadata())
                // The own code canceled the call.
                status.cause is CancellationException -> end(status, Metadata())
                !isVerified(status, trailers) -> endUnverified(status, trailers, request.namesAnotherKey(trailers))
                else -> {
                    // The signature doesn't cover the headers and the text of the status.
                    listener.onHeaders(Metadata())
                    val code = Status.fromCode(status.code)
                    val signed = if (code.isOk) code else code.withCause(SignedAnswerProof(signer))
                    verified = VerifiedAnswer(messages, signed, signedPart(trailers))
                    deliver()
                }
            }
        }

        /** The time to wait has no signature, but it has a limit. */
        private fun signedPart(trailers: Metadata) = Metadata().apply {
            trailers.single(FederationMetadata.REASON)?.let { put(FederationMetadata.REASON, it) }
            trailers.retryAfter()?.let { put(FederationMetadata.RETRY_AFTER, it.inWholeSeconds.toString()) }
        }

        private fun isVerified(status: Status, trailers: Metadata): Boolean =
            digest.finish(status, trailers)?.let { request.verify(it, trailers) } == true
    }

    private companion object {
        val log = LoggerFactory.getLogger(SignedCallInterceptor::class.java)
    }
}
