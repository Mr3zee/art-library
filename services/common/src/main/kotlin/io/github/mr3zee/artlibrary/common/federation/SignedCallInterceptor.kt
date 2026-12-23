package io.github.mr3zee.artlibrary.common.federation

import io.grpc.CallOptions
import io.grpc.Channel
import io.grpc.ClientCall
import io.grpc.ClientInterceptor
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
 * @property verify tells if the trailers have a valid signature of the answer
 */
internal class SignedRequest(val headers: Metadata, val verify: (answer: AnswerSummary, trailers: Metadata) -> Boolean)

private val currentSigner = ThreadLocal<CallSigner?>()

/** Use it with `withContext` around a call, also around the collection of a stream. */
internal fun CallSigner.asContextElement(): ThreadContextElement<CallSigner?> = currentSigner.asContextElement(this)

/**
 * The answer has no valid signature, or it breaks a limit. It proves nothing about the other instance.
 *
 * @property status the status that arrived, or the local reason. Its text isn't for a user.
 * @property trailers the trailers that arrived, for example with `art-library-reason`
 */
internal class UnverifiedAnswerException(val status: Status, val trailers: Metadata) :
    Exception("The answer has no valid signature: ${status.code}")

/**
 * Serializes the request one time, and signs and sends these bytes. It holds the complete answer until the check of the
 * signature, so no code sees a part of an answer that isn't valid.
 */
internal class SignedCallInterceptor(private val limits: (method: String) -> CallLimits) : ClientInterceptor {
    override fun <Request, Response> interceptCall(
        method: MethodDescriptor<Request, Response>,
        options: CallOptions,
        next: Channel,
    ): ClientCall<Request, Response> {
        val signer = checkNotNull(currentSigner.get()) { "The call ${method.fullMethodName} has no signer." }
        val limit = limits(method.fullMethodName)
        val onBytes = method.toBuilder(ByteArrayMarshaller, ByteArrayMarshaller).build()
        val timed = options.withDeadlineAfter(limit.time.inWholeMilliseconds, TimeUnit.MILLISECONDS)
        return SignedClientCall(method, next.newCall(onBytes, timed), signer, limit)
    }
}

private class SignedClientCall<Request, Response>(
    private val method: MethodDescriptor<Request, Response>,
    private val call: ClientCall<ByteArray, ByteArray>,
    private val signer: CallSigner,
    private val limit: CallLimits,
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
        if (isStarted) call.cancel(message, cause) else end(Status.CANCELLED.withDescription(message).withCause(cause), Metadata())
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

    private fun endUnverified(status: Status, trailers: Metadata) =
        end(Status.UNAVAILABLE.withCause(UnverifiedAnswerException(status, trailers)), Metadata())

    private fun end(status: Status, trailers: Metadata) {
        if (isEnded) return
        isEnded = true
        listener.onClose(status, trailers)
    }

    private inner class AnswerListener(private val request: SignedRequest) : Listener<ByteArray>() {
        private val messages = ArrayDeque<ByteArray>()
        private val digest = AnswerDigest()
        private var size = 0L
        private var isTooLarge = false

        override fun onMessage(message: ByteArray) {
            if (isTooLarge) return
            size += message.size
            if (size > limit.answerBytes || messages.size == limit.answerMessages) {
                isTooLarge = true
                messages.clear()
                call.cancel("The answer is too large", null)
                return
            }
            digest.add(message)
            messages += message
            call.request(1)
        }

        override fun onClose(status: Status, trailers: Metadata) = sequential.execute {
            when {
                isTooLarge -> endUnverified(Status.RESOURCE_EXHAUSTED, Metadata())
                // The own code canceled the call.
                status.cause is CancellationException -> end(status, Metadata())
                !isVerified(status, trailers) -> endUnverified(status, trailers)
                else -> {
                    // The signature doesn't cover the headers and the text of the status.
                    listener.onHeaders(Metadata())
                    verified = VerifiedAnswer(messages, Status.fromCode(status.code), trailers)
                    deliver()
                }
            }
        }

        private fun isVerified(status: Status, trailers: Metadata): Boolean =
            digest.finish(status, trailers)?.let { request.verify(it, trailers) } == true
    }

    private companion object {
        val log = LoggerFactory.getLogger(SignedCallInterceptor::class.java)
    }
}
