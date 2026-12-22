package io.github.mr3zee.artlibrary.common

import ch.qos.logback.classic.Level
import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import io.grpc.ServerBuilder
import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.HealthCheckResponse
import io.grpc.health.v1.HealthCheckResponse.ServingStatus
import io.grpc.health.v1.HealthListRequest
import io.grpc.health.v1.HealthListResponse
import io.grpc.health.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.asException
import kotlinx.rpc.grpc.description
import kotlinx.rpc.grpc.server.GrpcServer
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import kotlinx.rpc.registerService
import kotlinx.rpc.withService
import org.slf4j.LoggerFactory
import java.net.InetSocketAddress
import java.sql.SQLException
import java.sql.SQLNonTransientConnectionException
import java.sql.SQLTransientConnectionException
import kotlin.coroutines.cancellation.CancellationException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.time.Duration.Companion.milliseconds

/** Tests the server and client setup with the health service, because `services/common` has no other service. */
class GrpcTest {
    private class ThrowingHealth(private val failure: Throwable) : Health {
        override suspend fun check(message: HealthCheckRequest): HealthCheckResponse = throw failure
        override suspend fun list(message: HealthListRequest): HealthListResponse = throw failure
        override fun watch(message: HealthCheckRequest): Flow<HealthCheckResponse> = flow { throw failure }
    }

    private fun withServer(service: Health, block: suspend (Health) -> Unit) {
        val telemetry = OpenTelemetry.noop()
        val server = grpcServer(LOOPBACK, 0, telemetry) {
            intercept(GrpcErrorInterceptor)
            services { registerService<Health> { service } }
        }.start()
        val client = grpcClient("$LOOPBACK:${server.port}", telemetry)
        try {
            runBlocking { block(client.withService<Health>()) }
        } finally {
            client.shutdownNow()
            server.shutdownNow()
        }
    }

    private suspend fun assertFails(code: GrpcStatusCode, description: String?, call: suspend () -> Unit) {
        val status = assertFailsWith<GrpcStatusException> { call() }.status
        assertEquals(code, status.statusCode)
        assertEquals(description, status.description)
    }

    private fun loggedEvents(block: () -> Unit): List<ILoggingEvent> {
        val logger = LoggerFactory.getLogger(GrpcErrorInterceptor::class.java) as Logger
        val appender = ListAppender<ILoggingEvent>().apply { start() }
        logger.addAppender(appender)
        try {
            block()
        } finally {
            logger.detachAppender(appender)
        }
        return appender.list
    }

    @Test
    fun hidesUnexpectedExceptions() {
        val errors = loggedEvents {
            withServer(ThrowingHealth(IllegalStateException("secret"))) { health ->
                assertFails(GrpcStatusCode.INTERNAL, null) { health.check(HealthCheckRequest {}) }
                assertFails(GrpcStatusCode.INTERNAL, null) { health.watch(HealthCheckRequest {}).first() }
            }
        }
        assertEquals(
            listOf("grpc.health.v1.Health/Check", "grpc.health.v1.Health/Watch"),
            errors.map { it.argumentArray.first() },
        )
        assertEquals("secret", errors.first().throwableProxy.message)
    }

    @Test
    fun reportsDatabaseOutageAsUnavailable() {
        val outages = listOf(
            SQLTransientConnectionException("The pool has no connection"),
            SQLNonTransientConnectionException("The connection is closed"),
            SQLException("The connection broke", "08006"),
            SQLException("The server stops", "57P01"),
            IllegalStateException("wrapped", SQLException("wrapped", SQLException("The connection broke", "08003"))),
        )
        for (outage in outages) {
            val event = loggedEvents {
                withServer(ThrowingHealth(outage)) { health ->
                    assertFails(GrpcStatusCode.UNAVAILABLE, null) { health.check(HealthCheckRequest {}) }
                }
            }.single()
            assertEquals(Level.WARN, event.level)
            assertEquals("grpc.health.v1.Health/Check", event.argumentArray.first())
            assertEquals(outage.message, event.throwableProxy.message)
        }
    }

    @Test
    fun hidesOtherDatabaseErrors() {
        for (error in listOf(SQLException("duplicate", "23505"), SQLException("canceled", "57014"), SQLException("none"))) {
            val event = loggedEvents {
                withServer(ThrowingHealth(error)) { health ->
                    assertFails(GrpcStatusCode.INTERNAL, null) { health.check(HealthCheckRequest {}) }
                }
            }.single()
            assertEquals(Level.ERROR, event.level)
        }
    }

    @Test
    fun passesStatusExceptions() {
        val errors = loggedEvents {
            withServer(ThrowingHealth(GrpcStatusCode.ALREADY_EXISTS.asException("taken"))) { health ->
                assertFails(GrpcStatusCode.ALREADY_EXISTS, "taken") { health.check(HealthCheckRequest {}) }
            }
        }
        assertEquals(emptyList(), errors)
    }

    @Test
    fun passesCancellation() {
        val errors = loggedEvents {
            withServer(ThrowingHealth(CancellationException("stop"))) { health ->
                assertEquals(
                    GrpcStatusCode.CANCELLED,
                    assertFailsWith<GrpcStatusException> { health.check(HealthCheckRequest {}) }.status.statusCode,
                )
            }
        }
        assertEquals(emptyList(), errors)
    }

    @Test
    fun reportsLivenessAndReadiness() {
        var ready = true
        withServer(HealthService(isReady = { ready })) { health ->
            suspend fun status(name: String) = health.check(HealthCheckRequest { service = name }).status

            assertEquals(ServingStatus.SERVING, status(READINESS))
            ready = false
            assertEquals(ServingStatus.NOT_SERVING, status(READINESS))
            assertEquals(ServingStatus.SERVING, status(""))
            assertEquals(
                mapOf("" to ServingStatus.SERVING, READINESS to ServingStatus.NOT_SERVING),
                health.list(HealthListRequest {}).statuses.mapValues { it.value.status },
            )
            assertFails(GrpcStatusCode.NOT_FOUND, "Unknown service: other") { status("other") }
            assertEquals(
                ServingStatus.SERVICE_UNKNOWN,
                health.watch(HealthCheckRequest { service = "other" }).first().status,
            )
        }
    }

    @Test
    fun acceptsMessagesAboveTheDefaultLimit() {
        val name = "a".repeat(5 * 1024 * 1024)
        val service = object : Health by ThrowingHealth(AssertionError()) {
            override suspend fun list(message: HealthListRequest) =
                HealthListResponse { statuses = mapOf(name to HealthCheckResponse {}) }

            override suspend fun check(message: HealthCheckRequest) = HealthCheckResponse {
                status = if (message.service == name) ServingStatus.SERVING else ServingStatus.NOT_SERVING
            }
        }
        withServer(service) { health ->
            assertEquals(ServingStatus.SERVING, health.check(HealthCheckRequest { this.service = name }).status)
            assertEquals(setOf(name), health.list(HealthListRequest {}).statuses.keys)
        }
    }

    @Test
    fun listensOnlyOnTheConfiguredHost() {
        val server = ServerTransport.with(ServerOptions(LOOPBACK, OpenTelemetry.noop())) {
            // The function that kotlinx-rpc calls.
            ServerBuilder.forPort(0).build().start()
        }
        try {
            val addresses = server.listenSockets.map { (it as InetSocketAddress).address.hostAddress }
            assertEquals(listOf(LOOPBACK), addresses)
        } finally {
            server.shutdownNow()
        }
    }

    @Test
    fun rejectsServerWithoutBindAddress() {
        // Registers the provider, as the first server of the process does.
        ServerTransport.with(ServerOptions(LOOPBACK, OpenTelemetry.noop())) {}
        assertFailsWith<IllegalStateException> { ServerBuilder.forPort(0) }
        assertFailsWith<IllegalStateException> { GrpcServer(0) { services {} } }
    }

    @Test
    fun turnsTimeoutOfServiceIntoDeadlineExceeded() {
        val service = object : Health by ThrowingHealth(AssertionError()) {
            override suspend fun check(message: HealthCheckRequest): HealthCheckResponse =
                withTimeout(1.milliseconds) { awaitCancellation() }
        }
        val events = loggedEvents {
            withServer(service) { health ->
                assertFails(GrpcStatusCode.DEADLINE_EXCEEDED, null) { health.check(HealthCheckRequest {}) }
            }
        }
        assertEquals(listOf("The call grpc.health.v1.Health/Check timed out"), events.map { it.formattedMessage })
    }
}
