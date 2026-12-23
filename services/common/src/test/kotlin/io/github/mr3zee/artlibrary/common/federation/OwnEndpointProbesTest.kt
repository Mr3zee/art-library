package io.github.mr3zee.artlibrary.common.federation

import com.sun.net.httpserver.HttpServer
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.opentelemetry.api.OpenTelemetry
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.nio.ByteBuffer
import kotlin.concurrent.thread
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlinx.coroutines.runBlocking

/** The connections of the self-test. The complete self-test has its tests in `services/federation`. */
class OwnEndpointProbesTest {
    private val host = domain("a.example")
    private val endpointHost = domain("books.a.example")

    private fun probes(resolver: EndpointResolver, port: Int = 443, certificate: TestTlsCertificate? = null) = OwnEndpointProbes(
        host, port, endpointHost, port, resolver, listOfNotNull(certificate?.certificate), OpenTelemetry.noop(),
        RequestSigner(host) { callerKey }, OwnCalls(), { CaaState.NOT_KNOWN }, webAppPort = port,
    )

    private fun local(host: String) = if (host == "nothing") emptyList() else listOf(InetAddress.getByName(LOOPBACK))
    private val localResolver = EndpointResolver(setOf(AddressKind.LOCAL), null, ::local)

    @Test
    fun obeysTheRulesForAddresses() = runBlocking {
        fun state(isPrivateAllowed: Boolean, vararg addresses: String) = runBlocking {
            probes(EndpointResolver.forSelfTest(isPrivateAllowed) { addresses.map(InetAddress::getByName) }).address(OwnHost.DOCUMENT)
        }
        assertEquals(AddressState.PUBLIC, state(false, "8.8.8.8"))
        assertEquals(AddressState.NONE, state(false))
        for (address in listOf("192.168.1.2", "10.0.0.1", "100.64.0.1", "fd00::1")) {
            assertEquals(AddressState.PRIVATE, state(false, address), address)
            assertEquals(AddressState.PUBLIC, state(true, address), address)
        }
        for (address in listOf("127.0.0.1", "169.254.169.254", "::1", "0.0.0.0", "100.100.100.200", "fd00:ec2::254")) {
            for (isAllowed in listOf(false, true)) assertEquals(AddressState.FORBIDDEN, state(isAllowed, address), address)
        }
        // One forbidden address is enough.
        assertEquals(AddressState.FORBIDDEN, state(false, "8.8.8.8", "192.168.1.2", "127.0.0.1"))
        assertEquals(AddressState.TOO_MANY, state(false, *Array(65) { "8.8.8.8" }))
    }

    @Test
    fun connectsToNoForbiddenAddress() = runBlocking {
        ServerSocket(0, 10, InetAddress.getByName(LOOPBACK)).use { server ->
            var connections = 0
            thread(isDaemon = true) { ignoreEnd { while (true) server.accept().close().also { connections++ } } }
            val probes = probes(EndpointResolver(emptySet(), null, ::local), server.localPort)
            assertEquals(HandshakeState.NO_CONNECTION, probes.handshake(OwnHost.ENDPOINT))
            assertEquals(DocumentLoad.Problem.FORBIDDEN_ADDRESS, (probes.document() as DocumentLoad.Failed).problem)
            assertEquals(null, probes.internalInterface())
            assertEquals(null, probes.webApp(OwnHost.DOCUMENT))
            assertFalse(probes.hasWebAppOnItsPort())
            assertEquals(OwnCallResult.Outcome.WRONG_SERVICE, probes.signedCall().outcome)
            Thread.sleep(100)
            assertEquals(0, connections)
        }
    }

    @Test
    fun checksTheCertificateAndTheProtocol() = runBlocking {
        suspend fun handshake(certificate: TestTlsCertificate, trusted: TestTlsCertificate?, protocol: String = "h2") =
            ServerSocket(0).use { backend ->
                TestTlsProxy(certificate, protocol) { backend.localPort }
                    .use { probes(localResolver, it.port, trusted).handshake(OwnHost.ENDPOINT) }
            }
        val valid = TestTlsCertificate("books.a.example")
        assertEquals(HandshakeState.HTTP2, handshake(valid, valid))
        assertEquals(HandshakeState.NO_HTTP2, handshake(valid, valid, "http/1.1"))
        assertEquals(HandshakeState.CERTIFICATE_NOT_VALID, handshake(valid, trusted = null))
        val other = TestTlsCertificate("b.example")
        assertEquals(HandshakeState.CERTIFICATE_NOT_VALID, handshake(other, other))
        val old = TestTlsCertificate("books.a.example", start = "-10d")
        assertEquals(HandshakeState.CERTIFICATE_EXPIRED, handshake(old, old))

        val closed = ServerSocket(0).use { it.localPort }
        assertEquals(HandshakeState.NO_CONNECTION, probes(localResolver, closed).handshake(OwnHost.ENDPOINT))
        ServerSocket(0, 10, InetAddress.getByName(LOOPBACK)).use { server ->
            thread(isDaemon = true) {
                ignoreEnd { while (true) server.accept().use { it.getOutputStream().write("SSH-2.0-x\r\n".toByteArray()) } }
            }
            assertEquals(HandshakeState.TLS_FAILED, probes(localResolver, server.localPort).handshake(OwnHost.ENDPOINT))
        }
    }

    @Test
    fun findsTheWebApp() = runBlocking {
        val certificate = TestTlsCertificate("a.example", "books.a.example")
        suspend fun state(status: Int, body: String): PublicState? {
            val web = HttpServer.create(InetSocketAddress(LOOPBACK, 0), 0).apply {
                createContext("/api/v1/instance") { exchange ->
                    exchange.sendResponseHeaders(status, body.length.toLong())
                    exchange.responseBody.use { it.write(body.encodeToByteArray()) }
                }
                start()
            }
            try {
                return TestTlsProxy(certificate, "http/1.1") { web.address.port }.use {
                    val probes = probes(localResolver, it.port, certificate)
                    probes.webApp(OwnHost.DOCUMENT).also { state -> assertEquals(state == PublicState.OPEN, probes.hasWebAppOnItsPort()) }
                }
            } finally {
                web.stop(0)
            }
        }
        assertEquals(PublicState.OPEN, state(200, """{"name":"x","registrationMode":"OPEN","hasAccounts":true}"""))
        assertEquals(PublicState.CLOSED, state(200, "<html>"))
        assertEquals(PublicState.CLOSED, state(200, "[]"))
        assertEquals(PublicState.CLOSED, state(404, "nothing"))
        assertFalse(probes(localResolver, ServerSocket(0).use { it.localPort }).hasWebAppOnItsPort())
    }

    /** A server thread ends when the test closes its socket. */
    private fun ignoreEnd(block: () -> Unit) {
        try {
            block()
        } catch (_: IOException) {
            // The test is over.
        }
    }

    // CAA records.

    private fun record(tag: String, value: String) = byteArrayOf(0, tag.length.toByte()) + tag.encodeToByteArray() + value.encodeToByteArray()

    @Test
    fun readsCaaRecords() {
        val account = "letsencrypt.org; validationmethods=dns-01; accounturi=https://acme.example/1"
        fun state(vararg records: ByteArray) = DnsCaaRecords.stateOf(records.toList())
        assertEquals(CaaState.WITH_ACCOUNT, state(record("issue", account)))
        assertEquals(CaaState.WITH_ACCOUNT, state(record("issue", account), record("issuewild", ";"), record("iodef", "mailto:x")))
        assertEquals(CaaState.WITHOUT_ACCOUNT, state(record("issue", "letsencrypt.org")))
        // The value `;` allows nobody, so the next certificate fails.
        assertEquals(CaaState.WITHOUT_ACCOUNT, state(record("issue", ";")))
        assertEquals(CaaState.WITHOUT_ACCOUNT, state(record("issue", ";"), record("issuewild", account)))
        // Each allowed authority can make a certificate.
        assertEquals(CaaState.WITHOUT_ACCOUNT, state(record("issue", account), record("ISSUE", "other.example")))
        assertEquals(CaaState.WITHOUT_ACCOUNT, state(record("iodef", "mailto:x")))
        for (broken in listOf(byteArrayOf(), byteArrayOf(0), byteArrayOf(0, 100, 1))) assertEquals(CaaState.WITHOUT_ACCOUNT, state(broken))
    }

    /** The JDK returns the bytes of a record type that it doesn't know. */
    @Test
    fun asksDnsForTheClosestRecord() {
        val asked = mutableListOf<String>()
        DatagramSocket(0, InetAddress.getByName(LOOPBACK)).use { socket ->
            thread(isDaemon = true) {
                ignoreEnd {
                    while (true) {
                        val packet = DatagramPacket(ByteArray(512), 512).also(socket::receive)
                        val answer = answer(packet.data.copyOf(packet.length), asked)
                        socket.send(DatagramPacket(answer, answer.size, packet.socketAddress))
                    }
                }
            }
            val records = DnsCaaRecords("dns://$LOOPBACK:${socket.localPort}")
            assertEquals(CaaState.WITH_ACCOUNT, runBlocking { records.find(domain("x.books.a.example")) })
            assertEquals(listOf("x.books.a.example", "books.a.example", "a.example"), asked.distinct())
            asked.clear()
            assertEquals(CaaState.NO_RECORD, runBlocking { records.find(domain("b.example")) })
            // The parent belongs to another owner.
            assertEquals(listOf("b.example"), asked.distinct())
        }
    }

    /** Only `a.example` has a record. `books.a.example` doesn't exist. */
    private fun answer(question: ByteArray, asked: MutableList<String>): ByteArray {
        val labels = mutableListOf<String>()
        var index = 12
        while (question[index] > 0) {
            labels += question.decodeToString(index + 1, index + 1 + question[index])
            index += question[index] + 1
        }
        val end = index + 5
        assertEquals(257, ByteBuffer.wrap(question).getShort(index + 1).toInt())
        val name = labels.joinToString(".").also(asked::add)
        val data = if (name == "a.example") record("issue", "ca.example;accounturi=x") else null
        val buffer = ByteBuffer.allocate(512)
        buffer.put(question, 0, 2).putShort((if (name == "books.a.example") 0x8183 else 0x8180).toShort())
        buffer.putShort(1).putShort(if (data == null) 0 else 1).putShort(0).putShort(0)
        buffer.put(question, 12, end - 12)
        if (data != null) buffer.putShort(0xC00C.toShort()).putShort(257).putShort(1).putInt(60).putShort(data.size.toShort()).put(data)
        return buffer.array().copyOf(buffer.position())
    }
}
