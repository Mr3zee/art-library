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
import io.opentelemetry.instrumentation.grpc.v1_6.GrpcTelemetry
import kotlinx.rpc.grpc.client.GrpcClient
import java.net.InetAddress
import java.net.InetSocketAddress
import java.security.cert.X509Certificate

/**
 * An endpoint of another instance.
 *
 * @property host the name for SNI, for the check of the certificate, and for `:authority`
 * @property address the checked address of [host]. The client connects to it and never asks DNS.
 */
internal data class FederationEndpoint(val host: String, val address: InetAddress, val port: Int)

/**
 * Creates a client with TLS for one endpoint of another instance. It connects on the first call.
 *
 * Each call needs a [CallSigner] in its coroutine context. The result of a call reaches the code only after the check of
 * the signature. Otherwise the call fails with `UNAVAILABLE` and the cause [UnverifiedAnswerException].
 *
 * @param trustedRoots the certificate authorities for a test. By default, the ones of the JDK.
 */
internal fun federationClient(
    endpoint: FederationEndpoint,
    telemetry: OpenTelemetry,
    trustedRoots: List<X509Certificate>? = null,
    limits: (method: String) -> CallLimits = FederationLimits::of,
): GrpcClient = ClientTransport.with(FederationChannelFactory(endpoint, telemetry, trustedRoots, limits)) {
    // The factory ignores the credentials, but kotlinx-rpc calls it only with credentials.
    GrpcClient("${endpoint.host}:${endpoint.port}") { credentials = tls {} }
}

private class FederationChannelFactory(
    private val endpoint: FederationEndpoint,
    private val telemetry: OpenTelemetry,
    private val trustedRoots: List<X509Certificate>?,
    private val limits: (method: String) -> CallLimits,
) : ChannelFactory {
    override fun create(target: String, credentials: ChannelCredentials): ManagedChannelBuilder<*> {
        val tls = GrpcSslContexts.forClient().protocols("TLSv1.3", "TLSv1.2")
        if (trustedRoots != null) tls.trustManager(trustedRoots)
        val builder = NettyChannelBuilder.forAddress(InetSocketAddress(endpoint.address, endpoint.port))
            .overrideAuthority(if (endpoint.port == HTTPS_PORT) endpoint.host else "${endpoint.host}:${endpoint.port}")
            .sslContext(tls.build())
            .withOption(ChannelOption.CONNECT_TIMEOUT_MILLIS, CONNECT_TIMEOUT_MILLIS)
            .maxInboundMetadataSize(FederationLimits.REQUEST_HEADER_BYTES)
            .maxInboundMessageSize(FederationLimits.ANSWER_MESSAGE_BYTES)
            .intercept(SignedCallInterceptor(limits))
            .intercept(GrpcTelemetry.create(telemetry.withoutPropagation()).createClientInterceptor())
        return ReconnectingChannelBuilder(builder)
    }

    private companion object {
        const val HTTPS_PORT = 443
        const val CONNECT_TIMEOUT_MILLIS = 5_000
    }
}
