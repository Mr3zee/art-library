package io.github.mr3zee.artlibrary.common.federation

import io.grpc.netty.shaded.io.netty.bootstrap.Bootstrap
import io.grpc.netty.shaded.io.netty.buffer.ByteBufUtil
import io.grpc.netty.shaded.io.netty.channel.ChannelHandlerContext
import io.grpc.netty.shaded.io.netty.channel.ChannelInitializer
import io.grpc.netty.shaded.io.netty.channel.ChannelOption
import io.grpc.netty.shaded.io.netty.channel.SimpleChannelInboundHandler
import io.grpc.netty.shaded.io.netty.channel.nio.NioEventLoopGroup
import io.grpc.netty.shaded.io.netty.channel.socket.SocketChannel
import io.grpc.netty.shaded.io.netty.channel.socket.nio.NioSocketChannel
import io.grpc.netty.shaded.io.netty.handler.codec.http.DefaultFullHttpRequest
import io.grpc.netty.shaded.io.netty.handler.codec.http.FullHttpResponse
import io.grpc.netty.shaded.io.netty.handler.codec.http.HttpClientCodec
import io.grpc.netty.shaded.io.netty.handler.codec.http.HttpHeaderNames
import io.grpc.netty.shaded.io.netty.handler.codec.http.HttpHeaderValues
import io.grpc.netty.shaded.io.netty.handler.codec.http.HttpMethod
import io.grpc.netty.shaded.io.netty.handler.codec.http.HttpObjectAggregator
import io.grpc.netty.shaded.io.netty.handler.codec.http.HttpVersion
import io.grpc.netty.shaded.io.netty.handler.ssl.SslContextBuilder
import io.grpc.netty.shaded.io.netty.handler.ssl.SslHandshakeCompletionEvent
import io.grpc.netty.shaded.io.netty.handler.ssl.SslProvider
import io.grpc.netty.shaded.io.netty.util.concurrent.DefaultThreadFactory
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull
import java.io.IOException
import java.security.cert.X509Certificate
import java.util.concurrent.TimeUnit
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

/** Loads the document of another instance. The recheck of a changed key uses it. */
fun interface DocumentLoader {
    /** Never throws for a problem of the other side. */
    suspend fun load(domain: FederationDomain): DocumentLoad
}

sealed interface DocumentLoad {
    class Loaded(val document: InstanceDocument) : DocumentLoad

    /** A failed load is never a change of a key. The pinned key stays valid. */
    class Failed(val problem: Problem) : DocumentLoad

    enum class Problem {
        NO_ADDRESS,

        /** The address isn't public. The other checks didn't run. */
        FORBIDDEN_ADDRESS,

        /** No connection, no valid certificate, or an answer that isn't HTTP. */
        CONNECTION,
        TIMEOUT,

        /** The status isn't 200, for example for a redirect. */
        STATUS,

        /** The answer is too large, or it isn't a document of this domain. */
        CONTENT,
    }
}

/**
 * Loads documents with HTTPS from port 443. It connects only to an address that [endpoints] checked, follows no redirect,
 * and uses no proxy of the system.
 *
 * @param extraAuthorities `FEDERATION_CA_FILE`
 */
class HttpsDocumentLoader internal constructor(
    private val endpoints: EndpointResolver,
    extraAuthorities: List<X509Certificate>,
    private val port: Int,
    private val time: Duration,
) : DocumentLoader, AutoCloseable {
    constructor(endpoints: EndpointResolver, extraAuthorities: List<X509Certificate> = emptyList()) :
        this(endpoints, extraAuthorities, HTTPS_PORT, 5.seconds)

    private val threads = NioEventLoopGroup(1, DefaultThreadFactory("federation-documents", true))
    private val tls = SslContextBuilder.forClient().sslProvider(SslProvider.JDK).protocols("TLSv1.3", "TLSv1.2")
        .trustManager(trustManager(extraAuthorities)).build()

    override suspend fun load(domain: FederationDomain): DocumentLoad =
        withTimeoutOrNull(time) { loadWithoutLimit(domain) } ?: DocumentLoad.Failed(DocumentLoad.Problem.TIMEOUT)

    private suspend fun loadWithoutLimit(domain: FederationDomain): DocumentLoad {
        val addresses = try {
            endpoints.resolve(domain, port)
        } catch (e: EndpointException) {
            return DocumentLoad.Failed(
                when (e.problem) {
                    EndpointException.Problem.NO_ADDRESS -> DocumentLoad.Problem.NO_ADDRESS
                    else -> DocumentLoad.Problem.FORBIDDEN_ADDRESS
                },
            )
        }
        for (endpoint in addresses) {
            val answer = try {
                get(endpoint)
            } catch (_: IOException) {
                continue
            }
            return answer
        }
        return DocumentLoad.Failed(DocumentLoad.Problem.CONNECTION)
    }

    /** @throws IOException when the next address can still work */
    private suspend fun get(endpoint: FederationEndpoint): DocumentLoad {
        val result = CompletableDeferred<DocumentLoad>()
        val connection = Bootstrap().group(threads).channel(NioSocketChannel::class.java)
            .option(ChannelOption.CONNECT_TIMEOUT_MILLIS, CONNECT_TIMEOUT_MILLIS)
            .handler(
                object : ChannelInitializer<SocketChannel>() {
                    override fun initChannel(channel: SocketChannel) {
                        val engine = tls.newEngine(channel.alloc(), endpoint.host, endpoint.port)
                        // Without this algorithm, the JDK doesn't compare the name with the certificate.
                        engine.sslParameters = engine.sslParameters.apply { endpointIdentificationAlgorithm = "HTTPS" }
                        channel.pipeline().addLast(
                            io.grpc.netty.shaded.io.netty.handler.ssl.SslHandler(engine),
                            HttpClientCodec(MAX_LINE, MAX_HEADERS, MAX_CHUNK),
                            HttpObjectAggregator(InstanceDocument.MAX_BYTES),
                            Exchange(endpoint, result),
                        )
                    }
                },
            )
            .connect(endpoint.address, endpoint.port)
        connection.addListener { if (!it.isSuccess) result.completeExceptionally(IOException("No connection", it.cause())) }
        try {
            return result.await()
        } finally {
            connection.cancel(false)
            connection.channel().close()
        }
    }

    override fun close() {
        threads.shutdownGracefully(0, 1, TimeUnit.SECONDS)
    }

    private class Exchange(private val endpoint: FederationEndpoint, private val result: CompletableDeferred<DocumentLoad>) :
        SimpleChannelInboundHandler<FullHttpResponse>() {
        private var isConnected = false

        /** The request leaves only after the check of the certificate. */
        override fun userEventTriggered(context: ChannelHandlerContext, event: Any) {
            if (event is SslHandshakeCompletionEvent && event.isSuccess) {
                isConnected = true
                val request = DefaultFullHttpRequest(HttpVersion.HTTP_1_1, HttpMethod.GET, "/.well-known/art-library")
                val host = if (endpoint.port == HTTPS_PORT) endpoint.host else "${endpoint.host}:${endpoint.port}"
                request.headers().set(HttpHeaderNames.HOST, host)
                    .set(HttpHeaderNames.CONNECTION, HttpHeaderValues.CLOSE)
                    .set(HttpHeaderNames.ACCEPT, HttpHeaderValues.APPLICATION_JSON)
                    .set(HttpHeaderNames.USER_AGENT, "ArtLibrary")
                context.writeAndFlush(request)
            }
            context.fireUserEventTriggered(event)
        }

        override fun channelRead0(context: ChannelHandlerContext, response: FullHttpResponse) {
            val load = when {
                response.decoderResult().isFailure -> DocumentLoad.Failed(DocumentLoad.Problem.CONNECTION)
                response.status().code() != 200 -> DocumentLoad.Failed(DocumentLoad.Problem.STATUS)
                else -> {
                    val document = FederationDomain.parse(endpoint.host)
                        ?.let { InstanceDocument.parse(ByteBufUtil.getBytes(response.content()), it) }
                    document?.let(DocumentLoad::Loaded) ?: DocumentLoad.Failed(DocumentLoad.Problem.CONTENT)
                }
            }
            result.complete(load)
            context.close()
        }

        override fun exceptionCaught(context: ChannelHandlerContext, cause: Throwable) {
            val isTooLarge = cause is io.grpc.netty.shaded.io.netty.handler.codec.TooLongFrameException
            if (isTooLarge) result.complete(DocumentLoad.Failed(DocumentLoad.Problem.CONTENT)) else fail(cause)
            context.close()
        }

        override fun channelInactive(context: ChannelHandlerContext) = fail(null)

        private fun fail(cause: Throwable?) {
            if (isConnected) result.complete(DocumentLoad.Failed(DocumentLoad.Problem.CONNECTION))
            else result.completeExceptionally(IOException("No connection", cause))
        }
    }

    private companion object {
        const val CONNECT_TIMEOUT_MILLIS = 2_000
        const val MAX_LINE = 1_024
        const val MAX_HEADERS = 8_192
        const val MAX_CHUNK = 8_192
    }
}
