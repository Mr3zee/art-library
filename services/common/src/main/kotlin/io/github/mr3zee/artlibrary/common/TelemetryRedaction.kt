package io.github.mr3zee.artlibrary.common

import io.opentelemetry.api.common.AttributeKey.stringKey
import io.opentelemetry.api.common.Attributes
import io.opentelemetry.api.common.Value
import io.opentelemetry.api.trace.SpanContext
import io.opentelemetry.api.trace.TraceState
import io.opentelemetry.sdk.autoconfigure.AutoConfiguredOpenTelemetrySdkBuilder
import io.opentelemetry.sdk.common.CompletableResultCode
import io.opentelemetry.sdk.common.InstrumentationScopeInfo
import io.opentelemetry.sdk.logs.data.LogRecordData
import io.opentelemetry.sdk.logs.export.LogRecordExporter
import io.opentelemetry.sdk.metrics.ExemplarFilter
import io.opentelemetry.sdk.metrics.InstrumentSelector
import io.opentelemetry.sdk.metrics.View
import io.opentelemetry.sdk.resources.Resource
import io.opentelemetry.sdk.trace.data.DelegatingSpanData
import io.opentelemetry.sdk.trace.data.EventData
import io.opentelemetry.sdk.trace.data.LinkData
import io.opentelemetry.sdk.trace.data.SpanData
import io.opentelemetry.sdk.trace.data.StatusData
import io.opentelemetry.sdk.trace.export.SpanExporter

// The lists of everything that leaves the process. docs/observability.md has the same lists.

private val HTTP_ATTRIBUTES = setOf(
    "http.request.method", "http.route", "http.response.status_code", "error.type",
    // The source of books that the catalog asks.
    BOOK_SOURCE_ATTRIBUTE,
)

// The second name of a value is for `OTEL_SEMCONV_STABILITY_OPT_IN=rpc`.
private val RPC_ATTRIBUTES = setOf(
    "rpc.system", "rpc.system.name", "rpc.service", "rpc.method", "rpc.grpc.status_code", "rpc.response.status_code", "error.type",
)

/** The attributes of the spans by the scope of the instrumentation. */
private val SPAN_ATTRIBUTES = mapOf(
    "io.opentelemetry.ktor-3.0" to HTTP_ATTRIBUTES,
    "io.opentelemetry.grpc-1.6" to RPC_ATTRIBUTES,
)

/** The labels of all metrics. One list for all scopes, because a view can't select "each other scope". */
private val METRIC_LABELS = HTTP_ATTRIBUTES + RPC_ATTRIBUTES +
    // The failed check of a request from another instance.
    "step" +
    // The other metrics of `federation`. Each value comes from an enum or from the contract, and none names an instance, a user, or a friend.
    setOf("direction", "method", "status", "reason", "limit", "cause", "result", "state")

private val EVENT_ATTRIBUTES = setOf("exception.type")

/** [ServiceLog] writes only these attributes, and its messages have no data of a user. */
private val LOG_ATTRIBUTES = setOf(LOGGER_ATTRIBUTE, "exception.type", "exception.stacktrace")

private val RESOURCE_ATTRIBUTES = setOf(
    "service.name", "service.version", "service.instance.id", "deployment.environment.name",
    "telemetry.sdk.name", "telemetry.sdk.language", "telemetry.sdk.version",
)

/** The attribute of a request to a source of books. Its values are a fixed list in the catalog. */
const val BOOK_SOURCE_ATTRIBUTE = "source"

internal const val LOGGER_ATTRIBUTE = "logger"

/** The scope of the log records of [ServiceLog]. */
internal const val LOG_SCOPE = "io.github.mr3zee.artlibrary.log"

/** Limits everything that the SDK exports to the lists of this file. A new attribute of a library stays in the process. */
internal fun AutoConfiguredOpenTelemetrySdkBuilder.redact(): AutoConfiguredOpenTelemetrySdkBuilder = this
    .addResourceCustomizer { resource, _ -> Resource.create(resource.attributes.only(RESOURCE_ATTRIBUTES)) }
    .addSpanExporterCustomizer { exporter, _ -> RedactingSpanExporter(exporter) }
    .addLogRecordExporterCustomizer { exporter, _ -> RedactingLogExporter(exporter) }
    .addMeterProviderCustomizer { provider, _ ->
        provider
            // An exemplar has all attributes that the view removes.
            .setExemplarFilter(ExemplarFilter.alwaysOff())
            .registerView(
                InstrumentSelector.builder().setName("*").build(),
                View.builder().setAttributeFilter(METRIC_LABELS).build(),
            )
    }

internal class RedactingSpanExporter(private val target: SpanExporter) : SpanExporter {
    override fun export(spans: Collection<SpanData>): CompletableResultCode = target.export(spans.map(::RedactedSpan))
    override fun flush(): CompletableResultCode = target.flush()
    override fun shutdown(): CompletableResultCode = target.shutdown()
}

internal class RedactingLogExporter(private val target: LogRecordExporter) : LogRecordExporter {
    override fun export(logs: Collection<LogRecordData>): CompletableResultCode = target.export(logs.map(::RedactedLogRecord))
    override fun flush(): CompletableResultCode = target.flush()
    override fun shutdown(): CompletableResultCode = target.shutdown()
}

private class RedactedSpan(span: SpanData) : DelegatingSpanData(span) {
    private val attributes = span.attributes.only(SPAN_ATTRIBUTES[span.instrumentationScopeInfo.name] ?: EVENT_ATTRIBUTES)
    private val name = spanName(span.instrumentationScopeInfo, attributes)
    private val events = span.events.filter { it.name == "exception" }
        .map { EventData.create(it.epochNanos, it.name, it.attributes.only(EVENT_ATTRIBUTES)) }
    private val links = span.links.map { LinkData.create(it.spanContext.withoutState()) }

    override fun getName() = name
    override fun getAttributes() = attributes
    override fun getTotalAttributeCount() = attributes.size()
    override fun getEvents() = events
    override fun getTotalRecordedEvents() = events.size
    override fun getLinks() = links

    // The description is often the message of an exception.
    override fun getStatus(): StatusData = StatusData.create(super.getStatus().statusCode, "")
    override fun getSpanContext() = super.getSpanContext().withoutState()
    override fun getParentSpanContext() = super.getParentSpanContext().withoutState()
}

/** Makes the name from the attributes that stay, because a library can put a path into it. */
private fun spanName(scope: InstrumentationScopeInfo, attributes: Attributes): String {
    fun text(key: String) = attributes.get(stringKey(key))
    val http = listOfNotNull(text("http.request.method"), text("http.route"))
    val rpc = listOfNotNull(text("rpc.service"), text("rpc.method"))
    return when {
        http.isNotEmpty() -> http.joinToString(" ")
        rpc.isNotEmpty() -> rpc.joinToString("/")
        else -> scope.name
    }
}

/** A client of the gateway can send any text as the state of a trace. */
private fun SpanContext.withoutState(): SpanContext = when {
    traceState.isEmpty -> this
    isRemote -> SpanContext.createFromRemoteParent(traceId, spanId, traceFlags, TraceState.getDefault())
    else -> SpanContext.create(traceId, spanId, traceFlags, TraceState.getDefault())
}

private class RedactedLogRecord(private val record: LogRecordData) : LogRecordData by record {
    private val isOwn = record.instrumentationScopeInfo.name == LOG_SCOPE
    private val attributes = record.attributes.only(if (isOwn) LOG_ATTRIBUTES else EVENT_ATTRIBUTES)

    override fun getAttributes() = attributes
    override fun getTotalAttributeCount() = attributes.size()
    override fun getSpanContext() = record.spanContext.withoutState()
    override fun getEventName(): String? = record.eventName
    override fun getBodyValue(): Value<*>? = if (isOwn) record.bodyValue else null

    @Deprecated("The interface has it")
    @Suppress("DEPRECATION")
    override fun getBody() = if (isOwn) record.body else io.opentelemetry.sdk.logs.data.Body.empty()
}

private fun Attributes.only(keys: Set<String>): Attributes = toBuilder().removeIf { it.key !in keys }.build()
