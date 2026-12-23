package io.github.mr3zee.artlibrary.federation.friends

import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.federation.FriendInviteTable
import io.github.mr3zee.artlibrary.federation.FriendshipTable
import io.github.mr3zee.artlibrary.federation.LetterTable
import io.github.mr3zee.artlibrary.federation.UserBlockTable
import io.github.mr3zee.artlibrary.federation.toKotlin
import io.github.mr3zee.artlibrary.federation.toSql
import java.security.MessageDigest
import kotlin.time.Duration.Companion.days
import kotlin.time.Instant
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.LongColumnType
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
import org.jetbrains.exposed.v1.core.statements.StatementType
import org.jetbrains.exposed.v1.core.statements.UpdateStatement
import org.jetbrains.exposed.v1.core.vendors.ForUpdateOption
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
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
    /**
     * Locks accounts by their user names until the end of the transaction. Each change of a record of an account holds
     * the lock of the account. The order of the locks is fixed, so two transactions never wait for each other.
     *
     * The lock isn't a row lock: a user name without an account has no row, and its lock must cost the same (P-046).
     */
    fun JdbcTransaction.lockAccounts(userNames: Set<String>) {
        for (key in userNames.map(::lockKey).sorted()) {
            exec(
                "SELECT pg_advisory_xact_lock(?)",
                args = listOf(LongColumnType() to key),
                explicitStatementType = StatementType.SELECT,
            )
        }
    }

    private fun lockKey(userName: String): Long {
        val hash = MessageDigest.getInstance("SHA-256").digest(userName.encodeToByteArray())
        return hash.take(Long.SIZE_BYTES).fold(0L) { key, byte -> (key shl Byte.SIZE_BITS) or (byte.toLong() and 0xff) }
    }

    fun live(accountId: Uuid, address: FriendAddress, now: Instant): Friendship? = FriendshipTable.selectAll()
        .where {
            (FriendshipTable.accountId eq accountId) and (FriendshipTable.friendUserName eq address.userName) and
                domainIs(address.domain) and isLive(now)
        }
        .singleOrNull()?.toFriendship()

    fun liveById(accountId: Uuid, id: Uuid, now: Instant): Friendship? = FriendshipTable.selectAll()
        .where { (FriendshipTable.id eq id) and (FriendshipTable.accountId eq accountId) and isLive(now) }
        .singleOrNull()?.toFriendship()

    fun byFriendshipId(accountId: Uuid, friendshipId: Uuid): Friendship? = FriendshipTable.selectAll()
        .where { (FriendshipTable.accountId eq accountId) and (FriendshipTable.friendshipId eq friendshipId) }
        .singleOrNull()?.toFriendship()

    /** Returns the live records of an account. The oldest is first. */
    fun allLive(accountId: Uuid, now: Instant): List<Friendship> = FriendshipTable.selectAll()
        .where { (FriendshipTable.accountId eq accountId) and isLive(now) }
        .orderBy(FriendshipTable.sequence)
        .map { it.toFriendship() }

    /** Returns the live records and the letters with their common order. */
    fun entries(accountId: Uuid, now: Instant): Pair<List<Friendship>, List<Letter>> {
        val records = FriendshipTable.selectAll()
            .where { (FriendshipTable.accountId eq accountId) and isLive(now) }
            .orderBy(FriendshipTable.sequence)
            .map { it[FriendshipTable.sequence] to it.toFriendship() }
        val requests = records.filter { it.second.state == FriendshipState.RECEIVED }.map { (sequence, record) ->
            val name = checkNotNull(record.displayName)
            sequence to Letter(record.id, LetterKind.FRIEND_REQUEST, record.friend, name, record.startedAt)
        }
        val usedInvites = LetterTable.selectAll().where { LetterTable.accountId eq accountId }.map {
            it[LetterTable.sequence] to Letter(
                id = it[LetterTable.id],
                kind = LetterKind.valueOf(it[LetterTable.kind]),
                from = FriendAddress(it[LetterTable.friendUserName], it[LetterTable.friendDomain]),
                displayName = it[LetterTable.displayName],
                receivedAt = it[LetterTable.receivedAt].toKotlin(),
            )
        }
        return records.map { it.second } to (requests + usedInvites).sortedBy { it.first }.map { it.second }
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

    /** Returns the number of friends and sent requests. */
    fun countFriends(accountId: Uuid, now: Instant): Int =
        count(accountId, now, listOf(FriendshipState.ACTIVE, FriendshipState.SENT))

    /** Returns the number of received requests that wait. */
    fun countWaiting(accountId: Uuid, now: Instant): Int = count(accountId, now, listOf(FriendshipState.RECEIVED))

    private fun count(accountId: Uuid, now: Instant, states: List<FriendshipState>): Int = FriendshipTable.selectAll()
        .where { (FriendshipTable.accountId eq accountId) and (FriendshipTable.state inList states) and isLive(now) }
        .count().toInt()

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

    /** `a.b.example` is under `b.example` and `example`. */
    private fun domainAndParents(domain: String): List<String> =
        generateSequence(domain) { it.substringAfter('.', "").ifEmpty { null } }.toList()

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

    fun addInviteUsedLetter(accountId: Uuid, user: LocalAccount, now: Instant) {
        LetterTable.insert {
            it[id] = Uuid.random()
            it[LetterTable.accountId] = accountId
            it[kind] = LetterKind.INVITE_USED.name
            it[friendUserName] = user.userName
            it[friendDomain] = null
            it[displayName] = user.displayName
            it[receivedAt] = now.toSql()
        }
    }

    fun removeLetter(accountId: Uuid, id: Uuid): Boolean =
        LetterTable.deleteWhere { (LetterTable.id eq id) and (LetterTable.accountId eq accountId) } > 0

    /** Removes the letters from a user of this instance. */
    fun removeLettersFrom(accountId: Uuid, userName: String) {
        LetterTable.deleteWhere {
            (LetterTable.accountId eq accountId) and (friendUserName eq userName) and friendDomain.isNull()
        }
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
        return expired.size == CLEANUP_BATCH || old.size == CLEANUP_BATCH
    }

    private fun lockFree(condition: Op<Boolean>): List<Uuid> {
        val option = ForUpdateOption.PostgreSQL.ForUpdate(ForUpdateOption.PostgreSQL.MODE.SKIP_LOCKED)
        return FriendshipTable.selectAll().where { condition }.limit(CLEANUP_BATCH).forUpdate(option)
            .map { it[FriendshipTable.id] }
    }

    private const val CLEANUP_BATCH = 1_000

    private fun UpdateStatement.setExpired() {
        this[FriendshipTable.state] = FriendshipState.ENDED
        this[FriendshipTable.displayName] = null
        this[FriendshipTable.isCanceled] = false
        this[FriendshipTable.endedAt] = FriendshipTable.expiresAt
        this[FriendshipTable.expiresAt] = null
    }

    private fun isLive(now: Instant): Op<Boolean> = (FriendshipTable.state neq FriendshipState.ENDED) and
        (FriendshipTable.expiresAt.isNull() or (FriendshipTable.expiresAt greater now.toSql()))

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
    )
}
