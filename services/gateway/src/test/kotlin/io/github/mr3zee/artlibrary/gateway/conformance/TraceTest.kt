package io.github.mr3zee.artlibrary.gateway.conformance

import io.github.mr3zee.artlibrary.gateway.FakeSessions
import io.github.mr3zee.artlibrary.gateway.TOKEN
import io.github.mr3zee.artlibrary.gateway.unused
import io.ktor.http.encodeURLParameter
import io.opentelemetry.api.trace.SpanKind
import io.opentelemetry.sdk.OpenTelemetrySdk
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter
import io.opentelemetry.sdk.trace.SdkTracerProvider
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse.BodyHandlers
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource

class TraceTest {
    /** The context of a request can stay on a thread. The next request on this thread must not continue its trace. */
    @Test
    fun eachRequestHasItsOwnTrace() {
        val exporter = InMemorySpanExporter.create()
        val provider = SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build()
        val telemetry = OpenTelemetrySdk.builder().setTracerProvider(provider).build()
        val count = 60
        fun servers() = exporter.finishedSpanItems.filter { it.kind == SpanKind.SERVER }
        RunningGateway(unused(), unused(), FakeSessions(), telemetry = telemetry).use { gateway ->
            HttpClient.newHttpClient().use { client ->
                repeat(count) {
                    val request = HttpRequest.newBuilder(URI("${gateway.url}/api/v1/${if (it % 2 == 0) "auth/me" else "library"}"))
                        .header("Cookie", "art_library_session=${TOKEN.encodeURLParameter()}")
                        .build()
                    client.send(request, BodyHandlers.discarding())
                }
            }
            val deadline = TimeSource.Monotonic.markNow() + 20.seconds
            while (servers().size < count && deadline.hasNotPassedNow()) Thread.sleep(10)
        }
        assertEquals(count, servers().map { it.traceId }.distinct().size)
        assertEquals(emptyList(), servers().filter { it.parentSpanContext.isValid })
    }
}
