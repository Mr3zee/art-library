package io.github.mr3zee.artlibrary.federation.grpc

import com.google.protobuf.kotlin.Timestamp
import com.google.protobuf.kotlin.invoke
import io.github.mr3zee.artlibrary.common.asRefusal
import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.federation.ErrorKind
import io.github.mr3zee.artlibrary.federation.RequestException
import kotlin.time.Instant
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

/** Runs one call. A [RequestException] becomes its gRPC status, with its reason. */
internal suspend fun <T> answer(call: suspend () -> T): T = try {
    call()
} catch (e: RequestException) {
    val code = e.kind.toStatusCode()
    throw e.reason?.let { code.asRefusal(e.message, it) } ?: code.asException(e.message)
}

private fun ErrorKind.toStatusCode(): GrpcStatusCode = when (this) {
    ErrorKind.INVALID_VALUE -> GrpcStatusCode.INVALID_ARGUMENT
    ErrorKind.FORBIDDEN -> GrpcStatusCode.PERMISSION_DENIED
    ErrorKind.NOT_FOUND -> GrpcStatusCode.NOT_FOUND
    ErrorKind.ALREADY_EXISTS -> GrpcStatusCode.ALREADY_EXISTS
    ErrorKind.WRONG_STATE -> GrpcStatusCode.FAILED_PRECONDITION
    ErrorKind.LOCK_CHANGED -> GrpcStatusCode.ABORTED
    ErrorKind.LIMIT_REACHED -> GrpcStatusCode.RESOURCE_EXHAUSTED
}

internal fun Instant.toProto() = Timestamp {
    seconds = epochSeconds
    nanos = nanosecondsOfSecond
}
