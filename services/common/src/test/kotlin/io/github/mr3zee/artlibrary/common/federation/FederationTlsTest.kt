package io.github.mr3zee.artlibrary.common.federation

import com.sun.net.httpserver.HttpsConfigurator
import com.sun.net.httpserver.HttpsServer
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.federation.v1.GetCapabilitiesRequest
import io.github.mr3zee.artlibrary.federation.v1.InstanceService
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.grpc.Status
import io.grpc.netty.shaded.io.grpc.netty.GrpcSslContexts
import io.grpc.netty.shaded.io.netty.bootstrap.ServerBootstrap
import io.grpc.netty.shaded.io.netty.channel.ChannelHandlerContext
import io.grpc.netty.shaded.io.netty.channel.ChannelInitializer
import io.grpc.netty.shaded.io.netty.channel.SimpleChannelInboundHandler
import io.grpc.netty.shaded.io.netty.channel.nio.NioEventLoopGroup
import io.grpc.netty.shaded.io.netty.channel.socket.SocketChannel
import io.grpc.netty.shaded.io.netty.channel.socket.nio.NioServerSocketChannel
import io.grpc.netty.shaded.io.netty.handler.codec.http2.DefaultHttp2Headers
import io.grpc.netty.shaded.io.netty.handler.codec.http2.DefaultHttp2HeadersFrame
import io.grpc.netty.shaded.io.netty.handler.codec.http2.Http2FrameCodecBuilder
import io.grpc.netty.shaded.io.netty.handler.codec.http2.Http2HeadersFrame
import io.grpc.netty.shaded.io.netty.handler.ssl.SslContextBuilder
import kotlinx.rpc.withService
import org.junit.jupiter.api.assertThrows
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.UnknownHostException
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import kotlin.test.Test
import kotlin.test.assertEquals

/** The connection to a checked address with the name of the endpoint. */
class FederationTlsTest {
    private suspend fun kotlinx.rpc.grpc.client.GrpcClient.features(): List<String> =
        withService<InstanceService>().getCapabilities(GetCapabilitiesRequest {}).features

    @Test
    fun connectsToTheAddressWithTheNameOfTheEndpoint() = TestInstance().use { instance ->
        assertThrows<UnknownHostException> { InetAddress.getByName(ENDPOINT_HOST) }
        TlsProxy(instance.port).use { proxy ->
            assertEquals(listOf("x"), withClient(testClient(proxy.port)) { it.features() })
            assertEquals(listOf<String?>("$ENDPOINT_HOST:${proxy.port}"), proxy.authorities.toList())
            assertEquals(listOf(ENDPOINT_HOST), proxy.serverNames.toList())
        }
    }

    @Test
    fun rejectsCertificatesOfOtherNamesAndAuthorities() = TestInstance().use { instance ->
        val otherName = TestCertificate("other.b.invalid")
        TlsProxy(instance.port, otherName).use { proxy ->
            val answer = withClient(testClient(proxy.port, root = otherName.certificate)) { unverified { it.features() } }
            assertEquals(Status.Code.UNAVAILABLE, answer.status.code)
        }
        TlsProxy(instance.port).use { proxy ->
            // The certificate authorities of the JDK.
            val answer = withClient(testClient(proxy.port, root = null)) { unverified { it.features() } }
            assertEquals(Status.Code.UNAVAILABLE, answer.status.code)
            assertEquals(emptyList(), proxy.authorities)
        }
        assertEquals(emptyList(), instance.guard.calls)
    }

    @Test
    fun ignoresTheProxyOfTheSystemProperties() {
        val properties = mapOf("https.proxyHost" to LOOPBACK, "https.proxyPort" to "1", "http.nonProxyHosts" to "")
        val before = properties.keys.associateWith(System::getProperty)
        properties.forEach(System::setProperty)
        try {
            TestInstance().use { instance ->
                TlsProxy(instance.port).use { proxy ->
                    assertEquals(listOf("x"), withClient(testClient(proxy.port)) { it.features() })
                }
            }
        } finally {
            for ((name, value) in before) if (value == null) System.clearProperty(name) else System.setProperty(name, value)
        }
    }

    @Test
    fun needsHttp2() {
        val requests = AtomicInteger()
        val context = SSLContext.getInstance("TLS").apply { init(endpointCertificate.keyManagers, null, null) }
        val server = HttpsServer.create(InetSocketAddress(LOOPBACK, 0), 0)
        server.httpsConfigurator = HttpsConfigurator(context)
        server.createContext("/") { exchange ->
            requests.incrementAndGet()
            exchange.sendResponseHeaders(200, -1)
            exchange.close()
        }
        server.start()
        try {
            val answer = withClient(testClient(server.address.port)) { unverified { it.features() } }
            assertEquals(Status.Code.UNAVAILABLE, answer.status.code)
            assertEquals(0, requests.get())
        } finally {
            server.stop(0)
        }
    }

    @Test
    fun followsNoRedirect() = TestInstance().use { instance ->
        TlsProxy(instance.port).use { target ->
            val requests = AtomicInteger()
            val group = NioEventLoopGroup(1)
            try {
                val location = "https://$ENDPOINT_HOST:${target.port}/$CAPABILITIES"
                val port = redirectingServer(group, location, requests)
                val answer = withClient(testClient(port)) { unverified { it.features() } }
                assertEquals(1, requests.get())
                assertEquals(null, answer.trailers.get(FederationMetadata.RESPONSE_SIGNATURE))
                assertEquals(emptyList(), target.authorities)
                assertEquals(emptyList(), instance.guard.calls)
            } finally {
                group.shutdownGracefully()
            }
        }
    }

    private fun redirectingServer(group: NioEventLoopGroup, location: String, requests: AtomicInteger): Int {
        val factory = object : KeyManagerFactory(
            object : javax.net.ssl.KeyManagerFactorySpi() {
                override fun engineInit(store: java.security.KeyStore?, password: CharArray?) = Unit
                override fun engineInit(parameters: javax.net.ssl.ManagerFactoryParameters?) = Unit
                override fun engineGetKeyManagers() = endpointCertificate.keyManagers
            },
            null, "test",
        ) {}
        val tls = GrpcSslContexts.configure(SslContextBuilder.forServer(factory)).build()
        val handler = object : ChannelInitializer<SocketChannel>() {
            override fun initChannel(channel: SocketChannel) {
                channel.pipeline().addLast(
                    tls.newHandler(channel.alloc()),
                    Http2FrameCodecBuilder.forServer().build(),
                    object : SimpleChannelInboundHandler<Http2HeadersFrame>() {
                        override fun channelRead0(context: ChannelHandlerContext, frame: Http2HeadersFrame) {
                            requests.incrementAndGet()
                            val headers = DefaultHttp2Headers().status("307").add("location", location)
                            context.writeAndFlush(DefaultHttp2HeadersFrame(headers, true).stream(frame.stream()))
                        }
                    },
                )
            }
        }
        val server = ServerBootstrap().group(group).channel(NioServerSocketChannel::class.java).childHandler(handler)
            .bind(LOOPBACK, 0).sync().channel()
        return (server.localAddress() as InetSocketAddress).port
    }
}
