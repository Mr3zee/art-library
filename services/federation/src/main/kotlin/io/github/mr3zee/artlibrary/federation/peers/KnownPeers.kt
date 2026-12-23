package io.github.mr3zee.artlibrary.federation.peers

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument
import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.common.federation.Peers
import io.github.mr3zee.artlibrary.federation.ChangeLock
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState
import io.github.mr3zee.artlibrary.federation.instance.Instance
import io.github.mr3zee.artlibrary.federation.lockDomain
import io.github.mr3zee.artlibrary.federation.nowInMicros
import io.github.mr3zee.artlibrary.federation.remote.Outbox
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.concurrent.ConcurrentHashMap
import kotlin.time.Clock
import kotlin.time.Duration.Companion.days
import kotlin.time.Instant
import kotlin.time.toJavaInstant
import org.slf4j.LoggerFactory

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
    /**
     * @property isKnown an own user agreed to a friendship
     * @property usableUntil `null` when the keys are always usable. Otherwise the keys end like the ones of a stranger, because nothing
     *   loads the document on a schedule.
     */
    private class Copy(val keys: PeerKeys?, val isKnown: Boolean, val usableUntil: Instant?)

    private val stored = ConcurrentHashMap<FederationDomain, Copy>()
    val strangers = StrangerKeys()

    private val changes = ChangeLock()

    override fun key(domain: FederationDomain, keyId: String): InstancePublicKey? =
        clock.now().let { now -> (stored[domain]?.keysAt(now) ?: strangers.find(domain, now))?.find(keyId) }

    private fun Copy.keysAt(now: Instant): PeerKeys? = keys?.takeIf { usableUntil == null || now < usableUntil }

    private fun copyOf(peer: Peer, isKnown: Boolean, isNeeded: Boolean) = Copy(
        peer.keys, isKnown,
        usableUntil = when {
            isNeeded -> null
            peer.loadFailures > 0 -> Instant.DISTANT_PAST
            else -> peer.loadAt
        },
    )

    override fun isKnown(domain: FederationDomain): Boolean = stored[domain]?.isKnown == true

    override fun isAllowed(domain: FederationDomain): Boolean = instance.allows(domain.toString())

    /** Fills the copy. Call it before the port opens. */
    suspend fun open() = changes.withLock {
        val now = clock.nowInMicros()
        fill(database.query {
            PeerStore.checkAllKeys()
            stateOf(now)
        })
    }

    private class State(val peers: List<Peer>, val known: Set<String>, val needed: Set<String>)

    private fun stateOf(now: Instant) = State(PeerStore.all(), PeerStore.domainsWith(AGREED, now).toSet(), PeerStore.neededDomains(now))

    private fun fill(state: State) {
        for (peer in state.peers) {
            val name = peer.domain.toString()
            stored[peer.domain] = copyOf(peer, name in state.known, name in state.needed)
        }
    }

    /**
     * Uses the result of a loaded document. The database decides, also when many loads end at the same time.
     *
     * @param showsError `false`: an error of this load isn't stored. The next daily load finds it again.
     */
    suspend fun update(domain: FederationDomain, load: DocumentLoad, showsError: Boolean = true) = changes.withLock {
        val now = clock.nowInMicros()
        val isStored = database.write {
            lockDomain(domain.toString())
            val peer = PeerStore.get(domain) ?: return@write false
            val update = peer.withLoad(load, now)
            val hasNewError = update.peer.lastError != null && update.peer.lastErrorDay != peer.lastErrorDay
            PeerStore.save(
                if (showsError || !hasNewError) update.peer
                else update.peer.copy(lastError = peer.lastError, lastErrorDay = peer.lastErrorDay),
            )
            val keys = update.peer.keys
            if (load is DocumentLoad.Loaded) checkLinks(update.peer, load.document, now)
            if (keys != null) {
                if (peer.keys == null) PeerStore.setFirstKey(domain, keys.pin.key)
                if (update.replaced.isNotEmpty()) PeerStore.replaceKeys(domain, update.replaced, keys.current)
                if (keys.offered?.key != peer.keys?.offered?.key || keys.pin.key != peer.keys?.pin?.key) {
                    PeerStore.endInvalidRequests(domain, keys, now)
                }
                acceptUnusedOffer(update.peer, now)
                if (keys.offered != null && peer.keys?.offered?.key != keys.offered.key) {
                    log.warn("Another instance has a new key without a proof. Its friendships pause, and the settings show its domain.")
                }
            }
            true
        }
        if (isStored) refresh(domain, now) else if (load is DocumentLoad.Loaded) strangers.update(load.document, now)
    }

    /** Old data and a document during a recheck aren't verified. Without the key of a link, they show nothing. */
    private fun checkLinks(peer: Peer, document: InstanceDocument, now: Instant) {
        val keyIds = (document.provenOlderKeys + document.currentKey).map { it.id } + (peer.keys?.offered ?: peer.keys?.pin)?.keyIds.orEmpty()
        Outbox.checkLinks(peer.domain.toString(), keyIds.toSet(), isVerified = peer.loadFailures == 0 && !peer.holdsMessages, now)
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

    /**
     * When no record of an own decision has the old key any more, the new key becomes the trusted key. The other instance can see that the
     * old key ended. So a request that waits or that the user declined doesn't count (P-046): it keeps its key, and its letter still shows
     * the change.
     */
    private fun acceptUnusedOffer(peer: Peer, now: Instant) {
        val keys = peer.keys ?: return
        if (keys.offered == null) return
        if (PeerStore.hasRecord(peer.domain, OWN_DECISION, now, keys.pin.key)) return
        PeerStore.save(peer.acceptOffer())
    }

    private suspend fun refresh(domain: FederationDomain, now: Instant) {
        val copy = database.query {
            PeerStore.get(domain)?.let { copyOf(it, PeerStore.hasRecord(domain, AGREED, now), PeerStore.isNeeded(domain, now)) }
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
        val state = database.write {
            PeerStore.removeUnused(now)
            stateOf(now)
        }
        fill(state)
        stored.keys.retainAll(state.peers.map { it.domain }.toSet())
    }

    private companion object {
        val ERROR_LIFETIME = 30.days
        val log = LoggerFactory.getLogger(KnownPeers::class.java)
    }
}
