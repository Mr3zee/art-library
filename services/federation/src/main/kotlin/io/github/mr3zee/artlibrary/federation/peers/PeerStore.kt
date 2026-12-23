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
import io.github.mr3zee.artlibrary.federation.toKotlin
import io.github.mr3zee.artlibrary.federation.toSql
import kotlin.time.Instant
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greater
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.core.isNull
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
        this[PeerTable.candidateKey] = keys?.candidate?.key?.toByteArray()
        this[PeerTable.candidateChecks] = keys?.candidate?.checks ?: 0
        this[PeerTable.candidateCheckAt] = keys?.candidate?.nextCheck?.toSql()
        this[PeerTable.endpoints] = peer.endpoints.joinToString(" ") { "${it.host}:${it.port}" }
        this[PeerTable.features] = peer.features?.joinToString(" ")
        this[PeerTable.featuresAt] = peer.featuresAt?.toSql()
        this[PeerTable.loadedAt] = peer.loadedAt?.toSql()
        this[PeerTable.loadAt] = peer.loadAt.toSql()
        this[PeerTable.loadFailures] = peer.loadFailures
        this[PeerTable.callFailures] = peer.callFailures
        this[PeerTable.callAt] = peer.callAt?.toSql()
        this[PeerTable.isReachable] = peer.isReachable
        this[PeerTable.lastError] = peer.lastError
        this[PeerTable.lastErrorDay] = peer.lastErrorDay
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

    fun hasLiveRecord(domain: FederationDomain, key: InstancePublicKey, now: Instant): Boolean = FriendshipTable.selectAll().where {
        (FriendshipTable.friendDomain eq domain.toString()) and (FriendshipTable.friendKey eq key.toByteArray()) and isLiveRecord(now)
    }.limit(1).any()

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

    /** Deletes the instances that no live record and no message needs. So a stranger can't fill the table for long. */
    fun removeUnused(now: Instant) {
        PeerTable.deleteWhere {
            notExists(FriendshipTable.selectAll().where { (FriendshipTable.friendDomain eq PeerTable.domain) and isLiveRecord(now) }) and
                notExists(OutboxTable.selectAll().where { OutboxTable.friendDomain eq PeerTable.domain }) and
                notExists(InboxTable.selectAll().where { InboxTable.domain eq PeerTable.domain })
        }
    }

    private fun isLiveRecord(now: Instant) = (FriendshipTable.state neq FriendshipState.ENDED) and
        (FriendshipTable.expiresAt.isNull() or (FriendshipTable.expiresAt greater now.toSql()))

    private fun Set<InstancePublicKey>.toBytes(): ByteArray = fold(ByteArray(0)) { bytes, key -> bytes + key.toByteArray() }

    private fun ByteArray.toKeys(): List<InstancePublicKey> =
        (indices step KEY_BYTES).map { copyOfRange(it, it + KEY_BYTES).toKey() }

    private fun ResultRow.toPeer(): Peer {
        val pin = this[PeerTable.pinnedKey]?.let { PinnedKey(it.toKey(), this[PeerTable.olderKeys].toKeys()) }
        val offered = this[PeerTable.offeredKey]?.let { PinnedKey(it.toKey(), checkNotNull(this[PeerTable.offeredOlderKeys]).toKeys()) }
        val candidate = this[PeerTable.candidateKey]?.let {
            PeerKeys.Candidate(it.toKey(), this[PeerTable.candidateChecks], checkNotNull(this[PeerTable.candidateCheckAt]).toKotlin())
        }
        return Peer(
            domain = checkNotNull(FederationDomain.parse(this[PeerTable.domain])),
            loadAt = this[PeerTable.loadAt].toKotlin(),
            keys = pin?.let { PeerKeys(it, offered, candidate) },
            endpoints = this[PeerTable.endpoints].split(' ').filter { it.isNotEmpty() }.map {
                PublicEndpoint(checkNotNull(FederationDomain.parse(it.substringBefore(':'))), it.substringAfter(':').toInt())
            },
            features = this[PeerTable.features]?.split(' ')?.filter { it.isNotEmpty() }?.toSet(),
            featuresAt = this[PeerTable.featuresAt]?.toKotlin(),
            loadedAt = this[PeerTable.loadedAt]?.toKotlin(),
            loadFailures = this[PeerTable.loadFailures],
            callFailures = this[PeerTable.callFailures],
            callAt = this[PeerTable.callAt]?.toKotlin(),
            isReachable = this[PeerTable.isReachable],
            lastError = this[PeerTable.lastError],
            lastErrorDay = this[PeerTable.lastErrorDay],
        )
    }
}
