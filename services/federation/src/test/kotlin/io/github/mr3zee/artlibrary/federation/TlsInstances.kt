package io.github.mr3zee.artlibrary.federation

import com.sun.net.httpserver.HttpServer
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.FederationClients
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.RequestSigner
import io.github.mr3zee.artlibrary.common.federation.TestAddresses
import io.github.mr3zee.artlibrary.common.federation.TestTlsCertificate
import io.github.mr3zee.artlibrary.common.federation.TestTlsProxy
import io.github.mr3zee.artlibrary.federation.instance.PublicEndpoint
import io.github.mr3zee.artlibrary.federation.remote.InstanceConnections
import io.github.mr3zee.artlibrary.federation.remote.InstanceNetwork
import io.github.mr3zee.artlibrary.federation.remote.SignedInstanceCalls
import io.github.mr3zee.artlibrary.friends.v1.Friends
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceDocumentRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.opentelemetry.api.OpenTelemetry
import java.net.InetSocketAddress
import java.util.concurrent.atomic.AtomicInteger
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout

/** Two real services with TLS, signatures, the document of each domain, and the jobs of the service. Only the addresses are special. */
internal class TlsInstances(private val domains: List<String> = listOf("a.example", "b.example")) {
    private val certificates = domains.associateWith { TestTlsCertificate(it, "books.$it") }
    private val addresses =
        TestAddresses(domains.flatMap { listOf(it, "books.$it") }.toSet(), certificates.values.map { it.certificate })
    private val instances = mutableMapOf<String, Instance>()

    /** The gateway of the instance has the document, and port 8484 is behind a reverse proxy. */
    inner class Instance(val domain: String, telemetry: OpenTelemetry = OpenTelemetry.noop()) : AutoCloseable {
        private val app: TestFederation
        private val web = HttpServer.create(InetSocketAddress(LOOPBACK, 0), 0).apply {
            createContext("/.well-known/art-library") { exchange ->
                val text = runBlocking { app.settings.getInstanceDocument(GetInstanceDocumentRequest {}).document }
                exchange.sendResponseHeaders(200, text.length.toLong())
                exchange.responseBody.use { it.write(text.encodeToByteArray()) }
            }
            start()
        }
        private val documents = TestTlsProxy(certificates.getValue(domain), "http/1.1") { web.address.port }
        /** The number of connections of other instances. */
        val connections = AtomicInteger()

        /** The port of a server that answers in place of the service. */
        @Volatile
        var otherPort: Int? = null
        private val calls = TestTlsProxy(certificates.getValue(domain), "h2") {
            connections.incrementAndGet()
            otherPort ?: checkNotNull(app.server.externalPort)
        }
        val documentPort get() = documents.port
        val endpoint = PublicEndpoint(domain("books.$domain"), calls.port)
        val service get() = app

        init {
            app = TestFederation(domain, clock = null, telemetry = telemetry, realNetwork = Network(telemetry), hasJobs = true) { it.copy(publicEndpoint = endpoint) }
            instances[domain] = this
        }

        override fun close() {
            app.close()
            calls.close()
            documents.close()
            web.stop(0)
        }
    }

    private inner class Network(private val telemetry: OpenTelemetry) : InstanceNetwork {
        private val loader = addresses.createLoader { instances.getValue(it.toString()).documentPort }
        override fun createLoader() = loader
        override suspend fun loadOwnDocument(domain: FederationDomain): DocumentLoad = loader.load(domain)
        override fun createCalls(signer: RequestSigner, connections: InstanceConnections) = calls(signer, telemetry, connections)
        override suspend fun refreshOwnAddresses() = true
    }

    fun calls(
        signer: RequestSigner,
        telemetry: OpenTelemetry = OpenTelemetry.noop(),
        connections: InstanceConnections = InstanceConnections(),
    ) = SignedInstanceCalls(
        signer, addresses.resolver, FederationClients(telemetry, certificates.values.map { it.certificate }), connections,
    )
}

/** The services use the real time. */
internal suspend fun Person.waitFor(isDone: (Friends) -> Boolean) = withTimeout(40.seconds) {
    while (!isDone(view())) delay(100.milliseconds)
}
