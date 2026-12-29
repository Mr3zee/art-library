package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.catalog.CatalogConfig
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.READINESS
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.federation.FederationConfig
import io.github.mr3zee.artlibrary.federation.startFederation
import io.github.mr3zee.artlibrary.gateway.GatewayConfig
import io.github.mr3zee.artlibrary.library.LibraryConfig
import io.github.mr3zee.artlibrary.sync.SyncConfig
import io.github.mr3zee.artlibrary.sync.startSync
import io.grpc.health.v1.Health
import io.grpc.health.v1.HealthCheckRequest
import io.grpc.health.v1.HealthCheckResponse.ServingStatus
import io.grpc.health.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.api.trace.SpanKind
import io.opentelemetry.sdk.testing.junit5.OpenTelemetryExtension
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.withService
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

/** The start of all services in one process. */
class AllInOneTest {
    companion object {
        @RegisterExtension
        @JvmField
        val telemetry: OpenTelemetryExtension = OpenTelemetryExtension.create()

        private lateinit var app: AllInOne
        private var federationPort = 0
        private var syncPort = 0

        @BeforeAll
        @JvmStatic
        fun start() {
            fun grpc() = GrpcServiceConfig(LOOPBACK, port = 0, database = TestPostgres.createDatabase())
            val config = AllInOneConfig(
                catalog = CatalogConfig(grpc()),
                library = LibraryConfig(grpc()),
                federation = FederationConfig(grpc()),
                sync = SyncConfig(grpc()),
                gateway = GatewayConfig(LOOPBACK, port = 0, catalogAddress = "unused", libraryAddress = "unused"),
            )
            app = AllInOne.start(config, telemetry.openTelemetry, runSync = { sync, tracing ->
                startSync(sync, tracing).also { syncPort = it.port }
            }, runFederation = { federation, tracing ->
                startFederation(federation, tracing).also { federationPort = it.port }
            })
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
    fun federationIsHealthyAndReady() = checkHealth(federationPort)

    @Test
    fun syncIsHealthyAndReady() = checkHealth(syncPort)

    private fun checkHealth(port: Int) = runBlocking {
        val client = grpcClient("$LOOPBACK:$port", OpenTelemetry.noop())
        try {
            val health = client.withService<Health>()
            for (name in listOf("", READINESS)) {
                assertEquals(ServingStatus.SERVING, health.check(HealthCheckRequest { service = name }).status)
            }
        } finally {
            client.shutdownNow()
        }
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
        val deadline = TimeSource.Monotonic.markNow() + 60.seconds
        while (deadline.hasNotPassedNow()) {
            find()?.let { return it }
            Thread.sleep(10)
        }
        fail("The spans are not complete: ${telemetry.spans.map { it.name }}")
    }
}
