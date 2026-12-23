package io.github.mr3zee.artlibrary.common

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.asException
import kotlinx.rpc.grpc.server.GrpcServerCallScope
import kotlinx.rpc.grpc.server.GrpcServerInterceptor
import org.slf4j.LoggerFactory
import java.sql.SQLException
import java.sql.SQLNonTransientConnectionException
import java.sql.SQLTransientConnectionException

/**
 * Logs each unexpected exception and returns `INTERNAL` without details to the caller.
 * A `withTimeout` that expires in a service becomes `DEADLINE_EXCEEDED`.
 * A database that isn't available becomes `UNAVAILABLE`.
 * A service reports an expected error with a [GrpcStatusException], which passes through.
 */
internal object GrpcErrorInterceptor : GrpcServerInterceptor {
    private val log = LoggerFactory.getLogger(GrpcErrorInterceptor::class.java)

    override fun <Request, Response> GrpcServerCallScope<Request, Response>.intercept(
        request: Flow<Request>,
    ): Flow<Response> = proceed(request).catch { e ->
        // The timeout exception is a CancellationException, but the caller didn't cancel the call.
        if (e is TimeoutCancellationException) {
            log.warn("The call {} timed out", method.getFullMethodName(), e)
            throw GrpcStatusCode.DEADLINE_EXCEEDED.asException()
        }
        if (e is CancellationException || e is GrpcStatusException || e is io.grpc.StatusRuntimeException) throw e
        if (e.isDatabaseOutage()) {
            log.warn("The call {} failed because the database isn't available", method.getFullMethodName(), e)
            throw GrpcStatusCode.UNAVAILABLE.asException()
        }
        log.error("The call {} failed", method.getFullMethodName(), e)
        throw GrpcStatusCode.INTERNAL.asException()
    }
}

/**
 * The SQL states of Postgres for a server that stops, crashed, or starts. The driver reports them, and not a state
 * of the class 08, when the server closes a connection.
 */
private val SERVER_STOP_STATES = setOf("57P01", "57P02", "57P03")

/** Checks the causes too, because Exposed wraps the exception of the driver. */
internal fun Throwable.isDatabaseOutage(): Boolean = generateSequence(this) { it.cause }.take(10).any {
    // The connection pool throws a SQLTransientConnectionException when it has no connection in time.
    it is SQLTransientConnectionException || it is SQLNonTransientConnectionException ||
        it is SQLException && it.sqlState.orEmpty().let { state -> state.startsWith("08") || state in SERVER_STOP_STATES }
}
