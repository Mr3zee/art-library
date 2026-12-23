package io.github.mr3zee.artlibrary.federation.remote

import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.DocumentLoader
import io.github.mr3zee.artlibrary.common.federation.EndpointResolver
import io.github.mr3zee.artlibrary.common.federation.FederationClients
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.HttpsDocumentLoader
import io.github.mr3zee.artlibrary.common.federation.OwnAddresses
import io.github.mr3zee.artlibrary.common.federation.OwnCalls
import io.github.mr3zee.artlibrary.common.federation.OwnEndpointProbes
import io.github.mr3zee.artlibrary.common.federation.RequestSigner
import io.github.mr3zee.artlibrary.federation.FederationConfig
import io.github.mr3zee.artlibrary.federation.instance.PublicEndpoint
import io.opentelemetry.api.OpenTelemetry

/** The contact with the network. A test replaces it. */
internal interface InstanceNetwork {
    /** The scheduler of the loads needs one loader for each group of domains. */
    fun createLoader(): DocumentLoader

    /** Loads the published document of the own domain. */
    suspend fun loadOwnDocument(domain: FederationDomain): DocumentLoad

    /** The connections of the self-test to the own domain and the own [endpoint]. */
    fun createProbes(domain: FederationDomain, endpoint: PublicEndpoint, signer: RequestSigner, ownCalls: OwnCalls): OwnEndpointProbes

    /** @param connections for the visits. The caller closes them. */
    fun createCalls(signer: RequestSigner, connections: InstanceConnections): InstanceCalls

    /** Looks for the own addresses again. Returns false when they aren't known. */
    suspend fun refreshOwnAddresses(): Boolean
}

/**
 * @param ownHosts the own domain and the host of the own endpoint
 * @param resolverForSelfTest gets `FEDERATION_ALLOW_PRIVATE_ADDRESSES`. Only a test replaces it.
 */
internal class PublicNetwork(
    private val config: FederationConfig,
    private val ownHosts: Set<FederationDomain>,
    private val telemetry: OpenTelemetry,
    private val resolverForSelfTest: (Boolean) -> EndpointResolver = EndpointResolver::forSelfTest,
) : InstanceNetwork {
    @Volatile
    private var ownAddresses: OwnAddresses = OwnAddresses.NotKnown

    /** Its first use is after the first lookup of the own addresses, because it warns when they aren't known. */
    private val resolver by lazy { EndpointResolver(config.allowsPrivateAddresses) { ownAddresses } }

    override fun createLoader() = HttpsDocumentLoader(resolver, config.extraAuthorities)

    /**
     * The only host of this call is the own domain from the configuration. The normal resolver never calls the own address, and the
     * own network can answer with a private one.
     */
    override suspend fun loadOwnDocument(domain: FederationDomain): DocumentLoad {
        require(domain in ownHosts)
        return HttpsDocumentLoader(EndpointResolver.forSelfTest(allowPrivateAddresses = true), config.extraAuthorities)
            .use { it.load(domain) }
    }

    /** Other than [loadOwnDocument], a private address needs `FEDERATION_ALLOW_PRIVATE_ADDRESSES`: the test says nothing about the outside. */
    override fun createProbes(domain: FederationDomain, endpoint: PublicEndpoint, signer: RequestSigner, ownCalls: OwnCalls): OwnEndpointProbes {
        require(domain in ownHosts && endpoint.host in ownHosts)
        return OwnEndpointProbes(
            domain, endpoint.host, endpoint.port, resolverForSelfTest(config.allowsPrivateAddresses), config.extraAuthorities, telemetry,
            signer, ownCalls,
        )
    }

    override fun createCalls(signer: RequestSigner, connections: InstanceConnections) =
        SignedInstanceCalls(signer, resolver, FederationClients(telemetry, config.extraAuthorities), connections)

    /** A lookup that fails keeps the last known addresses. */
    override suspend fun refreshOwnAddresses(): Boolean {
        val found = OwnAddresses.lookUp(ownHosts)
        if (found is OwnAddresses.Known) ownAddresses = found
        return ownAddresses is OwnAddresses.Known
    }
}
