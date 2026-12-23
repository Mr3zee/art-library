package io.github.mr3zee.artlibrary.common.federation

import io.grpc.Attributes
import io.grpc.CallOptions
import io.grpc.Channel
import io.grpc.ClientCall
import io.grpc.ClientInterceptor
import io.grpc.ForwardingClientCall.SimpleForwardingClientCall
import io.grpc.ForwardingServerCall.SimpleForwardingServerCall
import io.grpc.Metadata
import io.grpc.MethodDescriptor
import io.grpc.ServerCall
import io.grpc.ServerCallHandler
import io.grpc.ServerInterceptor
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.api.logs.LoggerProvider
import io.opentelemetry.api.metrics.MeterProvider
import io.opentelemetry.api.trace.TracerProvider
import io.opentelemetry.context.propagation.ContextPropagators
import io.opentelemetry.instrumentation.grpc.v1_6.GrpcTelemetry

/** Another instance doesn't get the IDs of the own traces, and can't set them. */
internal fun OpenTelemetry.withoutPropagation(): OpenTelemetry = object : OpenTelemetry {
    override fun getTracerProvider(): TracerProvider = this@withoutPropagation.tracerProvider
    override fun getMeterProvider(): MeterProvider = this@withoutPropagation.meterProvider
    override fun getLogsBridge(): LoggerProvider = this@withoutPropagation.logsBridge
    override fun getPropagators(): ContextPropagators = ContextPropagators.noop()
}

/**
 * The telemetry of the server. Its metrics have the header `:authority` as a label. A stranger selects this header and
 * could make a new series with each call, so the telemetry doesn't get it.
 */
internal fun federationServerTelemetry(telemetry: OpenTelemetry): ServerInterceptor {
    val interceptor = GrpcTelemetry.create(telemetry.withoutPropagation()).createServerInterceptor()
    return object : ServerInterceptor {
        override fun <Request, Response> interceptCall(
            call: ServerCall<Request, Response>,
            headers: Metadata,
            next: ServerCallHandler<Request, Response>,
        ): ServerCall.Listener<Request> = interceptor.interceptCall(
            object : SimpleForwardingServerCall<Request, Response>(call) {
                override fun getAuthority(): String? = null
            },
            headers, next,
        )
    }
}

/** The telemetry of the client. It doesn't get the host and the address, because they show whom the users visit. */
internal fun federationClientTelemetry(telemetry: OpenTelemetry): ClientInterceptor {
    val interceptor = GrpcTelemetry.create(telemetry.withoutPropagation()).createClientInterceptor()
    return object : ClientInterceptor {
        override fun <Request, Response> interceptCall(
            method: MethodDescriptor<Request, Response>,
            options: CallOptions,
            next: Channel,
        ): ClientCall<Request, Response> = interceptor.interceptCall(method, options, WithoutHost(next))
    }
}

private class WithoutHost(private val channel: Channel) : Channel() {
    override fun authority() = "federation"

    override fun <Request, Response> newCall(
        method: MethodDescriptor<Request, Response>,
        options: CallOptions,
    ): ClientCall<Request, Response> =
        object : SimpleForwardingClientCall<Request, Response>(channel.newCall(method, options)) {
            override fun getAttributes(): Attributes = Attributes.EMPTY
        }
}
