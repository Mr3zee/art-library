package io.github.mr3zee.artlibrary.federation.remote

import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.federation.FriendshipTable
import io.github.mr3zee.artlibrary.federation.OutboxTable
import io.github.mr3zee.artlibrary.federation.friends.Friendship
import io.github.mr3zee.artlibrary.federation.instance.toKey
import io.github.mr3zee.artlibrary.federation.toKotlin
import io.github.mr3zee.artlibrary.federation.toSql
import kotlin.time.Duration.Companion.days
import kotlin.time.Instant
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.JoinType
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greater
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.core.isNull
import org.jetbrains.exposed.v1.core.lessEq
import org.jetbrains.exposed.v1.core.neq
import org.jetbrains.exposed.v1.core.notInList
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update

internal enum class OutboxKind { REQUEST, CONFIRM, END }

/** @property keyId the key ID in the invite link. The other instance must have this key in its document. */
internal class InviteProof(val proof: ByteArray, val keyId: String)

/**
 * @property recordKey the key of the friendship, or `null` before the first document of the other instance
 * @property linkMissedAt the first verified document without the key of the invite link, or `null`
 * @property isTried a request with an invite link went out, so the other instance can have it
 * @property failures the number of tries without a final answer
 * @property deletedSender the user name of the account, when it is deleted
 */
internal class OutboxMessage(
    val id: Long,
    val recordId: Uuid,
    val accountId: Uuid,
    val to: FriendAddress,
    val kind: OutboxKind,
    val friendshipId: Uuid,
    val supersededId: Uuid?,
    val invite: InviteProof?,
    val recordKey: InstancePublicKey?,
    val linkMissedAt: Instant?,
    val isTried: Boolean,
    val nextTryAt: Instant,
    val failures: Int,
    val deletedSender: String?,
)

/** The messages to other instances. A message is in the transaction of the change that it tells. All functions need one. */
internal object Outbox {
    private val LIFETIME = 30.days

    fun add(kind: OutboxKind, record: Friendship, now: Instant, invite: InviteProof? = null) {
        OutboxTable.insert {
            it[recordId] = record.id
            it[accountId] = record.accountId
            it[friendUserName] = record.friend.userName
            it[friendDomain] = checkNotNull(record.friend.domain)
            it[OutboxTable.kind] = kind
            it[friendshipId] = record.friendshipId
            it[supersededId] = record.supersededId.takeIf { kind == OutboxKind.CONFIRM }
            it[inviteProof] = invite?.proof
            it[inviteKeyId] = invite?.keyId
            it[nextTryAt] = now.toSql()
            it[expiresAt] = (now + LIFETIME).toSql()
        }
    }

    /** The statement is the same for each number of IDs, also for none. So each received request does the same work (P-046). */
    fun removeRequestsAndConfirms(recordIds: Collection<Uuid>, friendshipIds: Set<Uuid>) {
        OutboxTable.deleteWhere {
            (recordId inList recordIds.padded()) and (friendshipId inList friendshipIds.padded()) and (kind neq OutboxKind.END)
        }
    }

    /** One address has at most two records with two IDs each. */
    private fun Collection<Uuid>.padded(): List<Uuid> = this + List(4 - size) { Uuid.NIL }

    fun domains(): List<String> =
        OutboxTable.select(OutboxTable.friendDomain).withDistinct().map { it[OutboxTable.friendDomain] }

    /** Returns the domain and the time of each message that still waits. */
    fun startTimes(now: Instant): List<Pair<String, Instant>> = OutboxTable.select(OutboxTable.friendDomain, OutboxTable.expiresAt)
        .where { OutboxTable.expiresAt greater now.toSql() }
        .map { it[OutboxTable.friendDomain] to it[OutboxTable.expiresAt].toKotlin() - LIFETIME }

    /** Returns the messages to [domain] in their order. */
    fun messages(domain: String, now: Instant): List<OutboxMessage> =
        OutboxTable.join(FriendshipTable, JoinType.INNER, OutboxTable.recordId, FriendshipTable.id).selectAll()
            .where { (OutboxTable.friendDomain eq domain) and (OutboxTable.expiresAt greater now.toSql()) }
            .orderBy(OutboxTable.id)
            .map { row ->
                OutboxMessage(
                    id = row[OutboxTable.id],
                    recordId = row[OutboxTable.recordId],
                    accountId = row[OutboxTable.accountId],
                    to = FriendAddress(row[OutboxTable.friendUserName], domain),
                    kind = row[OutboxTable.kind],
                    friendshipId = row[OutboxTable.friendshipId],
                    supersededId = row[OutboxTable.supersededId],
                    invite = row[OutboxTable.inviteProof]?.let { InviteProof(it, checkNotNull(row[OutboxTable.inviteKeyId])) },
                    recordKey = row[FriendshipTable.friendKey]?.toKey(),
                    linkMissedAt = row[OutboxTable.linkMissedAt]?.toKotlin(),
                    isTried = row[OutboxTable.isTried],
                    nextTryAt = row[OutboxTable.nextTryAt].toKotlin(),
                    failures = row[OutboxTable.failures],
                    deletedSender = row[OutboxTable.senderUserName],
                )
            }

    /**
     * Returns the key ID in the invite link of a request that didn't arrive yet. The statement is the same for each recipient, also with
     * `null` (P-046).
     */
    fun linkKeyId(recordId: Uuid?): String? = OutboxTable.select(OutboxTable.inviteKeyId)
        .where { (OutboxTable.recordId eq (recordId ?: Uuid.NIL)) and (OutboxTable.kind eq OutboxKind.REQUEST) }
        .firstNotNullOfOrNull { it[OutboxTable.inviteKeyId] }

    /**
     * Compares the invite links of the waiting requests with a loaded document. Call it with the lock of the domain.
     *
     * @param keyIds the keys in the document, and the older ones of the trusted key
     * @param isVerified a document that isn't verified can only show that a link can be right
     */
    fun checkLinks(domain: String, keyIds: Set<String>, isVerified: Boolean, now: Instant) {
        OutboxTable.update({ (OutboxTable.friendDomain eq domain) and (OutboxTable.inviteKeyId inList keyIds) }) { it[linkMissedAt] = null }
        if (!isVerified) return
        OutboxTable.update({
            (OutboxTable.friendDomain eq domain) and (OutboxTable.inviteKeyId notInList keyIds) and OutboxTable.linkMissedAt.isNull()
        }) { it[linkMissedAt] = now.toSql() }
    }

    fun linkMissedAt(id: Long): Instant? =
        OutboxTable.select(OutboxTable.linkMissedAt).where { OutboxTable.id eq id }.singleOrNull()?.get(OutboxTable.linkMissedAt)?.toKotlin()

    /** Returns false when the message is gone. */
    fun setTried(id: Long): Boolean = OutboxTable.update({ OutboxTable.id eq id }) { it[isTried] = true } > 0

    /** Returns false when a change of the user removed the message already. Then its answer has no effect. */
    fun remove(id: Long): Boolean = OutboxTable.deleteWhere { OutboxTable.id eq id } > 0

    fun postpone(id: Long, failures: Int, nextTryAt: Instant) {
        OutboxTable.update({ OutboxTable.id eq id }) {
            it[OutboxTable.failures] = failures
            it[OutboxTable.nextTryAt] = nextTryAt.toSql()
        }
    }

    /** The messages of this record are due now, for example after the user confirmed a new key. */
    fun retryNow(recordId: Uuid, now: Instant) {
        OutboxTable.update({ OutboxTable.recordId eq recordId }) {
            it[failures] = 0
            it[nextTryAt] = now.toSql()
        }
    }

    fun retryAllNow(domain: String, now: Instant) {
        OutboxTable.update({ (OutboxTable.friendDomain eq domain) and (OutboxTable.nextTryAt greater now.toSql()) }) {
            it[nextTryAt] = now.toSql()
        }
    }

    /** The account is deleted. Only the messages about ended friendships still go out, with the name of the account. They are due now. */
    fun keepOnlyEnds(accountId: Uuid, userName: String, now: Instant) {
        OutboxTable.deleteWhere { (OutboxTable.accountId eq accountId) and (kind neq OutboxKind.END) }
        OutboxTable.update({ (OutboxTable.accountId eq accountId) and OutboxTable.senderUserName.isNull() }) {
            it[senderUserName] = userName
            it[nextTryAt] = now.toSql()
        }
    }

    fun removeExpired(now: Instant) {
        OutboxTable.deleteWhere { expiresAt lessEq now.toSql() }
    }
}
