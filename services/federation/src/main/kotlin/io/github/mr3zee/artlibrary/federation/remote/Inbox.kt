package io.github.mr3zee.artlibrary.federation.remote

import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.federation.InboxTable
import io.github.mr3zee.artlibrary.federation.instance.toKey
import io.github.mr3zee.artlibrary.federation.toKotlin
import io.github.mr3zee.artlibrary.federation.toSql
import kotlin.time.Instant
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.max
import org.jetbrains.exposed.v1.core.min
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update

internal enum class InboxKind { REQUEST, END }

/** The messages from [sender] at [domain] to [recipient] keep their order. */
internal data class InboxPair(val domain: String, val sender: String, val recipient: String)

/**
 * @property displayName only for a request
 * @property key the key of the signature
 */
internal class InboxMessage(
    val pair: InboxPair,
    val kind: InboxKind,
    val friendshipId: Uuid,
    val displayName: String?,
    val inviteProof: ByteArray?,
    val key: InstancePublicKey,
    val receivedAt: Instant,
    val id: Long = 0,
    val failures: Int = 0,
)

/** The messages that the service answered and didn't handle yet. All functions need a transaction. */
internal object Inbox {
    /**
     * Tells if [limit] messages wait. The oldest and the newest ID give the answer without a count of all messages, except when the inbox can
     * be full.
     */
    fun isFull(limit: Long): Boolean {
        val (oldest, newest) = listOf(InboxTable.id.min(), InboxTable.id.max())
        val ids = InboxTable.select(oldest, newest).single()
        val span = (ids[newest] ?: return false) - checkNotNull(ids[oldest]) + 1
        return span >= limit && InboxTable.selectAll().count() >= limit
    }

    /** @param owner a registrable domain */
    fun countOf(owner: String): Long = InboxTable.selectAll().where { InboxTable.owner eq owner }.count()

    fun add(message: InboxMessage, owner: String) {
        InboxTable.insert {
            it[domain] = message.pair.domain
            it[InboxTable.owner] = owner
            it[senderUserName] = message.pair.sender
            it[recipientUserName] = message.pair.recipient
            it[kind] = message.kind
            it[friendshipId] = message.friendshipId
            it[displayName] = message.displayName
            it[inviteProof] = message.inviteProof
            it[key] = message.key.toByteArray()
            it[receivedAt] = message.receivedAt.toSql()
        }
    }

    /** The pairs of each registrable domain. The domain and the pair with the oldest message are first. */
    fun pairsByOwner(): Collection<List<InboxPair>> {
        val columns = listOf(InboxTable.owner, InboxTable.domain, InboxTable.senderUserName, InboxTable.recipientUserName)
        return InboxTable.select(columns).groupBy(*columns.toTypedArray()).orderBy(InboxTable.id.min())
            .groupBy({ it[InboxTable.owner] }, { it.toPair() }).values
    }

    /** The pairs with this sender. The one with the oldest message is first. */
    fun pairsFrom(domain: String, sender: String): List<InboxPair> {
        val columns = listOf(InboxTable.domain, InboxTable.senderUserName, InboxTable.recipientUserName)
        return InboxTable.select(columns).where { (InboxTable.domain eq domain) and (InboxTable.senderUserName eq sender) }
            .groupBy(*columns.toTypedArray()).orderBy(InboxTable.id.min()).map { it.toPair() }
    }

    private fun ResultRow.toPair() = InboxPair(this[InboxTable.domain], this[InboxTable.senderUserName], this[InboxTable.recipientUserName])

    fun first(pair: InboxPair): InboxMessage? = InboxTable.selectAll().where {
        (InboxTable.domain eq pair.domain) and (InboxTable.senderUserName eq pair.sender) and
            (InboxTable.recipientUserName eq pair.recipient)
    }.orderBy(InboxTable.id).limit(1).singleOrNull()?.let {
        InboxMessage(
            pair = pair,
            kind = it[InboxTable.kind],
            friendshipId = it[InboxTable.friendshipId],
            displayName = it[InboxTable.displayName],
            inviteProof = it[InboxTable.inviteProof],
            key = it[InboxTable.key].toKey(),
            receivedAt = it[InboxTable.receivedAt].toKotlin(),
            id = it[InboxTable.id],
            failures = it[InboxTable.failures],
        )
    }

    fun remove(id: Long) {
        InboxTable.deleteWhere { InboxTable.id eq id }
    }

    fun setFailures(id: Long, failures: Int) {
        InboxTable.update({ InboxTable.id eq id }) { it[InboxTable.failures] = failures }
    }
}
