package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.READINESS
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.GetLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.HealthCheckResponse.ServingStatus
import io.grpc.health.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import kotlinx.rpc.withService
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class LibraryTest {
    @Test
    fun migratesDatabaseAndServesCalls() {
        val telemetry = OpenTelemetry.noop()
        val config = LibraryConfig(GrpcServiceConfig(LOOPBACK, port = 0, database = TestPostgres.createDatabase()))
        startLibrary(config, telemetry).use { library ->
            val client = grpcClient("$LOOPBACK:${library.port}", telemetry)
            try {
                runBlocking {
                    // TODO(WP3): call the real functions. Both services answer, but they have no functions yet.
                    val failures = listOf<suspend () -> Unit>(
                        { client.withService<AccountService>().getInstanceInfo(GetInstanceInfoRequest {}) },
                        { client.withService<LibraryService>().getLibrary(GetLibraryRequest { accountId = "1" }) },
                    ).map { call -> assertFailsWith<GrpcStatusException> { call() }.status.statusCode }
                    assertEquals(List(2) { GrpcStatusCode.UNIMPLEMENTED }, failures)

                    val readiness = client.withService<Health>().check(HealthCheckRequest { service = READINESS })
                    assertEquals(ServingStatus.SERVING, readiness.status)
                }
            } finally {
                client.shutdownNow()
            }
        }
    }
}
