package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.HealthCheckResponse.ServingStatus
import io.grpc.health.v1.HealthListRequest
import io.grpc.health.v1.invoke
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.client.GrpcClient
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import kotlinx.rpc.withService
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class LibraryTest {
    @Test
    fun migratesDatabaseAndServesHealth() {
        startLibrary(GrpcServiceConfig(port = 0, database = TestPostgres.createDatabase("library"))).use { library ->
            val client = GrpcClient("localhost", library.port) { credentials = plaintext() }
            val health = client.withService<Health>()
            try {
                runBlocking {
                    assertEquals(ServingStatus.SERVING, health.check(HealthCheckRequest {}).status)
                    assertEquals(setOf(""), health.list(HealthListRequest {}).statuses.keys)
                    assertEquals(ServingStatus.SERVING, health.watch(HealthCheckRequest {}).first().status)

                    val exception = assertFailsWith<GrpcStatusException> {
                        health.check(HealthCheckRequest { service = "unknown" })
                    }
                    assertEquals(GrpcStatusCode.NOT_FOUND, exception.status.statusCode)
                }
            } finally {
                client.shutdownNow()
            }
        }
    }
}
