package io.github.mr3zee.artlibrary.common

import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.withTimeout
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.asException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode

/** The time limit for one call from a service to another one. */
val CALL_TIME_LIMIT: Duration = 8.seconds

/**
 * Calls another service of this instance, for example `library`. A status that isn't in [expected] never reaches the caller of this service: a service
 * that isn't available gives UNAVAILABLE, and everything else is a bug.
 */
suspend fun <T> callBackend(vararg expected: GrpcStatusCode, timeLimit: Duration = CALL_TIME_LIMIT, call: suspend () -> T): T = try {
    withTimeout(timeLimit) { call() }
} catch (e: GrpcStatusException) {
    if (e.status.statusCode in expected) throw e
    throw backendFailure(e)
}

fun backendFailure(e: GrpcStatusException): Exception = when (e.status.statusCode) {
    // The backend sets CANCELLED when it stops.
    GrpcStatusCode.UNAVAILABLE, GrpcStatusCode.CANCELLED, GrpcStatusCode.DEADLINE_EXCEEDED ->
        GrpcStatusCode.UNAVAILABLE.asException("A service isn't available.")

    else -> IllegalStateException("A backend answered with ${e.status.statusCode}", e)
}

/** Returns `null` for the answer NOT_FOUND. */
suspend fun <T : Any> findInBackend(timeLimit: Duration = CALL_TIME_LIMIT, call: suspend () -> T): T? = try {
    callBackend(GrpcStatusCode.NOT_FOUND, timeLimit = timeLimit, call = call)
} catch (e: GrpcStatusException) {
    if (e.status.statusCode == GrpcStatusCode.NOT_FOUND) null else throw e
}
