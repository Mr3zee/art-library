package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.ApplicationCallPipeline
import io.ktor.server.application.call
import io.ktor.server.plugins.BadRequestException
import io.ktor.util.pipeline.PipelinePhase
import io.ktor.utils.io.cancel
import io.ktor.utils.io.discard
import io.opentelemetry.context.Context
import io.opentelemetry.extension.kotlin.asContextElement
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.IOException
import kotlin.coroutines.AbstractCoroutineContextElement
import kotlin.coroutines.CoroutineContext
import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource

/**
 * The time limits of a request. Each one is shorter than the limit of the client, which is 15 seconds, 60 seconds for the
 * upload or the copy of a cover, or 35 seconds for a visit and for the self-test. So the gateway changes nothing after the client stopped waiting.
 *
 * @property request from the start of the request to the end of the last call to a service
 * @property upload the same limit for the upload of a cover, and for the copy of a friend's cover
 * @property visit the same limit for the library of a friend. It covers the complete stream.
 * @property friendCover the same limit for the cover of a friend. It is also the limit for each message of the stream.
 * @property selfTest the same limit for the self-test of the instance
 * @property answer for the browser to read a complete library, after the calls to the services
 * @property export for the browser to read the export of the own data, with all calls to the services
 * @property body for the body of a request
 * @property uploadBody for the image in the upload of a cover
 * @property rest for the rest of a body that the gateway doesn't need, for example after an error
 * @property silence a connection closes after this time without traffic. It is longer than the 60 seconds after which
 * nginx and AWS load balancers close a connection, so that they don't use a connection that the gateway closes.
 */
internal class TimeLimits(
    val request: Duration = 13.seconds,
    val upload: Duration = 55.seconds,
    val visit: Duration = 32.seconds,
    val friendCover: Duration = 17.seconds,
    val selfTest: Duration = 32.seconds,
    val answer: Duration = 30.seconds,
    val export: Duration = 30.minutes,
    val body: Duration = 10.seconds,
    val uploadBody: Duration = 40.seconds,
    val rest: Duration = 10.seconds,
    val silence: Duration = 75.seconds,
)

/** The end of the time that a request has for its calls to the services. */
private class RequestDeadline(@Volatile var limit: Duration, timeSource: TimeSource) :
    AbstractCoroutineContextElement(RequestDeadline) {
    private val start = timeSource.markNow()

    val timeLeft: Duration get() = limit - start.elapsedNow()

    companion object Key : CoroutineContext.Key<RequestDeadline>
}

/** Returns the time that the current request has left. Outside of a request, there is no limit. */
internal suspend fun timeLeft(): Duration = currentCoroutineContext()[RequestDeadline]?.timeLeft ?: Duration.INFINITE

/** Replaces the time limit of the current request. The time still counts from the start of the request. */
internal suspend fun setRequestLimit(limit: Duration) {
    currentCoroutineContext()[RequestDeadline]?.limit = limit
}

/** Runs [block] with the time limit of a request. */
internal suspend fun <T> withRequestLimit(
    limit: Duration,
    timeSource: TimeSource = TimeSource.Monotonic,
    block: suspend () -> T,
): T = withContext(RequestDeadline(limit, timeSource)) { block() }

/** Call it before the first `install`, because the code after the request must run after `StatusPages`. */
internal fun Application.limitRequestTime(limits: TimeLimits) {
    val phase = PipelinePhase("RequestTime")
    insertPhaseBefore(ApplicationCallPipeline.Setup, phase)
    intercept(phase) {
        try {
            // The context of another request can still be on this thread. Without the root context, this request continues
            // the trace of the other one and gets no own span.
            withContext(Context.root().asContextElement()) {
                withRequestLimit(limits.request) { proceed() }
            }
        } catch (_: BrokenAnswerException) {
            // The log has it already.
        }

        // Ktor reads the rest of the body without a limit. A client that sends one byte from time to time could
        // keep the connection forever.
        val body = call.request.receiveChannel()
        try {
            withTimeoutOrNull(limits.rest) { body.discard() } ?: body.cancel()
        } catch (_: IOException) {
            // The client closed the connection, or `receiveWithin` stopped the body.
        }
    }
}

/** Reads the body with [receive]. The limit is [limit] or the time that the request has left. */
internal suspend fun <T : Any> ApplicationCall.receiveWithin(limit: Duration, receive: suspend () -> T): T {
    val body = try {
        withTimeoutOrNull(minOf(limit, timeLeft())) { receive() }
    } catch (e: BadRequestException) {
        // The JSON reader wraps each exception.
        if (generateSequence<Throwable>(e) { it.cause }.none { it is TimeoutCancellationException }) throw e
        null
    }
    if (body != null) return body
    request.receiveChannel().cancel()
    throw ApiException(HttpStatusCode.RequestTimeout, ApiErrorCode.BAD_REQUEST, "The request took too long.")
}
