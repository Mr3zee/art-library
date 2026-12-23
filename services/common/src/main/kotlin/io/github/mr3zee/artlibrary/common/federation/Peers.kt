package io.github.mr3zee.artlibrary.common.federation

import java.util.concurrent.ConcurrentHashMap
import kotlin.time.Duration.Companion.minutes
import kotlinx.coroutines.channels.Channel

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

/** Gets the domains whose document can have a new key. */
interface DocumentLoads {
    /**
     * The key of a request from [domain] isn't stored. It must return at once and can ignore the domain. The caller of
     * the request already has its answer.
     *
     * @param source the source address, or `null` when these limits are off
     */
    fun request(domain: FederationDomain, source: String?)
}

/**
 * The domains that wait for a load of their document, with the limits of the design. One worker takes them with [next].
 * A domain that breaks a limit is ignored: its next call comes again.
 */
class DocumentLoadQueue internal constructor(private val peers: Peers, clock: FederationClock) : DocumentLoads {
    constructor(peers: Peers) : this(peers, FederationClock.System)

    private val waiting = Channel<FederationDomain>(CAPACITY)
    private val perDomain = RateLimiter<FederationDomain>(1, 5.minutes, clock)
    private val perSource = RateLimiter<String>(5, 1.minutes, clock)
    private val unknown = RateLimiter<Unit>(30, 1.minutes, clock)
    private val reserved = RateLimiter<Unit>(30, 1.minutes, clock)

    override fun request(domain: FederationDomain, source: String?) {
        if (!peers.isAllowed(domain) || perDomain.tryAcquire(domain) != null) return
        val isAccepted = when {
            peers.isKnown(domain) -> reserved.tryAcquire(Unit) == null
            source != null && perSource.tryAcquire(source) != null -> false
            else -> unknown.tryAcquire(Unit) == null
        }
        if (!isAccepted || waiting.trySend(domain).isFailure) perDomain.giveBack(domain)
    }

    /** For a domain that an own user wants to contact. Returns `false` when the limit is reached. */
    fun requestForUser(domain: FederationDomain): Boolean =
        peers.isAllowed(domain) && reserved.tryAcquire(Unit) == null && waiting.trySend(domain).isSuccess

    suspend fun next(): FederationDomain = waiting.receive()

    private companion object {
        const val CAPACITY = 128
    }
}
