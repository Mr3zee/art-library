package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.common.LOOPBACK
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.nio.file.Files
import java.security.KeyStore
import java.security.cert.X509Certificate
import java.util.concurrent.CopyOnWriteArrayList
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLServerSocket
import kotlin.concurrent.thread
import kotlin.time.Duration.Companion.seconds

/** A certificate for [hosts] that no authority signed. A client trusts it only as an extra authority. */
class TestTlsCertificate(vararg hosts: String) {
    internal val context: SSLContext
    val certificate: X509Certificate

    init {
        val directory = Files.createTempDirectory("federation-tls")
        val file = directory.resolve("key.p12")
        val command = listOf(
            "${System.getProperty("java.home")}/bin/keytool", "-genkeypair", "-alias", "test", "-keyalg", "EC", "-groupname", "secp256r1",
            "-dname", "CN=test", "-ext", "san=${hosts.joinToString(",") { "dns:$it" }}", "-validity", "2", "-storetype", "PKCS12",
            "-storepass", PASSWORD, "-keystore", file.toString(),
        )
        val process = ProcessBuilder(command).redirectErrorStream(true).start()
        val output = process.inputStream.bufferedReader().readText()
        check(process.waitFor() == 0) { output }
        val store = KeyStore.getInstance("PKCS12")
        Files.newInputStream(file).use { store.load(it, PASSWORD.toCharArray()) }
        Files.delete(file)
        Files.delete(directory)
        certificate = store.getCertificate("test") as X509Certificate
        val keys = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()).apply { init(store, PASSWORD.toCharArray()) }
        context = SSLContext.getInstance("TLS").apply { init(keys.keyManagers, null, null) }
    }

    private companion object {
        const val PASSWORD = "password"
    }
}

/** A reverse proxy that ends TLS and forwards the bytes to [backend], a port of this computer. */
class TestTlsProxy(certificate: TestTlsCertificate, protocol: String, private val backend: () -> Int) : AutoCloseable {
    private val open = CopyOnWriteArrayList<Socket>()
    private val server = (certificate.context.serverSocketFactory.createServerSocket() as SSLServerSocket).apply {
        sslParameters = sslParameters.apply { applicationProtocols = arrayOf(protocol) }
        bind(InetSocketAddress(LOOPBACK, 0))
    }
    val port: Int get() = server.localPort

    init {
        start {
            while (true) {
                val client = server.accept().also { open += it }
                start {
                    val target = Socket(LOOPBACK, backend()).also { open += it }
                    start { forward(target, client) }
                    forward(client, target)
                }
            }
        }
    }

    private fun forward(from: Socket, to: Socket) {
        val buffer = ByteArray(16 * 1024)
        try {
            while (true) {
                val size = from.getInputStream().read(buffer)
                if (size < 0) break
                to.getOutputStream().run {
                    write(buffer, 0, size)
                    flush()
                }
            }
        } finally {
            from.close()
            to.close()
        }
    }

    private fun start(block: () -> Unit) {
        thread(isDaemon = true) {
            try {
                block()
            } catch (_: IOException) {
                // A connection ended.
            }
        }
    }

    override fun close() {
        server.close()
        open.forEach { it.close() }
    }
}

/**
 * The safe client with the names of a test. Each host has an address of this computer, which the real resolver never allows. All other
 * checks are the real ones.
 */
class TestAddresses(hosts: Set<String>, private val authorities: List<X509Certificate>) {
    private val local = InetAddress.getByAddress(byteArrayOf(127, 0, 0, 1))
    private val own = InetAddress.getByAddress(byteArrayOf(127, 0, 0, 2))
    val resolver = EndpointResolver(setOf(AddressKind.LOCAL), { OwnAddresses.Known(setOf(own)) }) { host ->
        if (host in hosts) listOf(local) else throw java.net.UnknownHostException(host)
    }

    /** @param port the port of the document in place of 443 */
    fun createLoader(port: (FederationDomain) -> Int) = DocumentLoader { domain ->
        HttpsDocumentLoader(resolver, authorities, port(domain), 5.seconds).use { it.load(domain) }
    }
}
