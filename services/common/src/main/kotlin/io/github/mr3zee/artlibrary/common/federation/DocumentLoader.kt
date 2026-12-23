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
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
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

        /** The host has more than 64 addresses. */
        TOO_MANY_ADDRESSES,

        /** See [OwnAddresses.NotKnown]. */
        OWN_ADDRESS_NOT_KNOWN,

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
    endpoints: EndpointResolver,
    extraAuthorities: List<X509Certificate>,
    private val port: Int,
    private val time: Duration,
) : DocumentLoader, AutoCloseable {
    constructor(endpoints: EndpointResolver, extraAuthorities: List<X509Certificate> = emptyList()) :
        this(endpoints, extraAuthorities, HTTPS_PORT, 5.seconds)

    private val endpoints = endpoints.withOwnThreads()
    private val threads = NioEventLoopGroup(THREADS, DefaultThreadFactory("federation-documents", true))
    private val tls = SslContextBuilder.forClient().sslProvider(SslProvider.JDK).protocols("TLSv1.3", "TLSv1.2")
        .trustManager(trustManager(extraAuthorities)).build()

    override suspend fun load(domain: FederationDomain): DocumentLoad =
        withTimeoutOrNull(time) { loadWithoutLimit(domain) } ?: DocumentLoad.Failed(DocumentLoad.Problem.TIMEOUT)

    private suspend fun loadWithoutLimit(domain: FederationDomain): DocumentLoad =
        // The check of many keys needs some milliseconds, so it doesn't run on the threads of the connections.
        when (val answer = getFirst(domain, "/.well-known/art-library")) {
            is Answer.Problem -> DocumentLoad.Failed(answer.problem)
            is Answer.Content -> withContext(Dispatchers.Default) { InstanceDocument.parse(answer.bytes, domain) }
                ?.let(DocumentLoad::Loaded) ?: DocumentLoad.Failed(DocumentLoad.Problem.CONTENT)
        }

    /** Reads another small file of the own host with the same limits, for the self-test. */
    internal suspend fun loadBytes(host: FederationDomain, path: String): Answer =
        withTimeoutOrNull(time) { getFirst(host, path) } ?: Answer.Problem(DocumentLoad.Problem.TIMEOUT)

    /** Returns the answer of the first address with a connection. */
    private suspend fun getFirst(domain: FederationDomain, path: String): Answer {
        val addresses = try {
            endpoints.resolve(domain, port)
        } catch (e: EndpointException) {
            return Answer.Problem(
                when (e.problem) {
                    EndpointException.Problem.NO_ADDRESS -> DocumentLoad.Problem.NO_ADDRESS
                    EndpointException.Problem.TOO_MANY_ADDRESSES -> DocumentLoad.Problem.TOO_MANY_ADDRESSES
                    EndpointException.Problem.OWN_ADDRESS_NOT_KNOWN -> DocumentLoad.Problem.OWN_ADDRESS_NOT_KNOWN
                    else -> DocumentLoad.Problem.FORBIDDEN_ADDRESS
                },
            )
        }
        for (endpoint in addresses) {
            return try {
                get(endpoint, path)
            } catch (_: IOException) {
                continue
            }
        }
        return Answer.Problem(DocumentLoad.Problem.CONNECTION)
    }

    /** @throws IOException when the next address can still work */
    private suspend fun get(endpoint: FederationEndpoint, path: String): Answer {
        val result = CompletableDeferred<Answer>()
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
                            Exchange(endpoint, path, result),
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

    internal sealed interface Answer {
        class Content(val bytes: ByteArray) : Answer
        class Problem(val problem: DocumentLoad.Problem) : Answer
    }

    private class Exchange(
        private val endpoint: FederationEndpoint,
        private val path: String,
        private val result: CompletableDeferred<Answer>,
    ) : SimpleChannelInboundHandler<FullHttpResponse>() {
        private var isConnected = false

        /** The request leaves only after the check of the certificate. */
        override fun userEventTriggered(context: ChannelHandlerContext, event: Any) {
            if (event is SslHandshakeCompletionEvent && event.isSuccess) {
                isConnected = true
                val request = DefaultFullHttpRequest(HttpVersion.HTTP_1_1, HttpMethod.GET, path)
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
                response.decoderResult().isFailure -> Answer.Problem(DocumentLoad.Problem.CONNECTION)
                response.status().code() != 200 -> Answer.Problem(DocumentLoad.Problem.STATUS)
                else -> Answer.Content(ByteBufUtil.getBytes(response.content()))
            }
            result.complete(load)
            context.close()
        }

        override fun exceptionCaught(context: ChannelHandlerContext, cause: Throwable) {
            val isTooLarge = cause is io.grpc.netty.shaded.io.netty.handler.codec.TooLongFrameException
            if (isTooLarge) result.complete(Answer.Problem(DocumentLoad.Problem.CONTENT)) else fail(cause)
            context.close()
        }

        override fun channelInactive(context: ChannelHandlerContext) = fail(null)

        private fun fail(cause: Throwable?) {
            if (isConnected) result.complete(Answer.Problem(DocumentLoad.Problem.CONNECTION))
            else result.completeExceptionally(IOException("No connection", cause))
        }
    }

    private companion object {
        const val THREADS = 4
        const val CONNECT_TIMEOUT_MILLIS = 2_000
        const val MAX_LINE = 1_024
        const val MAX_HEADERS = 8_192
        const val MAX_CHUNK = 8_192
    }
}
