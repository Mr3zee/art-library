package io.github.mr3zee.artlibrary.common

import io.grpc.ChannelCredentials
import io.grpc.InsecureServerCredentials
import io.grpc.ManagedChannelBuilder
import io.grpc.ManagedChannelProvider
import io.grpc.ManagedChannelRegistry
import io.grpc.ServerBuilder
import io.grpc.ServerCredentials
import io.grpc.ServerProvider
import io.grpc.ServerRegistry
import io.grpc.netty.shaded.io.grpc.netty.NettyChannelBuilder
import io.grpc.netty.shaded.io.grpc.netty.NettyServerBuilder
import io.grpc.netty.shaded.io.netty.channel.ChannelOption
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.instrumentation.grpc.v1_6.GrpcTelemetry
import kotlinx.rpc.grpc.client.GrpcClient
import kotlinx.rpc.grpc.client.GrpcClientConfiguration
import kotlinx.rpc.grpc.server.GrpcServer
import kotlinx.rpc.grpc.server.GrpcServerConfiguration
import java.net.InetSocketAddress
import java.net.SocketAddress

// kotlinx-rpc 0.11.0-grpc-191 always listens on all network interfaces and accepts no grpc-java
// interceptor, which the OpenTelemetry instrumentation needs. But kotlinx-rpc gets its transport
// from the grpc-java provider with the highest priority. The two providers in this file have the
// highest priority and add the bind address and the interceptors.
// TODO(D-008): remove the providers when kotlinx-rpc has these options.

/** Creates a server that listens only on [host]. */
fun grpcServer(
    host: String,
    port: Int,
    telemetry: OpenTelemetry,
    configure: GrpcServerConfiguration.() -> Unit,
): GrpcServer = ServerTransport.with(ServerOptions(host, telemetry)) { GrpcServer(port, configure = configure) }

/** Creates a client without TLS. [address] is `host:port`. The client connects on the first call. */
fun grpcClient(
    address: String,
    telemetry: OpenTelemetry,
    configure: GrpcClientConfiguration.() -> Unit = {},
): GrpcClient = ClientTransport.with(telemetry) {
    GrpcClient(address) {
        credentials = plaintext()
        configure()
    }
}

internal class ServerOptions(val host: String, val telemetry: OpenTelemetry)

private const val HIGHEST_PRIORITY = 10

/**
 * The largest message that a client or a server accepts: 64 MiB. The library of an account is one message,
 * and the default of grpc-java is 4 MiB.
 */
private const val MAX_MESSAGE_BYTES = 64 * 1024 * 1024

/**
 * The time to connect to a service. The default of Netty is 30 seconds, and all calls wait in this time. The address
 * of a container that stopped doesn't answer at all.
 */
private const val CONNECT_TIMEOUT_MILLIS = 3_000

/** Holds the options for the builder that kotlinx-rpc creates inside [with], on the same thread. */
private class PendingOptions<O : Any> {
    private val current = ThreadLocal<O?>()

    fun get(): O? = current.get()

    fun <T> with(options: O, block: () -> T): T {
        current.set(options)
        try {
            return block()
        } finally {
            current.remove()
        }
    }
}

internal object ServerTransport : ServerProvider() {
    private val pending = PendingOptions<ServerOptions>()

    init {
        ServerRegistry.getDefaultRegistry().register(this)
    }

    fun <T> with(options: ServerOptions, block: () -> T): T = pending.with(options, block)

    override fun isAvailable() = true
    override fun priority() = HIGHEST_PRIORITY

    override fun builderForPort(port: Int): ServerBuilder<*> = builder(port, InsecureServerCredentials.create())

    override fun newServerBuilderForPort(port: Int, credentials: ServerCredentials): NewServerBuilderResult =
        NewServerBuilderResult.serverBuilder(builder(port, credentials))

    private fun builder(port: Int, credentials: ServerCredentials): ServerBuilder<*> {
        // The default of grpc-java listens on all network interfaces.
        val options = checkNotNull(pending.get()) { "Create the server with grpcServer(), which sets the bind address." }
        return NettyServerBuilder.forAddress(InetSocketAddress(options.host, port), credentials)
            .maxInboundMessageSize(MAX_MESSAGE_BYTES)
            .intercept(GrpcTelemetry.create(options.telemetry).createServerInterceptor())
    }
}

private object ClientTransport : ManagedChannelProvider() {
    private val pending = PendingOptions<OpenTelemetry>()

    init {
        ManagedChannelRegistry.getDefaultRegistry().register(this)
    }

    fun <T> with(telemetry: OpenTelemetry, block: () -> T): T = pending.with(telemetry, block)

    override fun isAvailable() = true
    override fun priority() = HIGHEST_PRIORITY
    override fun getSupportedSocketAddressTypes(): Collection<Class<out SocketAddress>> =
        listOf(InetSocketAddress::class.java)

    override fun builderForAddress(name: String, port: Int): ManagedChannelBuilder<*> =
        instrumented(NettyChannelBuilder.forAddress(name, port))

    override fun builderForTarget(target: String): ManagedChannelBuilder<*> =
        instrumented(NettyChannelBuilder.forTarget(target))

    override fun newChannelBuilder(target: String, credentials: ChannelCredentials): NewChannelBuilderResult =
        NewChannelBuilderResult.channelBuilder(instrumented(NettyChannelBuilder.forTarget(target, credentials)))

    private fun instrumented(builder: NettyChannelBuilder): ManagedChannelBuilder<*> {
        val telemetry = pending.get() ?: return builder
        builder.maxInboundMessageSize(MAX_MESSAGE_BYTES)
        builder.withOption(ChannelOption.CONNECT_TIMEOUT_MILLIS, CONNECT_TIMEOUT_MILLIS)
        builder.intercept(GrpcTelemetry.create(telemetry).createClientInterceptor())
        return ReconnectingChannelBuilder(builder)
    }
}
