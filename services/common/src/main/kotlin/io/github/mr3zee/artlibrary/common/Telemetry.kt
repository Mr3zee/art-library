package io.github.mr3zee.artlibrary.common

import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.api.logs.LoggerProvider
import io.opentelemetry.api.metrics.MeterProvider
import io.opentelemetry.api.trace.TracerProvider
import io.opentelemetry.context.Context
import io.opentelemetry.context.propagation.ContextPropagators
import io.opentelemetry.sdk.OpenTelemetrySdk
import io.opentelemetry.sdk.autoconfigure.AutoConfiguredOpenTelemetrySdk
import io.opentelemetry.sdk.autoconfigure.spi.ConfigurationException
import io.opentelemetry.sdk.trace.ReadWriteSpan
import io.opentelemetry.sdk.trace.ReadableSpan
import io.opentelemetry.sdk.trace.SpanProcessor

/**
 * Creates the OpenTelemetry SDK. The standard `OTEL_*` environment variables configure it.
 * Without `OTEL_EXPORTER_OTLP_ENDPOINT`, the SDK exports nothing, but the logs still have trace IDs. The export has only the
 * attributes of `TelemetryRedaction.kt`. The function also configures the log.
 *
 * @throws StartupException when the value of a variable isn't valid
 */
internal fun startTelemetry(serviceName: String, environment: Environment): OpenTelemetrySdk {
    val endpoint = environment.optional("OTEL_EXPORTER_OTLP_ENDPOINT")
    val exporter = if (endpoint == null) "none" else "otlp"
    val defaults = buildMap {
        put("otel.service.name", serviceName)
        put("otel.exporter.otlp.protocol", "http/protobuf")
        put("otel.traces.exporter", exporter)
        put("otel.metrics.exporter", exporter)
        put("otel.logs.exporter", exporter)
        if (endpoint != null) put("otel.exporter.otlp.endpoint", endpoint)
    }
    val sdk = try {
        AutoConfiguredOpenTelemetrySdk.builder()
            .addPropertiesSupplier { defaults }
            .redact()
            .addTracerProviderCustomizer { provider, _ -> provider.addSpanProcessor(TraceIdsWithoutExport) }
            .disableShutdownHook()
            .build()
            .openTelemetrySdk
    } catch (e: ConfigurationException) {
        throw StartupException("The OpenTelemetry configuration isn't valid: ${e.message}", e)
    }
    configureLog(serviceName, environment, sdk)
    return sdk
}

/**
 * The telemetry for a connection with the outside. The other side doesn't get the IDs of the own traces and the baggage, and
 * can't set them.
 */
fun OpenTelemetry.withoutPropagation(): OpenTelemetry = object : OpenTelemetry {
    override fun getTracerProvider(): TracerProvider = this@withoutPropagation.tracerProvider
    override fun getMeterProvider(): MeterProvider = this@withoutPropagation.meterProvider
    override fun getLogsBridge(): LoggerProvider = this@withoutPropagation.logsBridge
    override fun getPropagators(): ContextPropagators = ContextPropagators.noop()
}

/** Does nothing. But without any span processor, the SDK creates only spans with the trace ID 0. */
private object TraceIdsWithoutExport : SpanProcessor {
    override fun onStart(parentContext: Context, span: ReadWriteSpan) = Unit
    override fun isStartRequired() = false
    override fun onEnd(span: ReadableSpan) = Unit
    override fun isEndRequired() = false
}
