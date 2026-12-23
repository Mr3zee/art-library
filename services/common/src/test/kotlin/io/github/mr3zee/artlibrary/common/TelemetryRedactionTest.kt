package io.github.mr3zee.artlibrary.common

import io.opentelemetry.api.common.AttributeKey.stringKey
import io.opentelemetry.api.common.Attributes
import io.opentelemetry.api.trace.SpanContext
import io.opentelemetry.api.trace.SpanKind
import io.opentelemetry.api.trace.StatusCode
import io.opentelemetry.api.trace.TraceFlags
import io.opentelemetry.api.trace.TraceState
import io.opentelemetry.sdk.logs.SdkLoggerProvider
import io.opentelemetry.sdk.logs.export.SimpleLogRecordProcessor
import io.opentelemetry.sdk.testing.exporter.InMemoryLogRecordExporter
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter
import io.opentelemetry.sdk.trace.SdkTracerProvider
import io.opentelemetry.sdk.trace.data.SpanData
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull

private const val SECRET = "canary"

/** Each test has one rule of `TelemetryRedaction.kt`. */
class TelemetryRedactionTest {
    private fun span(scope: String, vararg attributes: Pair<String, String>): SpanData {
        val exporter = InMemorySpanExporter.create()
        return SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(RedactingSpanExporter(exporter))).build().use { provider ->
            val state = TraceState.builder().put("a", SECRET).build()
            val other = SpanContext.create("ab".repeat(16), "cd".repeat(8), TraceFlags.getSampled(), state)
            provider.get(scope).spanBuilder("GET /$SECRET").setSpanKind(SpanKind.SERVER).addLink(other).startSpan().apply {
                for ((key, value) in attributes) setAttribute(key, value)
                addEvent("message $SECRET", Attributes.of(stringKey("text"), SECRET))
                recordException(IllegalStateException(SECRET))
                setStatus(StatusCode.ERROR, SECRET)
                end()
            }
            // The exporter forgets the spans when the provider closes.
            exporter.finishedSpanItems.single().also { assertFalse(SECRET in it.describe(), it.describe()) }
        }
    }

    private fun SpanData.describe() = "$name $attributes $status $spanContext " +
        events.map { "${it.name} ${it.attributes}" } + links.map { "${it.spanContext} ${it.attributes}" }

    @Test
    fun spanOfHttpHasOnlyRouteAndStatus() {
        val span = span(
            "io.opentelemetry.ktor-3.0",
            "http.request.method" to "GET", "http.route" to "/items/{id}", "error.type" to "500", "url.path" to SECRET,
            "url.query" to SECRET, "url.full" to SECRET, "user_agent.original" to SECRET, "new.attribute" to SECRET,
        )
        assertEquals("GET /items/{id}", span.name)
        assertEquals(setOf("http.request.method", "http.route", "error.type"), span.attributes.asMap().keys.map { it.key }.toSet())
        assertEquals(StatusCode.ERROR, span.status.statusCode)
        val event = span.events.single()
        assertEquals(Attributes.of(stringKey("exception.type"), "java.lang.IllegalStateException"), event.attributes)
    }

    @Test
    fun spanOfGrpcHasOnlyTheMethod() {
        val span = span("io.opentelemetry.grpc-1.6", "rpc.service" to "a.Service", "rpc.method" to "Do", "server.address" to SECRET)
        assertEquals("a.Service/Do", span.name)
        assertEquals(2, span.attributes.size())
    }

    @Test
    fun spanOfUnknownLibraryHasNoAttributes() {
        val span = span("some.library", "db.query.text" to SECRET, "http.route" to SECRET)
        assertEquals("some.library", span.name)
        assertEquals(Attributes.empty(), span.attributes)
    }

    @Test
    fun logRecordOfAnotherSourceHasNoText() {
        val exporter = InMemoryLogRecordExporter.create()
        SdkLoggerProvider.builder().addLogRecordProcessor(SimpleLogRecordProcessor.create(RedactingLogExporter(exporter))).build().use {
            it.get("some.library").logRecordBuilder().setBody(SECRET)
                .setAttribute(stringKey("exception.message"), SECRET).setAttribute(stringKey("exception.stacktrace"), SECRET)
                .setAttribute(stringKey("exception.type"), "E").emit()
            val record = exporter.finishedLogRecordItems.single()
            assertNull(record.bodyValue)
            assertEquals(Attributes.of(stringKey("exception.type"), "E"), record.attributes)
        }
    }

    @Test
    fun exportOfLogsUsesTheList() {
        TelemetryRecorder("test").use { recorder ->
            recorder.telemetry.logsBridge.get("some.library").logRecordBuilder().setBody(SECRET).emit()
            val logs = recorder.exported("logs")
            assertContains(logs, "some.library")
            assertFalse(SECRET in logs, logs)
        }
    }

    @Test
    fun metricsHaveOnlyKnownLabelsAndNoExemplars() {
        TelemetryRecorder("test").use { recorder ->
            val span = recorder.telemetry.getTracer("t").spanBuilder("s").startSpan()
            span.makeCurrent().use {
                recorder.telemetry.getMeter("some.library").histogramBuilder("some.duration").build()
                    .record(1.0, Attributes.of(stringKey("http.route"), "/a/{id}", stringKey("url.path"), SECRET))
            }
            span.end()
            val metrics = recorder.exported("metrics")
            assertContains(metrics, "some.duration")
            assertContains(metrics, "/a/{id}")
            assertFalse(SECRET in metrics || "url.path" in metrics, metrics)
        }
    }

    @Test
    fun resourceHasNoHostAndNoCommandLine() {
        val property = "otel.resource.attributes"
        System.setProperty(property, "host.name=$SECRET,process.command_line=$SECRET,service.version=1.2.3")
        try {
            TelemetryRecorder("test").use { recorder ->
                recorder.telemetry.getTracer("t").spanBuilder("s").startSpan().end()
                val spans = recorder.exported("traces")
                assertContains(spans, "1.2.3")
                assertFalse(SECRET in spans, spans)
            }
        } finally {
            System.clearProperty(property)
        }
    }
}
