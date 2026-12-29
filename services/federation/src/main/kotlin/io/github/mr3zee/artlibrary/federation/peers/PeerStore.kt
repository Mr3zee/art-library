package io.github.mr3zee.artlibrary.federation.peers

import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.common.federation.PinnedKey
import io.github.mr3zee.artlibrary.federation.FriendshipTable
import io.github.mr3zee.artlibrary.federation.InboxTable
import io.github.mr3zee.artlibrary.federation.OutboxTable
import io.github.mr3zee.artlibrary.federation.PeerTable
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState
import io.github.mr3zee.artlibrary.federation.instance.PublicEndpoint
import io.github.mr3zee.artlibrary.federation.instance.toKey
import io.github.mr3zee.artlibrary.federation.remote.Outbox
import io.github.mr3zee.artlibrary.federation.toKotlin
import io.github.mr3zee.artlibrary.federation.toSql
import kotlin.time.Duration.Companion.days
import kotlin.time.Instant
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greater
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.core.isNull
import org.jetbrains.exposed.v1.core.lessEq
import org.jetbrains.exposed.v1.core.neq
import org.jetbrains.exposed.v1.core.notExists
import org.jetbrains.exposed.v1.core.notInList
import org.jetbrains.exposed.v1.core.or
import org.jetbrains.exposed.v1.core.statements.UpdateBuilder
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insertIgnore
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update

private const val KEY_BYTES = 32

/** Longer than a request lives. */
internal val ROW_LIFETIME = 31.days

/** The states with an agreement of the own user. */
internal val AGREED = listOf(FriendshipState.CONFIRMING, FriendshipState.ACTIVE)

/** The states that only a decision of the own user makes. */
internal val OWN_DECISION = AGREED + FriendshipState.SENT

/** The table `peer`. All functions need a transaction. */
internal object PeerStore {
    fun get(domain: FederationDomain): Peer? = get(domain.toString())

    fun get(domain: String): Peer? =
        PeerTable.selectAll().where { PeerTable.domain eq domain }.singleOrNull()?.toPeer()

    /** Returns the keys of the [domains] that have some. */
    fun keysOf(domains: Set<String>): Map<String, PeerKeys> = PeerTable.selectAll().where { PeerTable.domain inList domains }
        .mapNotNull { row -> row.toPeer().keys?.let { row[PeerTable.domain] to it } }.toMap()

    fun all(): List<Peer> = PeerTable.selectAll().map { it.toPeer() }

    /** Changes nothing when the domain has a row. */
    fun addIfAbsent(peer: Peer) {
        PeerTable.insertIgnore {
            it[domain] = peer.domain.toString()
            it.set(peer)
        }
    }

    /** Does nothing when the row is gone. */
    fun save(peer: Peer) {
        PeerTable.update({ PeerTable.domain eq peer.domain.toString() }) { it.set(peer) }
    }

    fun greetAll() {
        PeerTable.update {
            it[featuresAt] = null
            it[callAt] = null
        }
    }

    private fun UpdateBuilder<*>.set(peer: Peer) {
        val keys = peer.keys
        this[PeerTable.pinnedKey] = keys?.pin?.key?.toByteArray()
        this[PeerTable.olderKeys] = keys?.pin?.olderKeys.orEmpty().toBytes()
        this[PeerTable.offeredKey] = keys?.offered?.key?.toByteArray()
        this[PeerTable.offeredOlderKeys] = keys?.offered?.olderKeys?.toBytes()
        this[PeerTable.currentKeyAt] = keys?.currentSince?.toSql()
        this[PeerTable.candidateKey] = keys?.candidate?.key?.toByteArray()
        this[PeerTable.candidateChecks] = keys?.candidate?.checks ?: 0
        this[PeerTable.candidateCheckAt] = keys?.candidate?.nextCheck?.toSql()
        this[PeerTable.endpoints] = peer.pinEndpoints.toText()
        this[PeerTable.endpointsVersion] = peer.pinEndpoints.version
        this[PeerTable.offeredEndpoints] = peer.offeredEndpoints.toText()
        this[PeerTable.offeredEndpointsVersion] = peer.offeredEndpoints.version
        this[PeerTable.endpointChecks] = peer.endpointChecks
        this[PeerTable.features] = peer.features?.joinToString(" ")
        this[PeerTable.featuresAt] = peer.featuresAt?.toSql()
        this[PeerTable.loadedAt] = peer.loadedAt?.toSql()
        this[PeerTable.loadAt] = peer.loadAt.toSql()
        this[PeerTable.loadFailures] = peer.loadFailures
        this[PeerTable.callFailures] = peer.callFailures
        this[PeerTable.callAt] = peer.callAt?.toSql()
        this[PeerTable.isReachable] = peer.isReachable
        this[PeerTable.lastError] = peer.lastError?.kind
        this[PeerTable.lastErrorSince] = peer.lastError?.since
        this[PeerTable.lastErrorDay] = peer.lastError?.day
    }

    /** Gives the first key to the records that have none, because the document arrived after them. */
    fun setFirstKey(domain: FederationDomain, key: InstancePublicKey) {
        FriendshipTable.update({ (FriendshipTable.friendDomain eq domain.toString()) and FriendshipTable.friendKey.isNull() }) {
            it[friendKey] = key.toByteArray()
        }
    }

    /** A proven rotation. It also changes the ended records, because a message about the end can wait. */
    fun replaceKeys(domain: FederationDomain, old: Set<InstancePublicKey>, new: InstancePublicKey) {
        FriendshipTable.update({
            (FriendshipTable.friendDomain eq domain.toString()) and (FriendshipTable.friendKey inList old.map { it.toByteArray() })
        }) { it[friendKey] = new.toByteArray() }
    }

    /**
     * Ends the requests next to a live record that have a key which isn't valid any more. The user can't accept them: the acceptance would
     * end the record next to them.
     */
    fun endInvalidRequests(domain: FederationDomain, keys: PeerKeys, now: Instant) {
        val valid = listOfNotNull(keys.pin.key, keys.offered?.key).map { it.toByteArray() }
        FriendshipTable.update({
            (FriendshipTable.friendDomain eq domain.toString()) and (FriendshipTable.isWaiting eq true) and
                (FriendshipTable.friendKey notInList valid)
        }) {
            it[state] = FriendshipState.ENDED
            it[isWaiting] = false
            it[isCanceled] = false
            it[displayName] = null
            it[expiresAt] = null
            it[endedAt] = now.toSql()
        }
    }

    /** A message arrived. The statement is the same for each recipient (P-046). */
    fun setReceived(domain: String, now: Instant) {
        PeerTable.update({ PeerTable.domain eq domain }) { it[receivedAt] = now.toSql() }
    }

    /** Reads each key one time, so that its slow check is over before the first message (P-046). */
    fun checkAllKeys() {
        FriendshipTable.select(FriendshipTable.friendKey).withDistinct().forEach { it[FriendshipTable.friendKey]?.toKey() }
    }

    /** The domains with a friendship of some user. [states] selects the records. */
    fun domainsWith(states: List<FriendshipState>, now: Instant): List<String> =
        FriendshipTable.select(FriendshipTable.friendDomain).withDistinct()
            .where { (FriendshipTable.state inList states) and isLiveRecord(now) }
            .mapNotNull { it[FriendshipTable.friendDomain] }

    fun hasRecord(domain: FederationDomain, states: List<FriendshipState>, now: Instant, key: InstancePublicKey? = null): Boolean =
        FriendshipTable.selectAll().where {
            val ofDomain = (FriendshipTable.friendDomain eq domain.toString()) and (FriendshipTable.state inList states) and isLiveRecord(now)
            if (key == null) ofDomain else ofDomain and (FriendshipTable.friendKey eq key.toByteArray())
        }.limit(1).any()

    /** The domains that an own user has contact with: only for them, this instance starts something. */
    fun neededDomains(now: Instant): Set<String> = domainsWith(OWN_DECISION, now).toSet() + Outbox.domains()

    fun isNeeded(domain: FederationDomain, now: Instant): Boolean = hasRecord(domain, OWN_DECISION, now) ||
        OutboxTable.selectAll().where { OutboxTable.friendDomain eq domain.toString() }.limit(1).any()

    /**
     * Deletes the instances that no own user needs, [ROW_LIFETIME] after their last message. A received request doesn't count: the other
     * instance can see if the row is gone, and that must not tell if the recipient exists (P-046). The request itself expires earlier.
     */
    fun removeUnused(now: Instant) {
        PeerTable.deleteWhere {
            (receivedAt.isNull() or (receivedAt lessEq (now - ROW_LIFETIME).toSql())) and
                notExists(FriendshipTable.selectAll().where {
                    (FriendshipTable.friendDomain eq PeerTable.domain) and (FriendshipTable.state inList OWN_DECISION) and isLiveRecord(now)
                }) and
                notExists(OutboxTable.selectAll().where { OutboxTable.friendDomain eq PeerTable.domain }) and
                notExists(InboxTable.selectAll().where { InboxTable.domain eq PeerTable.domain })
        }
    }

    private fun isLiveRecord(now: Instant) = (FriendshipTable.state neq FriendshipState.ENDED) and
        (FriendshipTable.expiresAt.isNull() or (FriendshipTable.expiresAt greater now.toSql()))

    private fun Set<InstancePublicKey>.toBytes(): ByteArray = fold(ByteArray(0)) { bytes, key -> bytes + key.toByteArray() }

    private fun ByteArray.toKeys(): List<InstancePublicKey> =
        (indices step KEY_BYTES).map { copyOfRange(it, it + KEY_BYTES).toKey() }

    private fun SignedEndpoints.toText() = list.joinToString(" ") { "${it.host}:${it.port}" }

    private fun String.toEndpoints(version: Long?) = SignedEndpoints(
        split(' ').filter { it.isNotEmpty() }.map {
            PublicEndpoint(checkNotNull(FederationDomain.parse(it.substringBefore(':'))), it.substringAfter(':').toInt())
        },
        version,
    )

    private fun ResultRow.toPeer(): Peer {
        val pin = this[PeerTable.pinnedKey]?.let { PinnedKey(it.toKey(), this[PeerTable.olderKeys].toKeys()) }
        val offered = this[PeerTable.offeredKey]?.let { PinnedKey(it.toKey(), checkNotNull(this[PeerTable.offeredOlderKeys]).toKeys()) }
        val candidate = this[PeerTable.candidateKey]?.let {
            PeerKeys.Candidate(it.toKey(), this[PeerTable.candidateChecks], checkNotNull(this[PeerTable.candidateCheckAt]).toKotlin())
        }
        return Peer(
            domain = checkNotNull(FederationDomain.parse(this[PeerTable.domain])),
            loadAt = this[PeerTable.loadAt].toKotlin(),
            keys = pin?.let { PeerKeys(it, checkNotNull(this[PeerTable.currentKeyAt]).toKotlin(), offered, candidate) },
            pinEndpoints = this[PeerTable.endpoints].toEndpoints(this[PeerTable.endpointsVersion]),
            offeredEndpoints = this[PeerTable.offeredEndpoints].toEndpoints(this[PeerTable.offeredEndpointsVersion]),
            endpointChecks = this[PeerTable.endpointChecks],
            features = this[PeerTable.features]?.split(' ')?.filter { it.isNotEmpty() }?.toSet(),
            featuresAt = this[PeerTable.featuresAt]?.toKotlin(),
            loadedAt = this[PeerTable.loadedAt]?.toKotlin(),
            loadFailures = this[PeerTable.loadFailures],
            callFailures = this[PeerTable.callFailures],
            callAt = this[PeerTable.callAt]?.toKotlin(),
            isReachable = this[PeerTable.isReachable],
            lastError = this[PeerTable.lastError]?.let {
                LastError(it, checkNotNull(this[PeerTable.lastErrorSince]), checkNotNull(this[PeerTable.lastErrorDay]))
            },
        )
    }
}
