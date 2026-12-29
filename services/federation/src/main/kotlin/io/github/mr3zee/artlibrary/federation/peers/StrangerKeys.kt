package io.github.mr3zee.artlibrary.federation.peers

import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument
import kotlin.time.Duration.Companion.hours
import kotlin.time.Instant

/**
 * The keys of domains without a row in the table `peer`, only in memory. A domain needs its key here until its first message
 * arrives. An entry ends [DOCUMENT_LIFETIME] after the last document with its key.
 *
 * A stranger can make any number of domains. So the number of entries has a limit, and one registrable domain has only few of them.
 */
internal class StrangerKeys(private val maxEntries: Int = 10_000, private val maxOfOwner: Int = 20) {
    /** @property peer the row for the domain. Its endpoints have a proof, or nobody calls the instance. */
    private class Entry(val peer: Peer, val expiresAt: Instant)

    /** The oldest entry is first. */
    private val entries = LinkedHashMap<FederationDomain, Entry>()

    @Synchronized
    fun find(domain: FederationDomain, now: Instant): PeerKeys? = entries[domain]?.takeIf { now < it.expiresAt }?.peer?.keys

    /** A key without a proof changes nothing. The old entry expires, and then the next document is the first one again. */
    @Synchronized
    fun update(document: InstanceDocument, now: Instant) {
        val domain = document.domain
        val old = entries[domain]?.takeIf { now < it.expiresAt }?.peer ?: Peer(domain, loadAt = now)
        val peer = old.withLoad(DocumentLoad.Loaded(document), now).peer
        val keys = peer.keys ?: return
        if (document.currentKey != keys.current || peer.loadFailures > 0) return
        entries.remove(domain)
        val ofOwner = entries.keys.filter { it.registrable == domain.registrable }
        if (ofOwner.size >= maxOfOwner) entries.remove(ofOwner.first())
        if (entries.size >= maxEntries) entries.remove(entries.keys.first())
        entries[domain] = Entry(peer.copy(keys = PeerKeys(keys.pin, keys.currentSince)), now + DOCUMENT_LIFETIME)
    }

    /** Returns the row for a domain that gets its first record. */
    @Synchronized
    fun toPeer(domain: FederationDomain, now: Instant): Peer {
        val entry = entries[domain]?.takeIf { now < it.expiresAt } ?: return Peer(domain, loadAt = now)
        val hasProof = entry.peer.endpointChecks == null
        return entry.peer.copy(loadAt = if (hasProof) entry.expiresAt else minOf(entry.expiresAt, now + 1.hours))
    }

    @Synchronized
    fun remove(domain: FederationDomain) {
        entries.remove(domain)
    }

    @get:Synchronized
    val size: Int get() = entries.size
}
