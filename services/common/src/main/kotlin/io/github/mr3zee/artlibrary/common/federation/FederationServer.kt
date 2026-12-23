package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.common.ServerFactory
import io.github.mr3zee.artlibrary.common.ServerTransport
import io.grpc.BindableService
import io.grpc.Codec
import io.grpc.DecompressorRegistry
import io.grpc.ForwardingServerBuilder
import io.grpc.HandlerRegistry
import io.grpc.Metadata
import io.grpc.MethodDescriptor
import io.grpc.Server
import io.grpc.ServerBuilder
import io.grpc.ServerCall
import io.grpc.ServerCallHandler
import io.grpc.ServerCredentials
import io.grpc.ServerInterceptors
import io.grpc.ServerMethodDefinition
import io.grpc.ServerServiceDefinition
import io.grpc.Status
import io.grpc.netty.shaded.io.grpc.netty.NettyServerBuilder
import io.opentelemetry.api.OpenTelemetry
import kotlinx.rpc.RpcServer
import kotlinx.rpc.grpc.server.GrpcServer
import java.net.InetSocketAddress
import java.util.concurrent.Executor
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * What the server for other instances needs from its service.
 *
 * @property domain the own domain
 * @property key gives the current key. Each answer asks again, so a rotation needs no restart.
 * @property authorization runs after all checks and before each handler
 * @property trustedProxies `FEDERATION_TRUSTED_PROXIES`
 * @property sourceLimits `FEDERATION_SOURCE_LIMITS`. With `false`, no limit depends on the source address. Only the
 *   administrator decides it: one attacker as the only caller looks the same as a tunnel that hides all addresses.
 * @property ownCalls the self-test uses the same object
 * @property isOpen while it is false, each call gets UNAVAILABLE. Each call asks again, so a change needs no restart.
 */
class FederationServerConfiguration(
    val domain: FederationDomain,
    val key: () -> SigningKey,
    val peers: Peers,
    val loads: DocumentLoads,
    val authorization: CallAuthorization,
    val trustedProxies: List<Network>,
    val sourceLimits: Boolean,
    val ownCalls: OwnCalls = OwnCalls(),
    val isOpen: () -> Boolean = { true },
)

/**
 * Creates the server for other instances, without TLS behind the reverse proxy. It serves only the federation contract,
 * so it has no health service.
 *
 * No handler runs before the signature of the request, the rules of the administrator, the limits, and the authorization
 * are checked. A handler gets the caller with [VerifiedCaller.current] and reports an error with [FederationException].
 */
fun federationServer(
    host: String,
    port: Int,
    telemetry: OpenTelemetry,
    configuration: FederationServerConfiguration,
    services: RpcServer.() -> Unit,
): GrpcServer = federationServer(
    host, port, telemetry,
    FederationGuard(
        ownDomain = configuration.domain,
        ownKey = configuration.key,
        peers = configuration.peers,
        loads = configuration.loads,
        sources = SourceAddresses(configuration.trustedProxies),
        sourceLimits = configuration.sourceLimits,
        telemetry = telemetry,
        clock = FederationClock.System,
        ownCalls = configuration.ownCalls,
        isOpen = configuration.isOpen,
    ),
    configuration.authorization,
    services = services,
)

internal fun federationServer(
    host: String,
    port: Int,
    telemetry: OpenTelemetry,
    guard: CallGuard,
    authorization: CallAuthorization,
    limits: (method: String) -> CallLimits = FederationLimits::of,
    unchecked: UncheckedLimits = FederationLimits.UNCHECKED,
    clock: FederationClock = FederationClock.System,
    connection: ConnectionLimits = FederationLimits.CONNECTION,
    services: RpcServer.() -> Unit,
): GrpcServer {
    val executor = checkExecutor()
    val interceptor = GuardInterceptor(guard, limits, unchecked, clock, executor)
    return ServerTransport.with(FederationServerFactory(host, telemetry, interceptor, executor, connection)) {
        GrpcServer(port) {
            intercept(FederationErrorInterceptor)
            intercept(AuthorizationInterceptor(authorization))
            services { services() }
        }
    }
}

/**
 * The only threads for the work before a valid signature. The handlers of kotlinx-rpc run on other threads, so a flood of
 * requests without a signature can't take all processors. The number of open streams limits the queue: a connection has
 * at most 32, and most of them end at once when [UncheckedLimits.calls] is reached.
 */
private fun checkExecutor(): Executor {
    val threads = (Runtime.getRuntime().availableProcessors() / 2).coerceIn(2, 8)
    val number = AtomicInteger()
    return ThreadPoolExecutor(threads, threads, 30, TimeUnit.SECONDS, LinkedBlockingQueue()) { task ->
        Thread(task, "federation-checks-${number.incrementAndGet()}").apply { isDaemon = true }
    }.apply { allowCoreThreadTimeOut(true) }
}

private class FederationServerFactory(
    private val host: String,
    private val telemetry: OpenTelemetry,
    private val guard: GuardInterceptor,
    private val executor: Executor,
    private val connection: ConnectionLimits,
) : ServerFactory {
    override fun create(port: Int, credentials: ServerCredentials): ServerBuilder<*> {
        val builder = NettyServerBuilder.forAddress(InetSocketAddress(host, port), credentials)
            .executor(executor)
            .maxInboundMetadataSize(FederationLimits.TRANSPORT_HEADER_BYTES)
            .maxInboundMessageSize(FederationLimits.REQUEST_BYTES)
            .maxConcurrentCallsPerConnection(FederationLimits.CALLS_PER_CONNECTION)
            .maxConnectionIdle(connection.idle.inWholeMilliseconds, TimeUnit.MILLISECONDS)
            .maxConnectionAge(connection.age.inWholeMilliseconds, TimeUnit.MILLISECONDS)
            .maxConnectionAgeGrace(connection.grace.inWholeMilliseconds, TimeUnit.MILLISECONDS)
            .keepAliveTime(1, TimeUnit.MINUTES)
            // The client of another instance sends a ping each 10 seconds during a call.
            .permitKeepAliveTime(5, TimeUnit.SECONDS)
            .addStreamTracerFactory(StreamReset.Factory)
            // The digest of a request covers the bytes without compression.
            .decompressorRegistry(DecompressorRegistry.emptyInstance().with(Codec.Identity.NONE, false))
            .fallbackHandlerRegistry(UnknownCalls(guard))
            .intercept(federationServerTelemetry(telemetry))
            .intercept(IncomingCallMetric(telemetry))
        return GuardedServerBuilder(builder, guard)
    }
}

/** Puts [guard] before each service, on the bytes of the messages. */
internal class GuardedServerBuilder(private val builder: ServerBuilder<*>, private val guard: GuardInterceptor) :
    ForwardingServerBuilder<GuardedServerBuilder>() {
    override fun delegate(): ServerBuilder<*> = builder

    override fun addService(service: ServerServiceDefinition): GuardedServerBuilder = apply {
        val name = service.serviceDescriptor.name
        require(name.startsWith("$FEDERATION_PACKAGE.")) { "The service $name isn't for other instances." }
        val onBytes = ServerInterceptors.useMarshalledMessages(service, ByteArrayMarshaller)
        builder.addService(ServerInterceptors.intercept(onBytes, guard))
    }

    override fun addService(service: BindableService): GuardedServerBuilder =
        throw UnsupportedOperationException("This service would have no guard.")

    override fun fallbackHandlerRegistry(registry: HandlerRegistry?): GuardedServerBuilder =
        throw UnsupportedOperationException("The services of this registry would have no guard.")

    override fun build(): Server = builder.build()
}

/**
 * Answers a call of the contract that this release doesn't have. grpc-java answers without a signature, and then the
 * caller can't tell an older release from a failure. All other calls get the answer of grpc-java.
 */
private class UnknownCalls(private val guard: GuardInterceptor) : HandlerRegistry() {
    private val answer = ServerCallHandler<ByteArray, ByteArray> { call, _ ->
        call.close(Status.UNIMPLEMENTED, Metadata())
        object : ServerCall.Listener<ByteArray>() {}
    }

    // The metrics and the traces use this name. The name of the caller would make a new series for each call.
    private val method = MethodDescriptor.newBuilder(ByteArrayMarshaller, ByteArrayMarshaller)
        .setType(MethodDescriptor.MethodType.SERVER_STREAMING)
        .setFullMethodName("$FEDERATION_PACKAGE.Unknown/Unknown")
        .build()

    override fun lookupMethod(methodName: String, authority: String?): ServerMethodDefinition<*, *>? =
        if (NAME.matches(methodName)) ServerMethodDefinition.create(method, guard.wrap(methodName, answer))
        else null

    private companion object {
        /** The signed answer has the name, so it must not be any text. */
        val NAME = Regex(Regex.escape("$FEDERATION_PACKAGE.") + "[A-Za-z0-9._/]{1,200}")
    }
}
