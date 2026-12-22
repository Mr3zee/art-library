package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.catalog.CatalogConfig
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.gateway.GatewayConfig
import io.github.mr3zee.artlibrary.library.LibraryConfig
import io.opentelemetry.api.trace.SpanKind
import io.opentelemetry.sdk.testing.junit5.OpenTelemetryExtension
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.extension.RegisterExtension
import java.net.HttpURLConnection
import java.net.URI
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.fail
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource

/** The start of all services in one process. The end-to-end tests of the features belong to WP6. */
class AllInOneTest {
    companion object {
        @RegisterExtension
        @JvmField
        val telemetry: OpenTelemetryExtension = OpenTelemetryExtension.create()

        private lateinit var app: AllInOne

        @BeforeAll
        @JvmStatic
        fun start() {
            fun grpc() = GrpcServiceConfig(LOOPBACK, port = 0, database = TestPostgres.createDatabase())
            val config = AllInOneConfig(
                catalog = CatalogConfig(grpc()),
                library = LibraryConfig(grpc()),
                gateway = GatewayConfig(LOOPBACK, port = 0, catalogAddress = "unused", libraryAddress = "unused"),
            )
            app = AllInOne.start(config, telemetry.openTelemetry)
        }

        @AfterAll
        @JvmStatic
        fun stop() {
            app.close()
        }
    }

    private fun get(path: String): Int {
        val connection = URI("http://$LOOPBACK:${app.port}/api/v1/$path").toURL().openConnection() as HttpURLConnection
        return connection.responseCode
    }

    @Test
    fun isHealthyAndReadyWithBothDatabases() {
        assertEquals(200, get("health"))
        assertEquals(200, get("ready"))
    }

    @Test
    fun recordsOneTraceForGatewayAndServices() {
        telemetry.clearSpans()
        get("ready")

        // The gateway checks each of the two services. A server ends its span after it sends the response.
        val calls = waitFor {
            val spans = telemetry.spans
            // The span of a request from another test can arrive after `clearSpans()`, so check each request.
            spans.filter { it.kind == SpanKind.SERVER && it.name == "GET /api/v1/ready" }.firstNotNullOfOrNull { request ->
                spans.filter { it.kind == SpanKind.CLIENT && it.parentSpanId == request.spanId }
                    .mapNotNull { call -> spans.find { it.kind == SpanKind.SERVER && it.parentSpanId == call.spanId } }
                    .takeIf { it.size == 2 }
            }
        }
        assertEquals(List(2) { "grpc.health.v1.Health/Check" }, calls.map { it.name })
        assertEquals(1, calls.map { it.traceId }.distinct().size)
    }

    private fun <T : Any> waitFor(find: () -> T?): T {
        val deadline = TimeSource.Monotonic.markNow() + 5.seconds
        while (deadline.hasNotPassedNow()) {
            find()?.let { return it }
            Thread.sleep(10)
        }
        fail("The spans are not complete: ${telemetry.spans.map { it.name }}")
    }
}
