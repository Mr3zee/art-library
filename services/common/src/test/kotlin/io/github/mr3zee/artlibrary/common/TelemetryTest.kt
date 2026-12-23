package io.github.mr3zee.artlibrary.common

import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.HealthCheckResponse
import io.grpc.health.v1.HealthListRequest
import io.grpc.health.v1.HealthListResponse
import io.grpc.health.v1.invoke
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.registerService
import kotlinx.rpc.withService
import org.slf4j.LoggerFactory
import java.io.ByteArrayOutputStream
import java.io.PrintStream
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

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
        val log = LoggerFactory.getLogger(TelemetryTest::class.java)
        val console = ByteArrayOutputStream()
        val out = System.out
        System.setOut(PrintStream(console))
        try {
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
        } finally {
            System.setOut(out)
        }

        val traceIds = Regex("trace_id=([0-9a-f]{32})").findAll("$console").map { it.groupValues[1] }.toList()
        assertEquals(2, traceIds.size, "$console")
        assertEquals(1, traceIds.distinct().size)
    }

    @Test
    fun rejectsUnknownLogSettings() {
        for (variable in listOf("LOG_FORMAT", "LOG_LEVEL")) {
            val exception = assertFailsWith<StartupException> { startTelemetry("test", Environment(mapOf(variable to "xml"))) }
            assertContains(exception.message.orEmpty(), variable)
        }
    }

    @Test
    fun rejectsMalformedEndpoint() {
        val exception = assertFailsWith<StartupException> {
            startTelemetry("test", Environment(mapOf("OTEL_EXPORTER_OTLP_ENDPOINT" to "not a url")))
        }
        assertContains(exception.message.orEmpty(), "not a url")
    }
}
