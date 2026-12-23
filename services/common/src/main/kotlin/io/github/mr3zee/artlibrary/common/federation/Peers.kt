package io.github.mr3zee.artlibrary.common.federation

import java.util.concurrent.ConcurrentHashMap

/**
 * What this instance knows about other instances. The check of each call uses it, so each function answers from memory
 * and never waits for a database or the network.
 */
interface Peers {
    /**
     * Returns the key of [domain] with this [keyId]: the pinned key, or after a recheck also the new key. Returns `null` for
     * each other key, also for an older one.
     */
    fun key(domain: FederationDomain, keyId: String): InstancePublicKey?

    /** Tells if a user of this instance has a friendship with [domain]. Such a domain has reserved capacity. */
    fun isKnown(domain: FederationDomain): Boolean

    /** The mode, the block list, and the allowlist of the administrator. */
    fun isAllowed(domain: FederationDomain): Boolean
}

/** [Peers] without a database, for tests. */
class InMemoryPeers : Peers {
    private val keys = ConcurrentHashMap<FederationDomain, List<InstancePublicKey>>()
    private val known = ConcurrentHashMap.newKeySet<FederationDomain>()
    private val blocked = ConcurrentHashMap.newKeySet<FederationDomain>()

    fun setKeys(domain: FederationDomain, vararg keys: InstancePublicKey) {
        this.keys[domain] = keys.toList()
    }

    fun setKnown(domain: FederationDomain, isKnown: Boolean) {
        if (isKnown) known += domain else known -= domain
    }

    fun setAllowed(domain: FederationDomain, isAllowed: Boolean) {
        if (isAllowed) blocked -= domain else blocked += domain
    }

    override fun key(domain: FederationDomain, keyId: String) = keys[domain]?.find { it.id == keyId }
    override fun isKnown(domain: FederationDomain) = domain in known
    override fun isAllowed(domain: FederationDomain) = domain !in blocked
}
