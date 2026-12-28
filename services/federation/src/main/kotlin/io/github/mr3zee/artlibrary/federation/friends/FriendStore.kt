package io.github.mr3zee.artlibrary.federation.friends

import io.github.mr3zee.artlibrary.domain.DomainPattern
import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.domain.FriendLimits
import io.github.mr3zee.artlibrary.federation.AccountRuleTable
import io.github.mr3zee.artlibrary.federation.DeletedAccountTable
import io.github.mr3zee.artlibrary.federation.FriendInviteTable
import io.github.mr3zee.artlibrary.federation.FriendshipTable
import io.github.mr3zee.artlibrary.federation.InboxTable
import io.github.mr3zee.artlibrary.federation.LetterTable
import io.github.mr3zee.artlibrary.federation.OutboxTable
import io.github.mr3zee.artlibrary.federation.SeenRequestTable
import io.github.mr3zee.artlibrary.federation.UserBlockTable
import io.github.mr3zee.artlibrary.federation.instance.domainAndParents
import io.github.mr3zee.artlibrary.federation.instance.toKey
import io.github.mr3zee.artlibrary.federation.peers.AGREED
import io.github.mr3zee.artlibrary.federation.remote.Outbox
import io.github.mr3zee.artlibrary.federation.remote.StrangerMessages
import io.github.mr3zee.artlibrary.federation.toKotlin
import io.github.mr3zee.artlibrary.federation.toSql
import kotlin.time.Duration.Companion.days
import kotlin.time.Instant
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greater
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.core.inSubQuery
import org.jetbrains.exposed.v1.core.isNotNull
import org.jetbrains.exposed.v1.core.isNull
import org.jetbrains.exposed.v1.core.lessEq
import org.jetbrains.exposed.v1.core.neq
import org.jetbrains.exposed.v1.core.notExists
import org.jetbrains.exposed.v1.core.or
import org.jetbrains.exposed.v1.core.statements.UpdateStatement
import org.jetbrains.exposed.v1.core.vendors.ForUpdateOption
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.insertIgnore
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import org.jetbrains.exposed.v1.jdbc.upsert

/**
 * The tables of the friendships. All functions need a transaction.
 *
 * A record counts as ended when its expiry is over, also before a transaction stores the end.
 */
internal object FriendStore {
    /** Returns the live records of an account for one address. */
    fun records(accountId: Uuid, address: FriendAddress, now: Instant): Records = FriendshipTable.selectAll()
        .where { (FriendshipTable.accountId eq accountId) and isFrom(address) and isLive(now) }
        .map { it.toFriendship() }.toRecords()

    fun liveById(accountId: Uuid, id: Uuid, now: Instant): Friendship? = FriendshipTable.selectAll()
        .where { (FriendshipTable.id eq id) and (FriendshipTable.accountId eq accountId) and isLive(now) }
        .singleOrNull()?.toFriendship()

    fun byFriendshipId(accountId: Uuid, address: FriendAddress, friendshipId: Uuid): Friendship? = FriendshipTable.selectAll()
        .where { (FriendshipTable.accountId eq accountId) and isFrom(address) and (FriendshipTable.friendshipId eq friendshipId) }
        .singleOrNull()?.toFriendship()

    /**
     * Returns the accounts that agreed to a friendship with [address] and the ID. A request that waits, or that the user declined, must
     * not change the answer to a read: it shows that the user exists (P-046).
     */
    fun ownersOf(address: FriendAddress, friendshipId: Uuid, now: Instant): List<Uuid> = FriendshipTable.selectAll().where {
        isFrom(address) and isLive(now) and (FriendshipTable.state inList AGREED) and (FriendshipTable.isWaiting eq false) and
            ((FriendshipTable.friendshipId eq friendshipId) or (FriendshipTable.supersededId eq friendshipId))
    }.map { it[FriendshipTable.accountId] }.distinct()

    /** Returns the live records of an account. The records with the oldest entry are first. */
    fun allLive(accountId: Uuid, now: Instant): List<Records> = allLiveWithSequences(accountId, now).first

    /**
     * Returns the same as [allLive], and the number of each record in the common order of records and letters.
     *
     * The records and their numbers must come from one statement. Another call can end a record between two statements, and then the
     * second one doesn't find the number of a record that the first one returned.
     */
    fun allLiveWithSequences(accountId: Uuid, now: Instant): Pair<List<Records>, Map<Uuid, Long>> {
        val rows = FriendshipTable.selectAll()
            .where { (FriendshipTable.accountId eq accountId) and isLive(now) }
            .orderBy(FriendshipTable.sequence)
            .toList()
        val records = rows.map { it.toFriendship() }.groupBy { it.friend }.values.map { it.toRecords() }
        return records to rows.associate { it[FriendshipTable.id] to it[FriendshipTable.sequence] }
    }

    /** Returns the live records of all accounts with a user of another instance. */
    fun liveWithOtherInstances(now: Instant): List<Friendship> = FriendshipTable.selectAll()
        .where { FriendshipTable.friendDomain.isNotNull() and isLive(now) }
        .map { it.toFriendship() }

    /** Returns the letters about used invites with their number in the common order. */
    fun usedInvites(accountId: Uuid): List<Pair<Long, Letter>> =
        LetterTable.selectAll().where { LetterTable.accountId eq accountId }.map {
            it[LetterTable.sequence] to Letter(
                id = it[LetterTable.id],
                kind = LetterKind.valueOf(it[LetterTable.kind]),
                from = FriendAddress(it[LetterTable.friendUserName], it[LetterTable.friendDomain]),
                displayName = it[LetterTable.displayName],
                receivedAt = it[LetterTable.receivedAt].toKotlin(),
            )
        }

    /**
     * Stores the [rows] of a transition. The waiting messages of a friendship that isn't live any more leave the outbox, except the
     * message about its end. When the change ends a friendship, its letters about used invites go too.
     */
    fun save(before: Records, rows: List<Friendship>) {
        rows.forEach(::save)
        val row = rows.firstOrNull()
        if (row != null) {
            val isEnd = before.main?.isFriend == true && before.after(rows).main?.isFriend != true
            // Always one statement. Otherwise the work shows that the user accepted a request, before the other instance knows it (P-046).
            removeInviteUsedLetters(if (isEnd) row.accountId else nobody(row.friend.userName), row.friend)
        }
        Outbox.removeRequestsAndConfirms(before.all.map { it.id }, before.idsThatEndWith(rows))
    }

    /** Stores a new or a changed record. */
    fun save(record: Friendship) {
        FriendshipTable.upsert(FriendshipTable.id, onUpdateExclude = listOf(FriendshipTable.sequence)) {
            it[id] = record.id
            it[friendshipId] = record.friendshipId
            it[accountId] = record.accountId
            it[friendUserName] = record.friend.userName
            it[friendDomain] = record.friend.domain
            it[friendAccountId] = record.friendAccountId
            it[displayName] = record.displayName
            it[supersededId] = record.supersededId
            it[friendKey] = record.key?.toByteArray()
            it[isWaiting] = record.isWaiting
            it[mark] = record.mark
            it[state] = record.state
            it[isOwnRequest] = record.isOwnRequest
            it[isCanceled] = record.isCanceled
            it[startedAt] = record.startedAt.toSql()
            it[expiresAt] = record.expiresAt?.toSql()
            it[endedAt] = record.endedAt?.toSql()
            it[hasInvalidInvite] = record.hasInvalidInvite
        }
    }

    /** Stores the end of the expired records of an account. They would block a new record for the same address. */
    fun endExpired(accountId: Uuid, now: Instant) {
        FriendshipTable.update({ (FriendshipTable.accountId eq accountId) and (FriendshipTable.expiresAt lessEq now.toSql()) }) {
            it.setExpired()
        }
    }

    /** Sets the name only on a friend, because an ended record has none. */
    fun updateDisplayName(id: Uuid, name: String) {
        FriendshipTable.update({ (FriendshipTable.id eq id) and (FriendshipTable.state eq FriendshipState.ACTIVE) }) {
            it[displayName] = name
        }
    }

    /** Sets the answer to the last visit. */
    fun setMark(id: Uuid, mark: VisitMark?) {
        FriendshipTable.update({ (FriendshipTable.id eq id) and (FriendshipTable.state eq FriendshipState.ACTIVE) }) {
            it[FriendshipTable.mark] = mark
        }
    }

    /** Returns the number of friends and sent requests. */
    fun countFriends(accountId: Uuid, now: Instant): Int = FriendshipTable.selectAll()
        .where { (FriendshipTable.accountId eq accountId) and (FriendshipTable.state inList FRIENDS) and isLive(now) }
        .count().toInt()

    /** Returns the domains of the received requests that wait. A request next to a live record doesn't count. */
    fun waitingDomains(accountId: Uuid, now: Instant): List<String?> = FriendshipTable.select(FriendshipTable.friendDomain)
        .where {
            (FriendshipTable.accountId eq accountId) and (FriendshipTable.state eq FriendshipState.RECEIVED) and
                (FriendshipTable.isWaiting eq false) and isLive(now)
        }
        .map { it[FriendshipTable.friendDomain] }

    private val FRIENDS = listOf(FriendshipState.ACTIVE, FriendshipState.CONFIRMING, FriendshipState.SENT)

    // The IDs of the requests from other instances.

    /**
     * Tells if a record of this address had the ID, or if a request with the ID arrived already. Each lookup uses all columns of an index.
     * So its time doesn't grow with the number of requests that an attacker sent before (P-046).
     */
    fun isSeen(accountId: Uuid, address: FriendAddress, friendshipId: Uuid): Boolean {
        val isInRecord = FriendshipTable.selectAll().where {
            (FriendshipTable.accountId eq accountId) and isFrom(address) and (FriendshipTable.friendshipId eq friendshipId)
        }.count() > 0
        val isSuperseded = FriendshipTable.selectAll().where {
            (FriendshipTable.accountId eq accountId) and isFrom(address) and (FriendshipTable.supersededId eq friendshipId)
        }.count() > 0
        val isSeen = SeenRequestTable.selectAll().where {
            (SeenRequestTable.accountId eq accountId) and (SeenRequestTable.friendDomain eq address.domain.orEmpty()) and
                (SeenRequestTable.friendUserName eq address.userName) and (SeenRequestTable.friendshipId eq friendshipId)
        }.count() > 0
        return isInRecord || isSuperseded || isSeen
    }

    fun addSeen(accountId: Uuid, address: FriendAddress, friendshipId: Uuid, now: Instant) {
        SeenRequestTable.insertIgnore {
            it[SeenRequestTable.accountId] = accountId
            it[friendDomain] = checkNotNull(address.domain)
            it[friendUserName] = address.userName
            it[SeenRequestTable.friendshipId] = friendshipId
            it[seenAt] = now.toSql()
        }
    }

    /** Counts also the requests that ended. */
    fun countRequestsAfter(accountId: Uuid, time: Instant): Int = FriendshipTable.selectAll()
        .where {
            (FriendshipTable.accountId eq accountId) and (FriendshipTable.isOwnRequest eq true) and
                (FriendshipTable.startedAt greater time.toSql())
        }
        .count().toInt()

    // Blocks.

    fun blocks(accountId: Uuid): List<Block> = UserBlockTable.selectAll().where { UserBlockTable.accountId eq accountId }
        .orderBy(UserBlockTable.sequence)
        .map { Block(it[UserBlockTable.id], BlockTarget(it[UserBlockTable.userName], it[UserBlockTable.domain])) }

    fun isBlocked(accountId: Uuid, address: FriendAddress): Boolean {
        val sameDomain = address.domain.let { if (it == null) UserBlockTable.domain.isNull() else UserBlockTable.domain eq it }
        val sameUser = (UserBlockTable.userName eq address.userName) and sameDomain
        // A block of a domain has no user name, so it never matches a user of this instance.
        val names = address.domain?.let(::domainAndParents).orEmpty()
        val completeDomain = UserBlockTable.userName.isNull() and (UserBlockTable.domain inList names)
        return UserBlockTable.selectAll()
            .where { (UserBlockTable.accountId eq accountId) and (sameUser or completeDomain) }
            .count() > 0
    }

    fun addBlock(accountId: Uuid, target: BlockTarget) {
        UserBlockTable.insert {
            it[id] = Uuid.random()
            it[UserBlockTable.accountId] = accountId
            it[userName] = target.userName
            it[domain] = target.domain
        }
    }

    fun removeBlock(accountId: Uuid, id: Uuid): Boolean =
        UserBlockTable.deleteWhere { (UserBlockTable.id eq id) and (UserBlockTable.accountId eq accountId) } > 0

    // Letters.

    fun hasLetter(accountId: Uuid, id: Uuid): Boolean = LetterTable.selectAll()
        .where { (LetterTable.id eq id) and (LetterTable.accountId eq accountId) }.count() > 0

    fun addInviteUsedLetter(accountId: Uuid, user: FriendAddress, name: String, now: Instant) {
        LetterTable.insert {
            it[id] = Uuid.random()
            it[LetterTable.accountId] = accountId
            it[kind] = LetterKind.INVITE_USED.name
            it[friendUserName] = user.userName
            it[friendDomain] = user.domain
            it[displayName] = name
            it[receivedAt] = now.toSql()
        }
    }

    /** Every end of a friendship removes them. So the friend can't tell a removal from the deletion of the other account. */
    fun removeInviteUsedLetters(accountId: Uuid, friend: FriendAddress) {
        LetterTable.deleteWhere {
            (LetterTable.accountId eq accountId) and (friendUserName eq friend.userName) and
                (friend.domain?.let { friendDomain eq it } ?: friendDomain.isNull())
        }
    }

    fun removeLetter(accountId: Uuid, id: Uuid): Boolean =
        LetterTable.deleteWhere { (LetterTable.id eq id) and (LetterTable.accountId eq accountId) } > 0

    /** Removes the letters from the users that [isFrom] selects. */
    fun removeLettersFrom(accountId: Uuid, isFrom: (FriendAddress) -> Boolean) {
        val ids = usedInvites(accountId).map { it.second }.filter { isFrom(it.from) }.map { it.id }
        LetterTable.deleteWhere { LetterTable.id inList ids }
    }

    // Own requests with an invite link that isn't valid (P-058). The records ended, and the user still sees them.

    /** Returns the requests with their number in the common order. */
    fun invalidInvites(accountId: Uuid, now: Instant): List<Pair<Long, Friendship>> = FriendshipTable.selectAll()
        .where { hasInvalidInvite(accountId) and (FriendshipTable.startedAt greater (now - FriendLimits.REQUEST_LIFETIME).toSql()) }
        .map { it[FriendshipTable.sequence] to it.toFriendship() }

    fun removeInvalidInvite(accountId: Uuid, id: Uuid): Boolean =
        hideInvalidInvites(hasInvalidInvite(accountId) and (FriendshipTable.id eq id)) > 0

    /** The user made a new decision about the address. */
    fun removeInvalidInvitesTo(accountId: Uuid, address: FriendAddress) {
        hideInvalidInvites(hasInvalidInvite(accountId) and isFrom(address))
    }

    fun removeInvalidInvitesTo(accountId: Uuid, domain: DomainPattern) {
        val ids = FriendshipTable.selectAll().where { hasInvalidInvite(accountId) }.map { it.toFriendship() }
            .filter { it.friend.domain?.let(domain::matches) == true }.map { it.id }
        hideInvalidInvites(FriendshipTable.id inList ids)
    }

    private fun hasInvalidInvite(accountId: Uuid): Op<Boolean> =
        (FriendshipTable.accountId eq accountId) and (FriendshipTable.hasInvalidInvite eq true)

    private fun hideInvalidInvites(condition: Op<Boolean>): Int =
        FriendshipTable.update({ condition }) { it[hasInvalidInvite] = false }

    // Invites.

    /** Returns the open and the used invites. */
    fun invites(accountId: Uuid, now: Instant): List<Invite> = FriendInviteTable.selectAll()
        .where { (FriendInviteTable.accountId eq accountId) and (FriendInviteTable.expiresAt greater now.toSql()) }
        .orderBy(FriendInviteTable.sequence)
        .map {
            Invite(
                id = it[FriendInviteTable.id],
                createdAt = it[FriendInviteTable.createdAt].toKotlin(),
                expiresAt = it[FriendInviteTable.expiresAt].toKotlin(),
                hint = it[FriendInviteTable.hint],
                isUsed = it[FriendInviteTable.usedAt] != null,
            )
        }

    fun addInvite(accountId: Uuid, invite: Invite, key: ByteArray) {
        FriendInviteTable.insert {
            it[id] = invite.id
            it[FriendInviteTable.key] = key
            it[FriendInviteTable.accountId] = accountId
            it[createdAt] = invite.createdAt.toSql()
            it[expiresAt] = invite.expiresAt.toSql()
            it[hint] = invite.hint
        }
    }

    /** Deletes an open invite. After that, its code is an unknown one for all checks (P-046). */
    fun revokeInvite(accountId: Uuid, id: Uuid, now: Instant): Boolean = FriendInviteTable.deleteWhere {
        (FriendInviteTable.id eq id) and (FriendInviteTable.accountId eq accountId) and usedAt.isNull() and (expiresAt greater now.toSql())
    } > 0

    fun hasInvite(accountId: Uuid, key: ByteArray, now: Instant): Boolean = FriendInviteTable.selectAll()
        .where {
            (FriendInviteTable.key eq key) and (FriendInviteTable.accountId eq accountId) and
                (FriendInviteTable.expiresAt greater now.toSql())
        }
        .count() > 0

    /** Returns the keys of the open invites. */
    fun inviteKeys(accountId: Uuid, now: Instant): List<ByteArray> = FriendInviteTable.selectAll()
        .where {
            (FriendInviteTable.accountId eq accountId) and FriendInviteTable.key.isNotNull() and
                (FriendInviteTable.expiresAt greater now.toSql())
        }
        .map { checkNotNull(it[FriendInviteTable.key]) }

    /** The maker sees the used invite until it expires. */
    fun useInvite(key: ByteArray, now: Instant) {
        FriendInviteTable.update({ FriendInviteTable.key eq key }) {
            it[FriendInviteTable.key] = null
            it[usedAt] = now.toSql()
        }
    }

    // The deletion of an account.

    fun setDeleted(accountId: Uuid, now: Instant) {
        DeletedAccountTable.insertIgnore {
            it[DeletedAccountTable.accountId] = accountId
            it[deletedAt] = now.toSql()
        }
    }

    /** With the lock of the account, the answer stays true or false until the transaction ends. */
    fun isDeleted(accountId: Uuid): Boolean =
        DeletedAccountTable.selectAll().where { DeletedAccountTable.accountId eq accountId }.count() > 0

    /** Returns the domains of all records of the account. */
    fun domainsOf(id: Uuid): Set<String> = FriendshipTable.select(FriendshipTable.friendDomain).withDistinct()
        .where { (FriendshipTable.accountId eq id) and FriendshipTable.friendDomain.isNotNull() }
        .mapNotNullTo(mutableSetOf()) { it[FriendshipTable.friendDomain] }

    /**
     * Deletes what the service has about the account, except the messages about ended friendships and their records. The live records must
     * have ended before.
     *
     * A sent request and a block of another user stay. The other user must not see that the name belonged to an account (P-046).
     */
    fun deleteAccount(id: Uuid, userName: String, now: Instant) {
        FriendInviteTable.deleteWhere { accountId eq id }
        UserBlockTable.deleteWhere { accountId eq id }
        LetterTable.deleteWhere { accountId eq id }
        LetterTable.deleteWhere { (friendUserName eq userName) and friendDomain.isNull() }
        SeenRequestTable.deleteWhere { accountId eq id }
        AccountRuleTable.deleteWhere { accountId eq id }
        InboxTable.deleteWhere { recipientUserName eq userName }
        Outbox.keepOnlyEnds(id, userName, now)

        val ofOtherUsers = (FriendshipTable.friendUserName eq userName) and FriendshipTable.friendDomain.isNull()
        FriendshipTable.update({ ofOtherUsers and (FriendshipTable.state eq FriendshipState.SENT) }) { it[friendAccountId] = null }
        FriendshipTable.deleteWhere { ofOtherUsers and (state neq FriendshipState.SENT) }
        FriendshipTable.deleteWhere {
            (accountId eq id) and notExists(OutboxTable.selectAll().where { OutboxTable.recordId eq FriendshipTable.id })
        }
    }

    /** Deletes the record of a deleted account after its last message. */
    fun deleteRecord(id: Uuid) {
        FriendshipTable.deleteWhere { FriendshipTable.id eq id }
    }

    // Cleanup.

    /**
     * Stores the end of all expired records, and deletes the old markers and the expired invites. It skips the rows that
     * another transaction uses, so it never waits. The next run gets them.
     *
     * @return true when a batch was full, so more rows can be there
     */
    fun cleanUp(now: Instant): Boolean {
        val expired = lockFree(FriendshipTable.expiresAt lessEq now.toSql())
        FriendshipTable.update({ FriendshipTable.id inList expired }) { it.setExpired() }
        removeLettersWithoutFriend()
        val old = lockFree(FriendshipTable.endedAt lessEq (now - END_MARKER_LIFETIME).toSql())
        FriendshipTable.deleteWhere { FriendshipTable.id inList old }
        FriendInviteTable.deleteWhere { expiresAt lessEq now.toSql() }
        SeenRequestTable.deleteWhere { seenAt lessEq (now - SEEN_LIFETIME).toSql() }
        StrangerMessages.removeOld(now)
        // The administrator can have changed a rule during the deletion.
        AccountRuleTable.deleteWhere { accountId inSubQuery DeletedAccountTable.select(DeletedAccountTable.accountId) }
        DeletedAccountTable.deleteWhere { deletedAt lessEq (now - DELETED_LIFETIME).toSql() }
        Outbox.removeExpired(now)
        return expired.size == CLEANUP_BATCH || old.size == CLEANUP_BATCH
    }

    /** For a confirmation that expired, and for the letters that an older release kept after the end of a friendship. */
    private fun removeLettersWithoutFriend() {
        val friendship = FriendshipTable.selectAll().where {
            (FriendshipTable.accountId eq LetterTable.accountId) and (FriendshipTable.friendUserName eq LetterTable.friendUserName) and
                ((FriendshipTable.friendDomain eq LetterTable.friendDomain) or
                    (FriendshipTable.friendDomain.isNull() and LetterTable.friendDomain.isNull())) and
                (FriendshipTable.state inList AGREED)
        }
        LetterTable.deleteWhere { notExists(friendship) }
    }

    private fun lockFree(condition: Op<Boolean>): List<Uuid> {
        val option = ForUpdateOption.PostgreSQL.ForUpdate(ForUpdateOption.PostgreSQL.MODE.SKIP_LOCKED)
        return FriendshipTable.selectAll().where { condition }.limit(CLEANUP_BATCH).forUpdate(option)
            .map { it[FriendshipTable.id] }
    }

    private const val CLEANUP_BATCH = 1_000

    /** Much longer than a call can take. */
    private val DELETED_LIFETIME = 1.days

    /** The sender sends a request again for 30 days. */
    private val SEEN_LIFETIME = 31.days

    private fun UpdateStatement.setExpired() {
        this[FriendshipTable.state] = FriendshipState.ENDED
        this[FriendshipTable.displayName] = null
        this[FriendshipTable.isCanceled] = false
        this[FriendshipTable.isWaiting] = false
        this[FriendshipTable.endedAt] = FriendshipTable.expiresAt
        this[FriendshipTable.expiresAt] = null
    }

    private fun isLive(now: Instant): Op<Boolean> = (FriendshipTable.state neq FriendshipState.ENDED) and
        (FriendshipTable.expiresAt.isNull() or (FriendshipTable.expiresAt greater now.toSql()))

    private fun isFrom(address: FriendAddress): Op<Boolean> =
        (FriendshipTable.friendUserName eq address.userName) and domainIs(address.domain)

    private fun domainIs(domain: String?): Op<Boolean> =
        if (domain == null) FriendshipTable.friendDomain.isNull() else FriendshipTable.friendDomain eq domain

    private fun ResultRow.toFriendship() = Friendship(
        id = this[FriendshipTable.id],
        friendshipId = this[FriendshipTable.friendshipId],
        accountId = this[FriendshipTable.accountId],
        friend = FriendAddress(this[FriendshipTable.friendUserName], this[FriendshipTable.friendDomain]),
        friendAccountId = this[FriendshipTable.friendAccountId],
        displayName = this[FriendshipTable.displayName],
        state = this[FriendshipTable.state],
        isOwnRequest = this[FriendshipTable.isOwnRequest],
        isCanceled = this[FriendshipTable.isCanceled],
        startedAt = this[FriendshipTable.startedAt].toKotlin(),
        expiresAt = this[FriendshipTable.expiresAt]?.toKotlin(),
        endedAt = this[FriendshipTable.endedAt]?.toKotlin(),
        supersededId = this[FriendshipTable.supersededId],
        key = this[FriendshipTable.friendKey]?.toKey(),
        isWaiting = this[FriendshipTable.isWaiting],
        mark = this[FriendshipTable.mark],
        hasInvalidInvite = this[FriendshipTable.hasInvalidInvite],
    )
}
