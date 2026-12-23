package io.github.mr3zee.artlibrary.common.federation

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpsConfigurator
import com.sun.net.httpserver.HttpsServer
import io.github.mr3zee.artlibrary.common.LOOPBACK
import kotlinx.coroutines.runBlocking
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.util.Collections
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.SSLContext
import kotlin.concurrent.thread
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

/** The loader with an HTTPS server. The name never resolves in DNS, so only the checked address can work. */
class DocumentLoaderTest {
    private val host = domain("b.invalid")
    private val key = InstanceKey.generate()
    private val document = """{"version":1,"domain":"b.invalid","keys":[{"public_key":"${encodeBase64Url(key.publicKey.toByteArray())}"}],""" +
        """"endpoints":[{"host":"b.invalid","port":443}],"protocols":["artlibrary.federation.v1"]}"""
    private val requests: MutableList<String> = Collections.synchronizedList(mutableListOf())
    private val loopback = InetAddress.getByName(LOOPBACK)

    private fun load(
        port: Int,
        addresses: List<InetAddress> = listOf(loopback),
        allowed: Set<AddressKind> = setOf(AddressKind.LOCAL),
        time: Duration = 20.seconds,
        trusted: TestCertificate = certificate,
    ): DocumentLoad = HttpsDocumentLoader(
        EndpointResolver(allowed, null, { addresses }), listOf(trusted.certificate), port, time,
    ).use { runBlocking { it.load(host) } }

    private fun <T> withServer(
        certificate: TestCertificate = Companion.certificate,
        answer: (HttpExchange) -> Unit = { it.send(200, document) },
        block: (port: Int) -> T,
    ): T {
        val context = SSLContext.getInstance("TLS").apply { init(certificate.keyManagers, null, null) }
        val server = HttpsServer.create(InetSocketAddress(LOOPBACK, 0), 0)
        val executor = Executors.newCachedThreadPool()
        server.executor = executor
        server.httpsConfigurator = HttpsConfigurator(context)
        server.createContext("/") { exchange ->
            requests += "${exchange.requestMethod} ${exchange.requestURI} ${exchange.requestHeaders.getFirst("Host")}"
            exchange.use(answer)
        }
        server.start()
        try {
            return block(server.address.port)
        } finally {
            server.stop(0)
            executor.shutdownNow()
        }
    }

    private fun HttpExchange.use(answer: (HttpExchange) -> Unit) = try {
        answer(this)
    } catch (_: java.io.IOException) {
        // The loader closed the connection.
    } finally {
        close()
    }

    private fun HttpExchange.send(status: Int, text: String) {
        val bytes = text.encodeToByteArray()
        sendResponseHeaders(status, bytes.size.toLong())
        responseBody.write(bytes)
    }

    private fun assertFails(problem: DocumentLoad.Problem, load: DocumentLoad) =
        assertEquals(problem, assertIs<DocumentLoad.Failed>(load).problem)

    @Test
    fun loadsADocument() = withServer { port ->
        val loaded = assertIs<DocumentLoad.Loaded>(load(port))
        assertEquals(key.publicKey, loaded.document.currentKey)
        assertEquals(listOf("GET /.well-known/art-library b.invalid:$port"), requests.toList())
    }

    @Test
    fun readsAnAnswerWithoutALength() = withServer(answer = { exchange ->
        exchange.sendResponseHeaders(200, 0)
        document.chunked(10).forEach { exchange.responseBody.write(it.encodeToByteArray()) }
    }) { port ->
        assertIs<DocumentLoad.Loaded>(load(port))
        Unit
    }

    @Test
    fun triesTheNextAddress() = withServer { port ->
        // Nothing listens on this address. All of 127.0.0.0/8 is local, but macOS has only 127.0.0.1.
        val dead = InetAddress.getByName("127.0.0.2")
        assertIs<DocumentLoad.Loaded>(load(port, listOf(dead, loopback)))
        Unit
    }

    /** Each connection fails at once. The answer of DNS has the same address 60 times. */
    @Test
    fun connectsToEachAddressOneTime() {
        val connections = AtomicInteger()
        ServerSocket(0, 100, loopback).use { server ->
            thread(isDaemon = true) {
                try {
                    while (true) server.accept().use { connections.incrementAndGet() }
                } catch (_: java.io.IOException) {
                    // The end of the test.
                }
            }
            assertFails(DocumentLoad.Problem.CONNECTION, load(server.localPort, List(60) { loopback }))
        }
        assertEquals(1, connections.get())
    }

    @Test
    fun connectsToNoForbiddenAddress() = withServer { port ->
        assertFails(DocumentLoad.Problem.FORBIDDEN_ADDRESS, load(port, allowed = emptySet()))
        val public = checkNotNull(parseAddress("8.8.8.8"))
        assertFails(DocumentLoad.Problem.FORBIDDEN_ADDRESS, load(port, listOf(public, loopback), allowed = emptySet()))
        assertFails(DocumentLoad.Problem.NO_ADDRESS, load(port, emptyList()))
        assertEquals(emptyList(), requests.toList())
    }

    @Test
    fun checksTheCertificateBeforeTheRequest() {
        val otherName = TestCertificate("other.invalid")
        withServer(otherName) { port -> assertFails(DocumentLoad.Problem.CONNECTION, load(port, trusted = otherName)) }
        withServer { port -> assertFails(DocumentLoad.Problem.CONNECTION, load(port, trusted = otherName)) }
        assertEquals(emptyList(), requests.toList())
    }

    @Test
    fun acceptsOnlyTheStatus200() {
        for (status in listOf(201, 301, 302, 307, 308, 404, 500)) withServer(answer = { exchange ->
            exchange.responseHeaders.add("Location", "/other")
            exchange.send(status, document)
        }) { port -> assertFails(DocumentLoad.Problem.STATUS, load(port)) }
        assertEquals(7, requests.size)
    }

    @Test
    fun limitsTheSize() {
        val large = document + " ".repeat(InstanceDocument.MAX_BYTES)
        withServer(answer = { it.send(200, large) }) { port -> assertFails(DocumentLoad.Problem.CONTENT, load(port)) }
        withServer(answer = { exchange ->
            exchange.sendResponseHeaders(200, 0)
            while (true) exchange.responseBody.write(ByteArray(1_000))
        }) { port -> assertFails(DocumentLoad.Problem.CONTENT, load(port)) }
        withServer(answer = { exchange ->
            exchange.responseHeaders.add("X", "a".repeat(20_000))
            exchange.send(200, document)
        }) { port ->
            assertFails(DocumentLoad.Problem.CONNECTION, load(port))
        }
        withServer(answer = { it.send(200, "{}") }) { port -> assertFails(DocumentLoad.Problem.CONTENT, load(port)) }
    }

    @Test
    fun limitsTheTime() {
        val end = CountDownLatch(1)
        withServer(answer = { exchange ->
            exchange.sendResponseHeaders(200, 0)
            exchange.responseBody.write(document.encodeToByteArray())
            exchange.responseBody.flush()
            end.await()
        }) { port ->
            assertFails(DocumentLoad.Problem.TIMEOUT, load(port, time = 700.milliseconds))
            end.countDown()
        }
        // This server accepts the connection and says nothing.
        ServerSocket(0, 1, loopback).use { silent ->
            assertFails(DocumentLoad.Problem.TIMEOUT, load(silent.localPort, time = 300.milliseconds))
        }
    }

    @Test
    fun reportsABrokenConnection() {
        ServerSocket(0, 1, loopback).use { server ->
            thread(isDaemon = true) { server.accept().use { it.getOutputStream().write("HTTP/1.1 200 OK\r\n\r\n".encodeToByteArray()) } }
            assertFails(DocumentLoad.Problem.CONNECTION, load(server.localPort))
        }
        val closed = ServerSocket(0, 1, loopback).use { it.localPort }
        assertFails(DocumentLoad.Problem.CONNECTION, load(closed))
    }

    private companion object {
        val certificate by lazy { TestCertificate("b.invalid") }
    }
}
