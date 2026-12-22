package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.ktor.http.HttpStatusCode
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
 * from the backend.
 *
 * @param codes replaces the default [ApiErrorCode] of a gRPC status. The HTTP status stays the same.
 */
internal suspend fun <T : Any> grpcCall(
    codes: Map<GrpcStatusCode, ApiErrorCode> = emptyMap(),
    timeout: Duration = 10.seconds,
    call: suspend () -> T,
): T = try {
    withTimeoutOrNull(timeout) { call() } ?: throw timeoutException()
} catch (e: GrpcStatusException) {
    throw e.toApiException(codes)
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
    return ApiException(http, code, description ?: defaultMessage(code), cause = this)
}

private fun timeoutException(cause: Throwable? = null) = ApiException(
    HttpStatusCode.GatewayTimeout,
    ApiErrorCode.SERVICE_UNAVAILABLE,
    defaultMessage(ApiErrorCode.SERVICE_UNAVAILABLE),
    cause,
)
