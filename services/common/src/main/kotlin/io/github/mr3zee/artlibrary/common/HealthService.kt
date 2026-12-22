package io.github.mr3zee.artlibrary.common

import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.HealthCheckResponse
import io.grpc.health.v1.HealthListRequest
import io.grpc.health.v1.HealthListResponse
import io.grpc.health.v1.invoke
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

/** Reports the status of the whole server, which has the empty service name in the health protocol. */
internal class HealthService : Health {
    private val serving = HealthCheckResponse { status = HealthCheckResponse.ServingStatus.SERVING }
    private val unknown = HealthCheckResponse { status = HealthCheckResponse.ServingStatus.SERVICE_UNKNOWN }

    override suspend fun check(message: HealthCheckRequest): HealthCheckResponse =
        if (message.service.isEmpty()) serving
        else throw GrpcStatusCode.NOT_FOUND.asException("Unknown service: ${message.service}")

    override suspend fun list(message: HealthListRequest): HealthListResponse =
        HealthListResponse { statuses = mapOf("" to serving) }

    override fun watch(message: HealthCheckRequest): Flow<HealthCheckResponse> = flow {
        emit(if (message.service.isEmpty()) serving else unknown)
        // The protocol keeps the stream open for later changes of the status.
        awaitCancellation()
    }
}
