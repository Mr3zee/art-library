package io.github.mr3zee.artlibrary.federation.friends

import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.federation.FriendInviteTable
import io.github.mr3zee.artlibrary.federation.FriendshipTable
import io.github.mr3zee.artlibrary.federation.LetterTable
import io.github.mr3zee.artlibrary.federation.SeenRequestTable
import io.github.mr3zee.artlibrary.federation.UserBlockTable
import io.github.mr3zee.artlibrary.federation.instance.domainAndParents
import io.github.mr3zee.artlibrary.federation.instance.toKey
import io.github.mr3zee.artlibrary.federation.remote.Outbox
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
import org.jetbrains.exposed.v1.core.isNull
import org.jetbrains.exposed.v1.core.lessEq
import org.jetbrains.exposed.v1.core.neq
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

/** An ended record stays for this time, so that a late message can't start the friendship again. */
private val END_MARKER_LIFETIME = 30.days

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

    /** Without a main record, the waiting request is the main record. Its next change stores that. */
    private fun List<Friendship>.toRecords(): Records {
        val main = singleOrNull { !it.isWaiting }
        val waiting = singleOrNull { it.isWaiting }
        return if (main == null) Records(waiting?.copy(isWaiting = false)) else Records(main, waiting)
    }

    fun liveById(accountId: Uuid, id: Uuid, now: Instant): Friendship? = FriendshipTable.selectAll()
        .where { (FriendshipTable.id eq id) and (FriendshipTable.accountId eq accountId) and isLive(now) }
        .singleOrNull()?.toFriendship()

    fun byFriendshipId(accountId: Uuid, address: FriendAddress, friendshipId: Uuid): Friendship? = FriendshipTable.selectAll()
        .where { (FriendshipTable.accountId eq accountId) and isFrom(address) and (FriendshipTable.friendshipId eq friendshipId) }
        .singleOrNull()?.toFriendship()

    /** Returns the accounts with a live record for [address] and the ID. */
    fun ownersOf(address: FriendAddress, friendshipId: Uuid, now: Instant): List<Uuid> = FriendshipTable.selectAll().where {
        isFrom(address) and isLive(now) and
            ((FriendshipTable.friendshipId eq friendshipId) or (FriendshipTable.supersededId eq friendshipId))
    }.map { it[FriendshipTable.accountId] }.distinct()

    /** Returns the live records of an account. The records with the oldest entry are first. */
    fun allLive(accountId: Uuid, now: Instant): List<Records> = FriendshipTable.selectAll()
        .where { (FriendshipTable.accountId eq accountId) and isLive(now) }
        .orderBy(FriendshipTable.sequence)
        .map { it.toFriendship() }
        .groupBy { it.friend }.values.map { it.toRecords() }

    /** The numbers of the common order of records and letters. */
    fun sequences(accountId: Uuid): Map<Uuid, Long> =
        FriendshipTable.select(FriendshipTable.id, FriendshipTable.sequence).where { FriendshipTable.accountId eq accountId }
            .associate { it[FriendshipTable.id] to it[FriendshipTable.sequence] }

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
     * message about its end.
     */
    fun save(before: Records, rows: List<Friendship>) {
        rows.forEach(::save)
        val old = listOfNotNull(before.main, before.waiting)
        val new = (old.associateBy { it.id } + rows.associateBy { it.id }).values.filter { it.state != FriendshipState.ENDED }
        fun ids(records: Collection<Friendship>) = records.flatMap { listOfNotNull(it.friendshipId, it.supersededId) }.toSet()
        Outbox.removeRequestsAndConfirms(old.map { it.id }, ids(old) - ids(new))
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

    /** Tells if a record of this address had the ID, or if a request with the ID arrived already. */
    fun isSeen(accountId: Uuid, address: FriendAddress, friendshipId: Uuid): Boolean {
        val isInRecord = FriendshipTable.selectAll().where {
            (FriendshipTable.accountId eq accountId) and isFrom(address) and
                ((FriendshipTable.friendshipId eq friendshipId) or (FriendshipTable.supersededId eq friendshipId))
        }.count() > 0
        val isSeen = SeenRequestTable.selectAll().where {
            (SeenRequestTable.accountId eq accountId) and (SeenRequestTable.friendDomain eq address.domain.orEmpty()) and
                (SeenRequestTable.friendUserName eq address.userName) and (SeenRequestTable.friendshipId eq friendshipId)
        }.count() > 0
        return isInRecord || isSeen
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

    fun removeLetter(accountId: Uuid, id: Uuid): Boolean =
        LetterTable.deleteWhere { (LetterTable.id eq id) and (LetterTable.accountId eq accountId) } > 0

    /** Removes the letters from the users that [isFrom] selects. */
    fun removeLettersFrom(accountId: Uuid, isFrom: (FriendAddress) -> Boolean) {
        val ids = usedInvites(accountId).map { it.second }.filter { isFrom(it.from) }.map { it.id }
        LetterTable.deleteWhere { LetterTable.id inList ids }
    }

    // Invites.

    fun countInvites(accountId: Uuid, now: Instant): Int = FriendInviteTable.selectAll()
        .where { (FriendInviteTable.accountId eq accountId) and (FriendInviteTable.expiresAt greater now.toSql()) }
        .count().toInt()

    fun addInvite(accountId: Uuid, key: ByteArray, expiresAt: Instant) {
        FriendInviteTable.insert {
            it[FriendInviteTable.key] = key
            it[FriendInviteTable.accountId] = accountId
            it[FriendInviteTable.expiresAt] = expiresAt.toSql()
        }
    }

    fun hasInvite(accountId: Uuid, key: ByteArray, now: Instant): Boolean = FriendInviteTable.selectAll()
        .where {
            (FriendInviteTable.key eq key) and (FriendInviteTable.accountId eq accountId) and
                (FriendInviteTable.expiresAt greater now.toSql())
        }
        .count() > 0

    /** Returns the keys of the open invites. */
    fun inviteKeys(accountId: Uuid, now: Instant): List<ByteArray> = FriendInviteTable.selectAll()
        .where { (FriendInviteTable.accountId eq accountId) and (FriendInviteTable.expiresAt greater now.toSql()) }
        .map { it[FriendInviteTable.key] }

    fun removeInvite(key: ByteArray) {
        FriendInviteTable.deleteWhere { FriendInviteTable.key eq key }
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
        val old = lockFree(FriendshipTable.endedAt lessEq (now - END_MARKER_LIFETIME).toSql())
        FriendshipTable.deleteWhere { FriendshipTable.id inList old }
        FriendInviteTable.deleteWhere { expiresAt lessEq now.toSql() }
        SeenRequestTable.deleteWhere { seenAt lessEq (now - SEEN_LIFETIME).toSql() }
        Outbox.removeExpired(now)
        return expired.size == CLEANUP_BATCH || old.size == CLEANUP_BATCH
    }

    private fun lockFree(condition: Op<Boolean>): List<Uuid> {
        val option = ForUpdateOption.PostgreSQL.ForUpdate(ForUpdateOption.PostgreSQL.MODE.SKIP_LOCKED)
        return FriendshipTable.selectAll().where { condition }.limit(CLEANUP_BATCH).forUpdate(option)
            .map { it[FriendshipTable.id] }
    }

    private const val CLEANUP_BATCH = 1_000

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
    )
}
