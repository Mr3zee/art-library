package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.READINESS
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.PingRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.HealthCheckResponse.ServingStatus
import io.grpc.health.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.withService
import kotlin.test.Test
import kotlin.test.assertEquals

class LibraryTest {
    @Test
    fun migratesDatabaseAndServesCalls() {
        val telemetry = OpenTelemetry.noop()
        val config = LibraryConfig(GrpcServiceConfig(LOOPBACK, port = 0, database = TestPostgres.createDatabase()))
        startLibrary(config, telemetry).use { library ->
            val client = grpcClient("$LOOPBACK:${library.port}", telemetry)
            try {
                runBlocking {
                    client.withService<LibraryService>().ping(PingRequest {})
                    val readiness = client.withService<Health>().check(HealthCheckRequest { service = READINESS })
                    assertEquals(ServingStatus.SERVING, readiness.status)
                }
            } finally {
                client.shutdownNow()
            }
        }
    }
}
