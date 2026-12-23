package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.opentelemetry.api.OpenTelemetry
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

/**
 * A certificate for [hosts] that no known authority signed. A client trusts [certificate] only as an extra authority.
 *
 * @param start for example `-10d` for a certificate that ended 8 days ago. Then [certificate] is an own authority that signed it, because
 *   the JDK doesn't check the time of an authority.
 */
class TestTlsCertificate(vararg hosts: String, start: String? = null) {
    internal val context: SSLContext
    val certificate: X509Certificate

    init {
        val directory = Files.createTempDirectory("federation-tls")
        val file = directory.resolve("key.p12")
        fun makeKey(alias: String, vararg options: String) {
            val command = listOf(
                "${System.getProperty("java.home")}/bin/keytool", "-genkeypair", "-alias", alias, "-keyalg", "EC", "-groupname", "secp256r1",
                "-dname", "CN=$alias", "-validity", "2", "-storetype", "PKCS12", "-storepass", PASSWORD, "-keystore", file.toString(),
            ) + options
            val process = ProcessBuilder(command).redirectErrorStream(true).start()
            val output = process.inputStream.bufferedReader().readText()
            check(process.waitFor() == 0) { output }
        }
        val names = "san=${hosts.joinToString(",") { "dns:$it" }}"
        if (start == null) {
            makeKey("test", "-ext", names)
        } else {
            makeKey("authority", "-ext", "bc:c")
            makeKey("test", "-ext", names, "-startdate", start, "-signer", "authority")
        }
        val store = KeyStore.getInstance("PKCS12")
        Files.newInputStream(file).use { store.load(it, PASSWORD.toCharArray()) }
        Files.delete(file)
        Files.delete(directory)
        certificate = store.getCertificate(if (start == null) "test" else "authority") as X509Certificate
        if (start != null) store.deleteEntry("authority")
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

    /**
     * The connections of the self-test. DNS has no CAA record.
     *
     * @param webAppPort the port of the private web app in place of 8443
     * @param beforeCaa runs before each answer about a CAA record
     */
    fun createProbes(
        domain: FederationDomain,
        documentPort: Int,
        host: FederationDomain,
        port: Int,
        telemetry: OpenTelemetry,
        signer: RequestSigner,
        ownCalls: OwnCalls,
        webAppPort: Int = CLOSED_PORT,
        beforeCaa: suspend () -> Unit = {},
    ) = OwnEndpointProbes(
        domain, documentPort, host, port, resolver, authorities, telemetry, signer, ownCalls,
        {
            beforeCaa()
            CaaState.NO_RECORD
        },
        webAppPort,
    )

    private companion object {
        /** Nothing listens on it. */
        const val CLOSED_PORT = 1
    }
}
