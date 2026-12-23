package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.common.ChannelFactory
import io.github.mr3zee.artlibrary.common.ClientTransport
import io.github.mr3zee.artlibrary.common.ReconnectingChannelBuilder
import io.grpc.ChannelCredentials
import io.grpc.ManagedChannelBuilder
import io.grpc.netty.shaded.io.grpc.netty.GrpcSslContexts
import io.grpc.netty.shaded.io.grpc.netty.NettyChannelBuilder
import io.grpc.netty.shaded.io.netty.channel.ChannelOption
import io.opentelemetry.api.OpenTelemetry
import kotlinx.rpc.grpc.client.GrpcClient
import java.net.InetAddress
import java.net.InetSocketAddress
import java.security.KeyStore
import java.security.cert.X509Certificate
import java.util.concurrent.TimeUnit
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager

/**
 * An endpoint of another instance. Only [EndpointResolver] makes it, so its address passed the check.
 *
 * @property host the name for SNI, for the check of the certificate, and for `:authority`
 * @property address the checked address of [host]. The client connects to it and never asks DNS.
 */
class FederationEndpoint internal constructor(val host: String, val address: InetAddress, val port: Int) {
    override fun toString() = "$host:$port"
}

/**
 * Creates the clients for other instances. A process needs one object, because all its clients share one limit for the
 * memory of the answers.
 *
 * @param extraAuthorities `FEDERATION_CA_FILE`: certificate authorities in addition to the ones of the JDK
 */
class FederationClients internal constructor(
    private val telemetry: OpenTelemetry,
    extraAuthorities: List<X509Certificate>,
    private val limits: (method: String) -> CallLimits,
    private val memory: MemoryBudget,
    private val clock: FederationClock,
) {
    constructor(telemetry: OpenTelemetry, extraAuthorities: List<X509Certificate> = emptyList()) : this(
        telemetry, extraAuthorities, FederationLimits::of, heldAnswers(), FederationClock.System,
    )

    private val trust = trustManager(extraAuthorities)

    /**
     * Creates a client with TLS for one endpoint. It connects on the first call and always to the same address. After a
     * failed connection, resolve the endpoint again and create a new client. The caller must shut it down.
     *
     * Each call needs [RequestSigner.call]. The result of a call reaches the code only after the check of the signature.
     */
    fun create(endpoint: FederationEndpoint): GrpcClient =
        ClientTransport.with(FederationChannelFactory(endpoint, telemetry, trust, SignedCallInterceptor(limits, memory, clock))) {
            // The factory ignores the credentials, but kotlinx-rpc calls it only with credentials.
            GrpcClient("${endpoint.host}:${endpoint.port}") { credentials = tls {} }
        }
}

/** The memory for the answers that the clients of one process hold. One registrable domain has half of it. */
internal fun heldAnswers(total: Long = answerMemory()) =
    MemoryBudget(total, share = total / 2)

/** Trusts the certificate authorities of the JDK and [extraAuthorities]. */
internal fun trustManager(extraAuthorities: List<X509Certificate>): X509TrustManager {
    fun create(store: KeyStore?): X509TrustManager = TrustManagerFactory
        .getInstance(TrustManagerFactory.getDefaultAlgorithm()).apply { init(store) }
        .trustManagers.filterIsInstance<X509TrustManager>().single()

    val default = create(null)
    if (extraAuthorities.isEmpty()) return default
    val store = KeyStore.getInstance(KeyStore.getDefaultType()).apply { load(null, null) }
    (default.acceptedIssuers.toList() + extraAuthorities).forEachIndexed { index, certificate ->
        store.setCertificateEntry("authority-$index", certificate)
    }
    return create(store)
}

private class FederationChannelFactory(
    private val endpoint: FederationEndpoint,
    private val telemetry: OpenTelemetry,
    private val trust: X509TrustManager,
    private val signatures: SignedCallInterceptor,
) : ChannelFactory {
    override fun create(target: String, credentials: ChannelCredentials): ManagedChannelBuilder<*> {
        val tls = GrpcSslContexts.forClient().protocols("TLSv1.3", "TLSv1.2").trustManager(trust)
        val builder = NettyChannelBuilder.forAddress(InetSocketAddress(endpoint.address, endpoint.port))
            .overrideAuthority(if (endpoint.port == HTTPS_PORT) endpoint.host else "${endpoint.host}:${endpoint.port}")
            .sslContext(tls.build())
            .withOption(ChannelOption.CONNECT_TIMEOUT_MILLIS, CONNECT_TIMEOUT_MILLIS)
            .maxInboundMetadataSize(FederationLimits.REQUEST_HEADER_BYTES)
            .maxInboundMessageSize(FederationLimits.ANSWER_MESSAGE_BYTES)
            .keepAliveTime(KEEP_ALIVE_SECONDS, TimeUnit.SECONDS)
            .keepAliveTimeout(KEEP_ALIVE_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .intercept(signatures)
            .intercept(federationClientTelemetry(telemetry))
        return ReconnectingChannelBuilder(builder)
    }

    private companion object {
        const val CONNECT_TIMEOUT_MILLIS = 5_000

        /**
         * A ping during a call finds a connection that ended without a sign, for example after a restart of a router. A call on a connection
         * without a use in the last 10 seconds sends a ping at once.
         */
        const val KEEP_ALIVE_SECONDS = 10L
        const val KEEP_ALIVE_TIMEOUT_SECONDS = 5L
    }
}
