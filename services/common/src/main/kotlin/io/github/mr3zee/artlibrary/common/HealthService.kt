package io.github.mr3zee.artlibrary.common

import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.HealthCheckResponse
import io.grpc.health.v1.HealthCheckResponse.ServingStatus
import io.grpc.health.v1.HealthListRequest
import io.grpc.health.v1.HealthListResponse
import io.grpc.health.v1.invoke
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import kotlin.time.Duration.Companion.seconds

/** The service name in the health protocol that tells if a service can do its work. */
const val READINESS = "readiness"

/** The empty name is the whole server in the health protocol. It is serving while the process runs. */
private const val LIVENESS = ""

internal class HealthService(private val isReady: suspend () -> Boolean) : Health {
    override suspend fun check(message: HealthCheckRequest): HealthCheckResponse =
        response(status(message.service) ?: throw GrpcStatusCode.NOT_FOUND.asException("Unknown service: ${message.service}"))

    override suspend fun list(message: HealthListRequest): HealthListResponse {
        val current = listOf(LIVENESS, READINESS).associateWith { response(checkNotNull(status(it))) }
        return HealthListResponse { statuses = current }
    }

    // The protocol keeps the stream open, also for an unknown service.
    override fun watch(message: HealthCheckRequest): Flow<HealthCheckResponse> = flow {
        while (true) {
            emit(status(message.service) ?: ServingStatus.SERVICE_UNKNOWN)
            delay(5.seconds)
        }
    }.distinctUntilChanged().map { response(it) }

    private suspend fun status(service: String): ServingStatus? = when (service) {
        LIVENESS -> ServingStatus.SERVING
        READINESS -> if (isReady()) ServingStatus.SERVING else ServingStatus.NOT_SERVING
        else -> null
    }

    private fun response(value: ServingStatus) = HealthCheckResponse { status = value }
}
