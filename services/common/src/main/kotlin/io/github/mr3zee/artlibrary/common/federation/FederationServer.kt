package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.common.GrpcErrorInterceptor
import io.github.mr3zee.artlibrary.common.ServerFactory
import io.github.mr3zee.artlibrary.common.ServerTransport
import io.grpc.Codec
import io.grpc.DecompressorRegistry
import io.grpc.ForwardingServerBuilder
import io.grpc.HandlerRegistry
import io.grpc.Metadata
import io.grpc.MethodDescriptor
import io.grpc.Server
import io.grpc.ServerBuilder
import io.grpc.ServerCall
import io.grpc.ServerCredentials
import io.grpc.ServerInterceptors
import io.grpc.ServerMethodDefinition
import io.grpc.ServerServiceDefinition
import io.grpc.Status
import io.grpc.netty.shaded.io.grpc.netty.NettyServerBuilder
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.instrumentation.grpc.v1_6.GrpcTelemetry
import kotlinx.rpc.RpcServer
import kotlinx.rpc.grpc.server.GrpcServer
import java.net.InetSocketAddress

/**
 * Creates the server for other instances, without TLS behind the reverse proxy. It serves only the federation contract,
 * so it has no health service. No handler runs before [guard] accepted the call.
 */
internal fun federationServer(
    host: String,
    port: Int,
    telemetry: OpenTelemetry,
    guard: CallGuard,
    limits: (method: String) -> CallLimits = FederationLimits::of,
    services: RpcServer.() -> Unit,
): GrpcServer = ServerTransport.with(FederationServerFactory(host, telemetry, GuardInterceptor(guard, limits))) {
    GrpcServer(port) {
        intercept(GrpcErrorInterceptor)
        services { services() }
    }
}

private class FederationServerFactory(
    private val host: String,
    private val telemetry: OpenTelemetry,
    private val guard: GuardInterceptor,
) : ServerFactory {
    override fun create(port: Int, credentials: ServerCredentials): ServerBuilder<*> {
        val builder = NettyServerBuilder.forAddress(InetSocketAddress(host, port), credentials)
            .maxInboundMetadataSize(FederationLimits.REQUEST_HEADER_BYTES)
            .maxInboundMessageSize(FederationLimits.REQUEST_BYTES)
            .maxConcurrentCallsPerConnection(FederationLimits.CALLS_PER_CONNECTION)
            // The digest of a request covers the bytes without compression.
            .decompressorRegistry(DecompressorRegistry.emptyInstance().with(Codec.Identity.NONE, false))
            .fallbackHandlerRegistry(UnknownCalls(guard))
            .intercept(GrpcTelemetry.create(telemetry.withoutPropagation()).createServerInterceptor())
        return GuardedServerBuilder(builder, guard)
    }
}

/** Puts [guard] before each service, on the bytes of the messages. */
private class GuardedServerBuilder(private val builder: ServerBuilder<*>, private val guard: GuardInterceptor) :
    ForwardingServerBuilder<GuardedServerBuilder>() {
    override fun delegate(): ServerBuilder<*> = builder

    override fun addService(service: ServerServiceDefinition): GuardedServerBuilder = apply {
        val name = service.serviceDescriptor.name
        require(name.startsWith("$FEDERATION_PACKAGE.")) { "The service $name isn't for other instances." }
        val onBytes = ServerInterceptors.useMarshalledMessages(service, ByteArrayMarshaller)
        builder.addService(ServerInterceptors.intercept(onBytes, guard))
    }

    override fun build(): Server = builder.build()
}

/**
 * Answers a call of the contract that this release doesn't have. grpc-java answers without a signature, and then the
 * caller can't tell an older release from a failure. All other calls get the answer of grpc-java.
 */
private class UnknownCalls(guard: GuardInterceptor) : HandlerRegistry() {
    private val handler = guard.wrap { call, _ ->
        call.close(Status.UNIMPLEMENTED, Metadata())
        object : ServerCall.Listener<ByteArray>() {}
    }

    override fun lookupMethod(methodName: String, authority: String?): ServerMethodDefinition<*, *>? {
        if (!methodName.startsWith("$FEDERATION_PACKAGE.")) return null
        val method = MethodDescriptor.newBuilder(ByteArrayMarshaller, ByteArrayMarshaller)
            .setType(MethodDescriptor.MethodType.SERVER_STREAMING)
            .setFullMethodName(methodName)
            .build()
        return ServerMethodDefinition.create(method, handler)
    }
}
