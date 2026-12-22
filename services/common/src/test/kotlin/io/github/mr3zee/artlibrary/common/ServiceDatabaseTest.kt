package io.github.mr3zee.artlibrary.common

import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.HealthCheckResponse
import io.grpc.health.v1.HealthListRequest
import io.grpc.health.v1.HealthListResponse
import io.grpc.health.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import kotlinx.rpc.registerService
import kotlinx.rpc.withService
import java.sql.DriverManager
import java.sql.SQLException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

/** The migrations of the test database are in `db/test`. */
class ServiceDatabaseTest {
    private fun withDatabase(block: suspend (ServiceDatabase, DatabaseConfig) -> Unit) {
        val config = TestPostgres.createDatabase()
        ServiceDatabase.open("test", config).use { runBlocking { block(it, config) } }
    }

    private suspend fun ServiceDatabase.attempts(): Long = query {
        checkNotNull(exec("SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM attempts") { it.next(); it.getLong(1) })
    }

    @Test
    fun writeThatFailsAtCommitRunsOnce() = withDatabase { database, _ ->
        assertFailsWith<SQLException> { database.write { exec("INSERT INTO entry VALUES (1)") } }
        assertEquals(1, database.attempts())
        assertEquals(0L, database.query { exec("SELECT count(*) FROM entry") { it.next(); it.getLong(1) } })
    }

    @Test
    fun writeReturnsTheResultAndCommits() = withDatabase { database, _ ->
        assertEquals("done", database.write { exec("CREATE TABLE other (id integer)"); "done" })
        assertEquals(0L, database.query { exec("SELECT count(*) FROM other") { it.next(); it.getLong(1) } })
    }

    @Test
    fun lostConnectionIsUnavailable() = withDatabase { database, _ ->
        assertEquals(
            GrpcStatusCode.UNAVAILABLE,
            statusOf { database.write { exec("SELECT pg_terminate_backend(pg_backend_pid())") } },
        )
    }

    @Test
    fun missingConnectionIsUnavailable() = withDatabase { database, config ->
        // The server closes all connections of the pool and accepts no new ones.
        DriverManager.getConnection(config.jdbcUrl, config.user, config.password).use { connection ->
            connection.createStatement().use {
                it.execute("ALTER DATABASE ${config.user} CONNECTION LIMIT 0")
                it.execute(
                    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity " +
                        "WHERE usename = current_user AND pid <> pg_backend_pid()",
                )
            }
        }
        assertEquals(GrpcStatusCode.UNAVAILABLE, statusOf { database.write { exec("SELECT 1") } })
    }

    /** Runs [call] in a service with the interceptor and returns the status for the caller. */
    private suspend fun statusOf(call: suspend () -> Unit): GrpcStatusCode {
        val service = object : Health {
            override suspend fun check(message: HealthCheckRequest): HealthCheckResponse {
                call()
                return HealthCheckResponse {}
            }

            override suspend fun list(message: HealthListRequest) = HealthListResponse {}
            override fun watch(message: HealthCheckRequest): Flow<HealthCheckResponse> = flow {}
        }
        val telemetry = OpenTelemetry.noop()
        val server = grpcServer(LOOPBACK, 0, telemetry) {
            intercept(GrpcErrorInterceptor)
            services { registerService<Health> { service } }
        }.start()
        val client = grpcClient("$LOOPBACK:${server.port}", telemetry)
        try {
            val health = client.withService<Health>()
            return assertFailsWith<GrpcStatusException> { health.check(HealthCheckRequest {}) }.status.statusCode
        } finally {
            client.shutdownNow()
            server.shutdownNow()
        }
    }
}
