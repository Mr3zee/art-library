package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.refusalReason
import io.ktor.http.HttpStatusCode
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.buffer
import kotlinx.coroutines.flow.produceIn
import kotlinx.coroutines.supervisorScope
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.description
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

/**
 * Calls a backend and turns a gRPC error into the [ApiException] for the browser.
 *
 * The default mapping is in `docs/architecture.md`. For a client error, the user sees the description
 * from the backend. A reason of the backend goes on as [ApiErrorReason].
 *
 * @param codes replaces the default [ApiErrorCode] of a gRPC status. The HTTP status stays the same.
 * @param timeout the limit when the request has more time left. Without time left, the call doesn't start.
 */
internal suspend fun <T : Any> grpcCall(
    codes: Map<GrpcStatusCode, ApiErrorCode> = emptyMap(),
    timeout: Duration = 10.seconds,
    call: suspend () -> T,
): T = limitedCall(codes, minOf(timeout, timeLeft()), call)

private suspend fun <T : Any> limitedCall(
    codes: Map<GrpcStatusCode, ApiErrorCode>,
    timeout: Duration,
    call: suspend () -> T,
): T = try {
    withTimeoutOrNull(timeout) { call() } ?: throw timeoutException()
} catch (e: GrpcStatusException) {
    throw e.toApiException(codes)
}

/**
 * Reads a server stream with the error mapping of [grpcCall].
 *
 * @param timeout the limit for each message, not for the stream: a slow browser slows down the stream. The time limit
 * of the request applies only to the first message.
 * @param read gets a function that returns the next message, or `null` after the last message
 */
internal suspend fun <T : Any, R> grpcStream(
    messages: Flow<T>,
    codes: Map<GrpcStatusCode, ApiErrorCode> = emptyMap(),
    timeout: Duration = 10.seconds,
    read: suspend (next: suspend () -> T?) -> R,
): R = supervisorScope {
    val channel = messages.buffer(Channel.RENDEZVOUS).produceIn(this)
    var messageTimeout = minOf(timeout, timeLeft())
    try {
        read {
            limitedCall(codes, messageTimeout) {
                channel.receiveCatching().also { result -> result.exceptionOrNull()?.let { throw it } }
            }.also { messageTimeout = timeout }.getOrNull()
        }
    } finally {
        channel.cancel()
    }
}

private fun GrpcStatusException.toApiException(codes: Map<GrpcStatusCode, ApiErrorCode>): Exception {
    val (http, defaultCode) = when (status.statusCode) {
        GrpcStatusCode.INVALID_ARGUMENT, GrpcStatusCode.OUT_OF_RANGE ->
            HttpStatusCode.BadRequest to ApiErrorCode.BAD_REQUEST

        GrpcStatusCode.UNAUTHENTICATED -> HttpStatusCode.Unauthorized to ApiErrorCode.UNAUTHENTICATED
        GrpcStatusCode.PERMISSION_DENIED -> HttpStatusCode.Forbidden to ApiErrorCode.FORBIDDEN
        GrpcStatusCode.NOT_FOUND -> HttpStatusCode.NotFound to ApiErrorCode.NOT_FOUND
        GrpcStatusCode.ALREADY_EXISTS, GrpcStatusCode.FAILED_PRECONDITION, GrpcStatusCode.ABORTED ->
            HttpStatusCode.Conflict to ApiErrorCode.CONFLICT

        GrpcStatusCode.RESOURCE_EXHAUSTED -> HttpStatusCode.TooManyRequests to ApiErrorCode.TOO_MANY_REQUESTS
        // The gateway didn't cancel the call, so the backend did, for example because it stops.
        GrpcStatusCode.UNAVAILABLE, GrpcStatusCode.CANCELLED ->
            HttpStatusCode.ServiceUnavailable to ApiErrorCode.SERVICE_UNAVAILABLE
        GrpcStatusCode.DEADLINE_EXCEEDED -> return timeoutException(this)
        // The other codes are bugs. The caller logs the exception and returns the HTTP status 500.
        else -> return this
    }
    val code = codes[status.statusCode] ?: defaultCode
    // The description comes from the gRPC library and can have network addresses.
    val description = status.description.takeUnless { http == HttpStatusCode.ServiceUnavailable }
    return ApiException(http, code, description ?: defaultMessage(code), cause = this, reason = refusalReason?.toApi())
}

private fun RefusalReason.toApi(): ApiErrorReason = when (this) {
    RefusalReason.NO_DOMAIN -> ApiErrorReason.NO_DOMAIN
    RefusalReason.MODE_OFF -> ApiErrorReason.MODE_OFF
    RefusalReason.KEY_CHANGED -> ApiErrorReason.KEY_CHANGED
    RefusalReason.DOCUMENT_NOT_LOADED -> ApiErrorReason.DOCUMENT_NOT_LOADED
    RefusalReason.DOCUMENT_HAS_OTHER_KEY -> ApiErrorReason.DOCUMENT_HAS_OTHER_KEY
    RefusalReason.KEY_FILE_WRONG -> ApiErrorReason.KEY_FILE_WRONG
    RefusalReason.NO_ROTATION -> ApiErrorReason.NO_ROTATION
}

private fun timeoutException(cause: Throwable? = null) = ApiException(
    HttpStatusCode.GatewayTimeout,
    ApiErrorCode.SERVICE_UNAVAILABLE,
    defaultMessage(ApiErrorCode.SERVICE_UNAVAILABLE),
    cause,
)
