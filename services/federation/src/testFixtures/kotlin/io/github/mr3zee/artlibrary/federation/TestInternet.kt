package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.FederationClients
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.OwnCalls
import io.github.mr3zee.artlibrary.common.federation.RequestSigner
import io.github.mr3zee.artlibrary.common.federation.TestAddresses
import io.github.mr3zee.artlibrary.common.federation.TestTlsCertificate
import io.github.mr3zee.artlibrary.common.federation.TestTlsProxy
import io.github.mr3zee.artlibrary.federation.instance.PublicEndpoint
import io.github.mr3zee.artlibrary.federation.remote.InstanceConnections
import io.github.mr3zee.artlibrary.federation.remote.InstanceNetwork
import io.github.mr3zee.artlibrary.federation.remote.SignedInstanceCalls
import io.opentelemetry.api.OpenTelemetry
import java.util.concurrent.atomic.AtomicInteger
import kotlin.time.Clock

/**
 * The names and the certificates of some instances on this computer. The services use the real network with TLS. Only the addresses are special.
 */
class TestInternet(domains: List<String>) {
    private val certificates = domains.associateWith { TestTlsCertificate(it, "books.$it") }
    internal val addresses =
        TestAddresses(domains.flatMap { listOf(it, "books.$it") }.toSet(), certificates.values.map { it.certificate })
    private val sites = mutableMapOf<String, Site>()

    /** Runs before each answer of DNS about a CAA record. */
    @Volatile
    var beforeCaa: suspend () -> Unit = {}

    /**
     * The reverse proxy of one instance.
     *
     * @param web the port with the document
     * @param calls the port of `federation` for other instances
     * @param protocol the protocol of the endpoint in ALPN
     */
    inner class Site(domain: String, web: () -> Int, calls: () -> Int, protocol: String = "h2") : AutoCloseable {
        /** The number of connections of other instances. */
        val connections = AtomicInteger()

        /** The port of a server that answers in place of the service. */
        @Volatile
        var otherPort: Int? = null
        private val documents = TestTlsProxy(certificates.getValue(domain), "http/1.1", web)
        private val service = TestTlsProxy(certificates.getValue(domain), protocol) {
            connections.incrementAndGet()
            otherPort ?: calls()
        }
        val documentPort get() = documents.port
        val endpoint = PublicEndpoint(checkNotNull(FederationDomain.parse("books.$domain")), service.port)

        init {
            sites[domain] = this
        }

        override fun close() {
            service.close()
            documents.close()
        }
    }

    internal fun network(telemetry: OpenTelemetry): InstanceNetwork = object : InstanceNetwork {
        private val loader = addresses.createLoader { sites[it.toString()]?.documentPort ?: 443 }
        override fun createLoader() = loader
        override suspend fun loadOwnDocument(domain: FederationDomain): DocumentLoad = loader.load(domain)
        override fun createProbes(domain: FederationDomain, endpoint: PublicEndpoint, signer: RequestSigner, ownCalls: OwnCalls) =
            addresses.createProbes(
                domain, sites.getValue(domain.toString()).documentPort, endpoint.host, endpoint.port, telemetry, signer, ownCalls,
                beforeCaa = { beforeCaa() },
            )

        override fun createCalls(signer: RequestSigner, connections: InstanceConnections) = calls(signer, telemetry, connections)
        override suspend fun refreshOwnAddresses() = true
    }

    internal fun calls(signer: RequestSigner, telemetry: OpenTelemetry, connections: InstanceConnections) = SignedInstanceCalls(
        signer, addresses.resolver, FederationClients(telemetry, certificates.values.map { it.certificate }), connections,
    )

    /** Starts the service with this network. */
    fun startFederation(config: FederationConfig, telemetry: OpenTelemetry, clock: Clock = Clock.System): Federation =
        startFederation(config, telemetry, clock, network(telemetry))
}
