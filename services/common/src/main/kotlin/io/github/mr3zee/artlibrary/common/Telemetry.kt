package io.github.mr3zee.artlibrary.common

import io.opentelemetry.instrumentation.logback.appender.v1_0.OpenTelemetryAppender
import io.opentelemetry.sdk.OpenTelemetrySdk
import io.opentelemetry.sdk.autoconfigure.AutoConfiguredOpenTelemetrySdk

/**
 * Creates the OpenTelemetry SDK. The standard `OTEL_*` environment variables configure it.
 * Without `OTEL_EXPORTER_OTLP_ENDPOINT`, the SDK exports nothing, but the logs still have trace IDs.
 */
internal fun startTelemetry(serviceName: String, environment: Environment): OpenTelemetrySdk {
    val exporter = if (environment.optional("OTEL_EXPORTER_OTLP_ENDPOINT") == null) "none" else "otlp"
    val defaults = mapOf(
        "otel.service.name" to serviceName,
        "otel.exporter.otlp.protocol" to "http/protobuf",
        "otel.traces.exporter" to exporter,
        "otel.metrics.exporter" to exporter,
        "otel.logs.exporter" to exporter,
    )
    val sdk = AutoConfiguredOpenTelemetrySdk.builder()
        .addPropertiesSupplier { defaults }
        .disableShutdownHook()
        .build()
        .openTelemetrySdk
    OpenTelemetryAppender.install(sdk)
    return sdk
}
