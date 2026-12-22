package io.github.mr3zee.artlibrary.common

import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.HealthCheckResponse
import io.grpc.health.v1.HealthListRequest
import io.grpc.health.v1.HealthListResponse
import io.grpc.health.v1.invoke
import io.opentelemetry.api.trace.TraceId
import io.opentelemetry.instrumentation.logback.mdc.v1_0.OpenTelemetryAppender
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.registerService
import kotlinx.rpc.withService
import org.slf4j.LoggerFactory
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class TelemetryTest {
    private class LoggingHealth(private val log: org.slf4j.Logger) : Health {
        override suspend fun check(message: HealthCheckRequest): HealthCheckResponse {
            log.info("before")
            delay(1)
            log.info("after")
            return HealthCheckResponse {}
        }

        override suspend fun list(message: HealthListRequest): HealthListResponse = error("Not expected")
        override fun watch(message: HealthCheckRequest): Flow<HealthCheckResponse> = error("Not expected")
    }

    @Test
    fun logsHaveTraceIdWithoutExport() {
        val log = LoggerFactory.getLogger("TelemetryTest") as Logger
        val events = ListAppender<ILoggingEvent>().apply { start() }
        // The same wrapper as in logback.xml.
        log.addAppender(OpenTelemetryAppender().apply { addAppender(events); start() })

        startTelemetry("test", Environment(emptyMap())).use { telemetry ->
            val server = grpcServer(LOOPBACK, 0, telemetry) {
                services { registerService<Health> { LoggingHealth(log) } }
            }.start()
            val client = grpcClient("$LOOPBACK:${server.port}", telemetry)
            try {
                runBlocking { client.withService<Health>().check(HealthCheckRequest {}) }
            } finally {
                client.shutdownNow()
                server.shutdownNow()
            }
        }

        val traceIds = events.list.map { it.mdcPropertyMap["trace_id"].orEmpty() }
        assertEquals(2, traceIds.size)
        assertEquals(1, traceIds.distinct().size)
        assertTrue(TraceId.isValid(traceIds.first()), traceIds.first())
    }

    @Test
    fun rejectsMalformedEndpoint() {
        val exception = assertFailsWith<StartupException> {
            startTelemetry("test", Environment(mapOf("OTEL_EXPORTER_OTLP_ENDPOINT" to "not a url")))
        }
        assertContains(exception.message.orEmpty(), "not a url")
    }
}
