package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.common.SafeMessage
import io.github.mr3zee.artlibrary.common.isDatabaseOutage
import io.grpc.Metadata
import io.grpc.Status
import io.grpc.StatusRuntimeException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.flow
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.server.GrpcServerCallScope
import kotlinx.rpc.grpc.server.GrpcServerInterceptor
import org.slf4j.LoggerFactory
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.seconds

/** The values of the trailer `art-library-reason` in `artlibrary.federation.v1`. */
enum class FederationReason {
    NOT_FRIENDS,
    NO_COVER,
    FRIENDSHIP_PAUSED,
    INSTANCE_NOT_ALLOWED,
    RATE_LIMITED,
    LIBRARY_TOO_LARGE,
    CLOCK_SKEW,
    WRONG_DESTINATION,
}

/** The errors of the contract that a handler can return to another instance. */
enum class FederationError(internal val status: Status.Code, internal val reason: FederationReason? = null) {
    NOT_FRIENDS(Status.Code.NOT_FOUND, FederationReason.NOT_FRIENDS),
    NO_COVER(Status.Code.NOT_FOUND, FederationReason.NO_COVER),

    /** Only for `ConfirmFriendship`. The other instance then ends the friendship. */
    NO_REQUEST(Status.Code.NOT_FOUND),
    FRIENDSHIP_PAUSED(Status.Code.FAILED_PRECONDITION, FederationReason.FRIENDSHIP_PAUSED),
    INSTANCE_NOT_ALLOWED(Status.Code.PERMISSION_DENIED, FederationReason.INSTANCE_NOT_ALLOWED),
    RATE_LIMITED(Status.Code.RESOURCE_EXHAUSTED, FederationReason.RATE_LIMITED),
    LIBRARY_TOO_LARGE(Status.Code.RESOURCE_EXHAUSTED, FederationReason.LIBRARY_TOO_LARGE),
    INVALID_ARGUMENT(Status.Code.INVALID_ARGUMENT),

    /** The data changed during a stream, or the service stops. */
    ABORTED(Status.Code.ABORTED),
    UNAVAILABLE(Status.Code.UNAVAILABLE),
}

/**
 * The only exception of a handler that another instance sees. Each other exception becomes `INTERNAL` or `UNAVAILABLE`.
 *
 * @param retryAfter the time for the trailer `art-library-retry-after`
 */
class FederationException(val error: FederationError, val retryAfter: Duration? = null, cause: Throwable? = null) :
    Exception("The call of another instance ends with $error", cause), SafeMessage

internal val MAX_RETRY_AFTER: Duration = 1.hours

internal fun FederationError.toStatus(): Status = Status.fromCode(status)

internal fun FederationError.toTrailers(retryAfter: Duration? = null): Metadata = Metadata().apply {
    reason?.let { put(FederationMetadata.REASON, it.name) }
    retryAfter?.let { put(FederationMetadata.RETRY_AFTER, retryAfterSeconds(it).toString()) }
}

/** Rounds up, so the caller doesn't come back too early. */
private fun retryAfterSeconds(time: Duration): Long =
    (time.coerceIn(Duration.ZERO, MAX_RETRY_AFTER) + 1.seconds - NANOSECOND).inWholeSeconds

private val NANOSECOND = Duration.parse("1ns")

/** Reads `art-library-retry-after`, which has no signature. The result is at most 1 hour. */
internal fun Metadata.retryAfter(): Duration? {
    val text = single(FederationMetadata.RETRY_AFTER) ?: return null
    if (text.isEmpty() || text.any { it !in '0'..'9' }) return null
    return (text.toLongOrNull() ?: Long.MAX_VALUE).coerceAtMost(MAX_RETRY_AFTER.inWholeSeconds).seconds
}

/**
 * Turns each exception of a handler into an error of the contract. A handler calls internal services, and their status
 * can mean something else to the other instance. For example, `NOT_FOUND` ends a friendship. Their text can have
 * internal data. So only a [FederationException] passes.
 */
internal object FederationErrorInterceptor : GrpcServerInterceptor {
    private val log = LoggerFactory.getLogger(FederationErrorInterceptor::class.java)

    override fun <Request, Response> GrpcServerCallScope<Request, Response>.intercept(
        request: Flow<Request>,
    ): Flow<Response> = proceed(request).catch { e ->
        val name = method.getFullMethodName()
        throw when {
            e is FederationException -> {
                if (e.cause != null) log.warn("The call {} of another instance failed", name, e)
                e.error.toStatus().asRuntimeException(e.error.toTrailers(e.retryAfter))
            }

            e is CancellationException && e !is TimeoutCancellationException -> e

            e.isOutage() -> {
                log.warn("The call {} of another instance failed because a dependency isn't available", name, e)
                Status.UNAVAILABLE.asRuntimeException()
            }

            else -> {
                log.error("The call {} of another instance failed", name, e)
                Status.INTERNAL.asRuntimeException()
            }
        }
    }

    private fun Throwable.isOutage(): Boolean {
        val status = when (this) {
            is GrpcStatusException -> status.code
            is StatusRuntimeException -> status.code
            else -> null
        }
        return this is TimeoutCancellationException || isDatabaseOutage() ||
            status == Status.Code.UNAVAILABLE || status == Status.Code.DEADLINE_EXCEEDED
    }
}

/**
 * Checks a request before the handler gets it. The signature is valid at this time. It runs in the coroutine of the
 * call, so it can wait for the database.
 *
 * It finds the friendship of the request and checks the reader, the state, and the key, in the order of "Authorization"
 * in `docs/federation.md`. It throws a [FederationException] to reject the call.
 */
fun interface CallAuthorization {
    suspend fun authorize(caller: VerifiedCaller, request: Any)
}

internal class AuthorizationInterceptor(private val authorization: CallAuthorization) : GrpcServerInterceptor {
    override fun <Request, Response> GrpcServerCallScope<Request, Response>.intercept(
        request: Flow<Request>,
    ): Flow<Response> = proceed(
        flow {
            val caller = VerifiedCaller.current()
            request.collect {
                authorization.authorize(caller, checkNotNull(it as Any?))
                emit(it)
            }
        },
    )
}
