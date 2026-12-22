package io.github.mr3zee.artlibrary.common.federation

import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.api.logs.LoggerProvider
import io.opentelemetry.api.metrics.MeterProvider
import io.opentelemetry.api.trace.TracerProvider
import io.opentelemetry.context.propagation.ContextPropagators

/** Another instance doesn't get the IDs of the own traces, and can't set them. */
internal fun OpenTelemetry.withoutPropagation(): OpenTelemetry = object : OpenTelemetry {
    override fun getTracerProvider(): TracerProvider = this@withoutPropagation.tracerProvider
    override fun getMeterProvider(): MeterProvider = this@withoutPropagation.meterProvider
    override fun getLogsBridge(): LoggerProvider = this@withoutPropagation.logsBridge
    override fun getPropagators(): ContextPropagators = ContextPropagators.noop()
}
