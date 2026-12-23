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
): GrpcClient = ClientTransport.with(ChannelOptions(telemetry)) {
    GrpcClient(address) {
        credentials = plaintext()
        configure()
    }
}

/** Creates the builder that kotlinx-rpc configures. */
internal fun interface ServerFactory {
    fun create(port: Int, credentials: ServerCredentials): ServerBuilder<*>
}

/** Creates the builder that kotlinx-rpc configures. */
internal fun interface ChannelFactory {
    fun create(target: String, credentials: ChannelCredentials): ManagedChannelBuilder<*>
}

/** The options of a server for the internal network. */
internal class ServerOptions(private val host: String, private val telemetry: OpenTelemetry) : ServerFactory {
    // The default of grpc-java listens on all network interfaces.
    override fun create(port: Int, credentials: ServerCredentials): ServerBuilder<*> =
        NettyServerBuilder.forAddress(InetSocketAddress(host, port), credentials)
            .maxInboundMessageSize(MAX_MESSAGE_BYTES)
            .intercept(GrpcTelemetry.create(telemetry).createServerInterceptor())
}

private class ChannelOptions(private val telemetry: OpenTelemetry) : ChannelFactory {
    override fun create(target: String, credentials: ChannelCredentials): ManagedChannelBuilder<*> {
        val builder = NettyChannelBuilder.forTarget(target, credentials)
            .maxInboundMessageSize(MAX_MESSAGE_BYTES)
            .withOption(ChannelOption.CONNECT_TIMEOUT_MILLIS, CONNECT_TIMEOUT_MILLIS)
            .intercept(GrpcTelemetry.create(telemetry).createClientInterceptor())
        return ReconnectingChannelBuilder(builder)
    }
}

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
    private val pending = PendingOptions<ServerFactory>()

    init {
        ServerRegistry.getDefaultRegistry().register(this)
    }

    fun <T> with(options: ServerFactory, block: () -> T): T = pending.with(options, block)

    override fun isAvailable() = true
    override fun priority() = HIGHEST_PRIORITY

    override fun builderForPort(port: Int): ServerBuilder<*> = builder(port, InsecureServerCredentials.create())

    override fun newServerBuilderForPort(port: Int, credentials: ServerCredentials): NewServerBuilderResult =
        NewServerBuilderResult.serverBuilder(builder(port, credentials))

    private fun builder(port: Int, credentials: ServerCredentials): ServerBuilder<*> {
        val factory = checkNotNull(pending.get()) { "Create the server with grpcServer(), which sets the bind address." }
        return factory.create(port, credentials)
    }
}

internal object ClientTransport : ManagedChannelProvider() {
    private val pending = PendingOptions<ChannelFactory>()

    init {
        ManagedChannelRegistry.getDefaultRegistry().register(this)
    }

    fun <T> with(options: ChannelFactory, block: () -> T): T = pending.with(options, block)

    override fun isAvailable() = true
    override fun priority() = HIGHEST_PRIORITY
    override fun getSupportedSocketAddressTypes(): Collection<Class<out SocketAddress>> =
        listOf(InetSocketAddress::class.java)

    // kotlinx-rpc uses these two functions only without credentials. Then no factory is there.
    override fun builderForAddress(name: String, port: Int): ManagedChannelBuilder<*> =
        NettyChannelBuilder.forAddress(name, port)

    override fun builderForTarget(target: String): ManagedChannelBuilder<*> = NettyChannelBuilder.forTarget(target)

    override fun newChannelBuilder(target: String, credentials: ChannelCredentials): NewChannelBuilderResult =
        NewChannelBuilderResult.channelBuilder(
            pending.get()?.create(target, credentials) ?: NettyChannelBuilder.forTarget(target, credentials),
        )
}
