package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.HealthCheckResponse
import io.grpc.health.v1.HealthCheckResponse.ServingStatus
import io.grpc.health.v1.HealthListRequest
import io.grpc.health.v1.HealthListResponse
import io.grpc.health.v1.invoke
import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpStatusCode
import kotlinx.coroutines.flow.Flow
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import kotlin.test.Test
import kotlin.test.assertEquals

class HealthRoutesTest {
    private class FakeHealth(private val result: () -> ServingStatus) : Health {
        override suspend fun check(message: HealthCheckRequest) = HealthCheckResponse { status = result() }
        override suspend fun list(message: HealthListRequest): HealthListResponse = error("Not expected")
        override fun watch(message: HealthCheckRequest): Flow<HealthCheckResponse> = error("Not expected")
    }

    private val serving = FakeHealth { ServingStatus.SERVING }
    private val notServing = FakeHealth { ServingStatus.NOT_SERVING }
    private val unreachable = FakeHealth { throw GrpcStatusCode.UNAVAILABLE.asException() }

    @Test
    fun reportsHealthWithoutBackends() = testGateway(health = mapOf("catalog" to unreachable)) {
        val response = client.get("/api/v1/health")
        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals("""{"status":"ok"}""", response.bodyAsText())
    }

    @Test
    fun reportsReadyWhenAllBackendsAreReady() = testGateway(health = mapOf("a" to serving, "b" to serving)) {
        assertEquals(HttpStatusCode.OK, client.get("/api/v1/ready").status)
    }

    @Test
    fun namesBackendsThatAreNotReady() =
        testGateway(health = mapOf("a" to serving, "b" to notServing, "c" to unreachable)) {
            client.get("/api/v1/ready").assertError(
                HttpStatusCode.ServiceUnavailable,
                ApiErrorCode.SERVICE_UNAVAILABLE,
                "These services aren't ready: b, c.",
            )
        }
}
