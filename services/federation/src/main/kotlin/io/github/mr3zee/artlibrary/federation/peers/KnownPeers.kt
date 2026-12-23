package io.github.mr3zee.artlibrary.federation.peers

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.common.federation.Peers
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState
import io.github.mr3zee.artlibrary.federation.instance.Instance
import io.github.mr3zee.artlibrary.federation.lockDomain
import io.github.mr3zee.artlibrary.federation.nowInMicros
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.concurrent.ConcurrentHashMap
import kotlin.time.Clock
import kotlin.time.Duration.Companion.days
import kotlin.time.Instant
import kotlin.time.toJavaInstant
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.slf4j.LoggerFactory

/** The states with an agreement of the own user. */
internal val AGREED = listOf(FriendshipState.CONFIRMING, FriendshipState.ACTIVE)

/** What the administrator sees about another instance. It has no user, no number, and no time of a contact (P-049, P-052). */
internal class KnownInstanceView(
    val domain: String,
    val isReachable: Boolean?,
    val lastError: Pair<PeerError, LocalDate>?,
    val hasNewLock: Boolean,
)

/**
 * The other instances, for the check of each call. The database has them, and this object answers from a copy in memory. A
 * change is first in the database and then in the copy. The decisions about a record use the database only.
 */
internal class KnownPeers(
    private val database: ServiceDatabase,
    private val instance: Instance,
    private val clock: Clock,
) : Peers {
    private class Copy(val keys: PeerKeys?, val isKnown: Boolean)

    private val stored = ConcurrentHashMap<FederationDomain, Copy>()
    val strangers = StrangerKeys()

    /** One change of the keys at a time. */
    private val changes = Mutex()

    override fun key(domain: FederationDomain, keyId: String): InstancePublicKey? =
        (stored[domain]?.keys ?: strangers.find(domain, clock.now()))?.find(keyId)

    override fun isKnown(domain: FederationDomain): Boolean = stored[domain]?.isKnown == true

    override fun isAllowed(domain: FederationDomain): Boolean = instance.allows(domain.toString())

    /** Fills the copy. Call it before the port opens. */
    suspend fun open() = changes.withLock {
        val now = clock.nowInMicros()
        val (peers, known) = database.query { PeerStore.all() to PeerStore.domainsWith(AGREED, now).toSet() }
        for (peer in peers) stored[peer.domain] = Copy(peer.keys, peer.domain.toString() in known)
    }

    /** Uses the result of a loaded document. The database decides, also when many loads end at the same time. */
    suspend fun update(domain: FederationDomain, load: DocumentLoad) = changes.withLock {
        val now = clock.nowInMicros()
        val isStored = database.write {
            lockDomain(domain.toString())
            val peer = PeerStore.get(domain) ?: return@write false
            val update = peer.withLoad(load, now)
            PeerStore.save(update.peer)
            val keys = update.peer.keys
            if (keys != null) {
                if (peer.keys == null) PeerStore.setFirstKey(domain, keys.pin.key)
                if (update.replaced.isNotEmpty()) PeerStore.replaceKeys(domain, update.replaced, keys.current)
                if (keys.offered?.key != peer.keys?.offered?.key || keys.pin.key != peer.keys?.pin?.key) {
                    PeerStore.endInvalidRequests(domain, keys, now)
                }
                acceptUnusedOffer(update.peer, now)
                if (keys.offered != null && peer.keys?.offered?.key != keys.offered.key) {
                    log.warn("The instance {} has the new key {} without a proof. Its friendships pause.", domain, keys.offered.key.id)
                }
            }
            true
        }
        if (isStored) refresh(domain, now) else if (load is DocumentLoad.Loaded) strangers.update(load.document, now)
    }

    /** Changes the values of a row that aren't keys. Returns the row before the change, or `null` without a row. */
    suspend fun change(domain: FederationDomain, change: (Peer) -> Peer): Peer? = changes.withLock {
        database.write {
            lockDomain(domain.toString())
            PeerStore.get(domain)?.also { PeerStore.save(change(it).copy(keys = it.keys)) }
        }
    }

    /** The next call of each instance is due now, because this instance has a new key. */
    suspend fun greetAll() = changes.withLock { database.write { PeerStore.greetAll() } }

    /** Call it after each transaction that changed a record or the row of [domain]. */
    suspend fun recordsChanged(domain: FederationDomain) = changes.withLock {
        val now = clock.nowInMicros()
        if (stored[domain]?.keys?.offered != null) {
            database.write {
                lockDomain(domain.toString())
                PeerStore.get(domain)?.let { acceptUnusedOffer(it, now) }
            }
        }
        refresh(domain, now)
    }

    /** When no live record has the old key any more, the new key becomes the trusted key. */
    private fun acceptUnusedOffer(peer: Peer, now: Instant) {
        val keys = peer.keys ?: return
        val offered = keys.offered ?: return
        if (PeerStore.hasLiveRecord(peer.domain, keys.pin.key, now)) return
        PeerStore.save(peer.copy(keys = PeerKeys(offered, candidate = keys.candidate)))
    }

    private suspend fun refresh(domain: FederationDomain, now: Instant) {
        val copy = database.query {
            PeerStore.get(domain)?.let { Copy(it.keys, PeerStore.hasRecord(domain, AGREED, now)) }
        }
        if (copy == null) {
            stored.remove(domain)
        } else {
            stored[domain] = copy
            strangers.remove(domain)
        }
    }

    /** The domains with an active friendship of some account, also a paused one. */
    suspend fun knownInstances(): List<KnownInstanceView> {
        val now = clock.nowInMicros()
        val oldestDay = (now - ERROR_LIFETIME).toJavaInstant().atOffset(ZoneOffset.UTC).toLocalDate()
        return database.query {
            PeerStore.domainsWith(listOf(FriendshipState.ACTIVE), now).sorted().map { domain ->
                val peer = PeerStore.get(domain)
                val error = peer?.lastError?.let { it to checkNotNull(peer.lastErrorDay) }?.takeIf { it.second >= oldestDay }
                KnownInstanceView(domain, peer?.isReachable, error, hasNewLock = peer?.keys?.offered != null)
            }
        }
    }

    suspend fun cleanUp() = changes.withLock {
        val now = clock.nowInMicros()
        val (peers, known) = database.write {
            PeerStore.removeUnused(now)
            PeerStore.all() to PeerStore.domainsWith(AGREED, now).toSet()
        }
        for (peer in peers) stored[peer.domain] = Copy(peer.keys, peer.domain.toString() in known)
        stored.keys.retainAll(peers.map { it.domain }.toSet())
    }

    private companion object {
        val ERROR_LIFETIME = 30.days
        val log = LoggerFactory.getLogger(KnownPeers::class.java)
    }
}
