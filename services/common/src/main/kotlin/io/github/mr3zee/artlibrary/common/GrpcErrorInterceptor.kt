package io.github.mr3zee.artlibrary.common

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.asException
import kotlinx.rpc.grpc.server.GrpcServerCallScope
import kotlinx.rpc.grpc.server.GrpcServerInterceptor
import org.slf4j.LoggerFactory

/**
 * Logs each unexpected exception and returns `INTERNAL` without details to the caller.
 * A service reports an expected error with a [GrpcStatusException], which passes through.
 */
internal object GrpcErrorInterceptor : GrpcServerInterceptor {
    private val log = LoggerFactory.getLogger(GrpcErrorInterceptor::class.java)

    override fun <Request, Response> GrpcServerCallScope<Request, Response>.intercept(
        request: Flow<Request>,
    ): Flow<Response> = proceed(request).catch { e ->
        if (e is CancellationException || e is GrpcStatusException || e is io.grpc.StatusRuntimeException) throw e
        log.error("The call {} failed", method.getFullMethodName(), e)
        throw GrpcStatusCode.INTERNAL.asException()
    }
}
