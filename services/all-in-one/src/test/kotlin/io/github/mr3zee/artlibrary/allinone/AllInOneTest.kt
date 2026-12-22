package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.catalog.CatalogConfig
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.gateway.GatewayConfig
import io.github.mr3zee.artlibrary.library.LibraryConfig
import io.opentelemetry.api.trace.SpanKind
import io.opentelemetry.sdk.testing.junit5.OpenTelemetryExtension
import io.opentelemetry.sdk.trace.data.SpanData
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.extension.RegisterExtension
import java.net.HttpURLConnection
import java.net.URI
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource

/** The path from the HTTP client through the gateway and real gRPC to the services. */
class AllInOneTest {
    companion object {
        @RegisterExtension
        @JvmField
        val telemetry: OpenTelemetryExtension = OpenTelemetryExtension.create()

        private lateinit var app: AllInOne
        private lateinit var client: GatewayClient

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
            client = GatewayClient("http://$LOOPBACK:${app.port}")
        }

        @AfterAll
        @JvmStatic
        fun stop() {
            client.close()
            app.close()
        }
    }

    @Test
    fun findsEditionByIsbn10() = runBlocking {
        val edition = client.books.lookup("0-14-032872-6")
        assertEquals(
            listOf("Fantastic Mr. Fox", listOf("Roald Dahl"), "9780140328721", BookSource.OPEN_LIBRARY),
            listOf(edition.title, edition.authors, edition.isbn13, edition.source),
        )
    }

    @Test
    fun reportsUnknownIsbn() = runBlocking {
        val exception = assertFailsWith<GatewayException> { client.books.lookup("9780306406157") }
        assertEquals(404, exception.status)
        assertEquals(ApiErrorCode.EDITION_NOT_FOUND, exception.error?.code)
    }

    @Test
    fun isReadyWithBothDatabases() {
        val connection = URI("http://$LOOPBACK:${app.port}/api/v1/ready").toURL().openConnection() as HttpURLConnection
        assertEquals(200, connection.responseCode)
    }

    // The server ends the HTTP span after it sends the response.
    private fun waitForSpans(count: Int): List<SpanData> {
        val deadline = TimeSource.Monotonic.markNow() + 5.seconds
        while (telemetry.spans.size < count && deadline.hasNotPassedNow()) Thread.sleep(10)
        return telemetry.spans
    }

    @Test
    fun recordsOneTraceForGatewayAndCatalog() {
        telemetry.clearSpans()
        runBlocking { client.books.lookup("9780140328721") }

        val trace = waitForSpans(3).sortedBy { it.startEpochNanos }
        val names = trace.map { it.kind to it.name }
        assertEquals(
            listOf(
                SpanKind.SERVER to "GET /api/v1/books/lookup",
                SpanKind.CLIENT to "artlibrary.catalog.v1.CatalogService/LookupByIsbn",
                SpanKind.SERVER to "artlibrary.catalog.v1.CatalogService/LookupByIsbn",
            ),
            names,
        )
        assertEquals(1, trace.map { it.traceId }.distinct().size)
        assertEquals(trace[0].spanId, trace[1].parentSpanId)
        assertEquals(trace[1].spanId, trace[2].parentSpanId)
    }
}
