package io.github.mr3zee.artlibrary.federation.friends

import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.domain.FriendAddress
import kotlin.time.Instant
import kotlin.uuid.Uuid

/**
 * An account of this instance.
 *
 * @property isActive false when an administrator turned the account off
 */
internal class LocalAccount(val id: Uuid, val userName: String, val displayName: String, val isActive: Boolean = true) {
    /** The form in the records of this instance. */
    val address = FriendAddress(userName, domain = null)
}

/** Finds the accounts of this instance. The `library` service has them. */
internal interface AccountDirectory {
    suspend fun byId(id: Uuid): LocalAccount?
    suspend fun byUserName(userName: String): LocalAccount?

    /** Returns the accounts that an administrator turned off. */
    suspend fun inactiveIds(): Set<Uuid>
}

/** The states of "Messages and states" in `docs/federation.md`. Two users of this instance never have CONFIRMING. */
internal enum class FriendshipState { SENT, RECEIVED, DECLINED, CONFIRMING, ACTIVE, ENDED }

/** The other instance refused the last visit. The next visit with success removes the mark. */
internal enum class VisitMark { NOT_AVAILABLE, PAUSED }

/**
 * The record of one account for one address.
 *
 * @property id the ID that the account sees
 * @property friendshipId both users of a friendship have the same one
 * @property friend has no domain for a user of this instance
 * @property friendAccountId `null` for a user of another instance, and when no account has the name
 * @property isCanceled the sender canceled the declined request
 * @property supersededId the other one of two requests that crossed. A message with this ID also belongs to the record.
 * @property key the key of the other instance for this friendship. `null` for a user of this instance, and before the first
 *   document of the other instance arrived.
 * @property isWaiting the request waits next to a live record: the friend asks again, or the request has another key
 * @property hasInvalidInvite the own request ended, because the key in its invite link isn't in the document of the other instance (P-058)
 */
internal data class Friendship(
    val id: Uuid,
    val friendshipId: Uuid,
    val accountId: Uuid,
    val friend: FriendAddress,
    val friendAccountId: Uuid?,
    val displayName: String?,
    val state: FriendshipState,
    val isOwnRequest: Boolean,
    val startedAt: Instant,
    val expiresAt: Instant?,
    val isCanceled: Boolean = false,
    val endedAt: Instant? = null,
    val supersededId: Uuid? = null,
    val key: InstancePublicKey? = null,
    val isWaiting: Boolean = false,
    val mark: VisitMark? = null,
    val hasInvalidInvite: Boolean = false,
) {
    /** The message with this ID belongs to the record. */
    fun matches(id: Uuid): Boolean = id == friendshipId || id == supersededId

    /** The own user agreed, and also the other one or its instance. */
    val isFriend: Boolean get() = state == FriendshipState.CONFIRMING || state == FriendshipState.ACTIVE
}

/**
 * The live records of one account for one address.
 *
 * @property main the record of the friendship or the request
 * @property waiting a request next to [main]. It becomes [main] when that one ends.
 */
internal data class Records(val main: Friendship?, val waiting: Friendship? = null) {
    init {
        require(main != null || waiting == null) { "Without a live record, a request isn't a waiting one" }
    }

    val all: List<Friendship> get() = listOfNotNull(main, waiting)

    /** The records after the change that stores [rows]. */
    fun after(rows: List<Friendship>): Records = (all.associateBy { it.id } + rows.associateBy { it.id }).values
        .filter { it.state != FriendshipState.ENDED }.toRecords()

    /** The IDs that no live record has after the change that stores [rows]. */
    fun idsThatEndWith(rows: List<Friendship>): Set<Uuid> {
        fun ids(records: Records) = records.all.flatMap { listOfNotNull(it.friendshipId, it.supersededId) }.toSet()
        return ids(this) - ids(after(rows))
    }
}

/** Without a main record, the waiting request is the main record. Its next change stores that. */
internal fun List<Friendship>.toRecords(): Records {
    val main = singleOrNull { !it.isWaiting }
    val waiting = singleOrNull { it.isWaiting }
    return if (main == null) Records(waiting?.copy(isWaiting = false)) else Records(main, waiting)
}

/**
 * @property known the key ID of the friendship, or the one that this instance trusted before
 * @property changedAt the time when this instance got the offered key
 */
internal class NewLock(val known: String, val offered: String, val changedAt: Instant)

internal enum class LetterKind { FRIEND_REQUEST, ASKS_AGAIN, INVITE_USED }

/** Tells why a friend isn't open. The first value that applies wins. */
internal enum class FriendCondition { NEW_LOCK, PAUSED, WAITING, NOT_AVAILABLE, OPEN }

internal class Friend(val record: Friendship, val condition: FriendCondition, val newLock: NewLock?)

/** @property record is SENT, or ENDED with [Friendship.hasInvalidInvite] */
internal class SentRequest(val record: Friendship, val newLock: NewLock?)

internal class Letter(
    val id: Uuid,
    val kind: LetterKind,
    val from: FriendAddress,
    val displayName: String,
    val receivedAt: Instant,
    val newLock: NewLock? = null,
)

/** @property userName `null` for a block of the complete [domain] */
internal data class BlockTarget(val userName: String?, val domain: String?)

internal class Block(val id: Uuid, val target: BlockTarget)

/** What one account sees. Each list has the oldest entry first. */
internal class FriendsView(
    val ownUserName: String,
    val otherInstancesAllowed: Boolean,
    val friends: List<Friend>,
    val sentRequests: List<SentRequest>,
    val letters: List<Letter>,
    val blocks: List<Block>,
    val invites: List<Invite>,
)

/**
 * An own invite link. The service can't show the link again, because it has only a hash of the code.
 *
 * @property hint the last characters of the code, or `null` for a link from an older release
 */
internal class Invite(val id: Uuid, val createdAt: Instant, val expiresAt: Instant, val hint: String?, val isUsed: Boolean)

internal class InviteTicket(val code: String, val keyId: String?) {
    /** Has no code, because the code is a secret. */
    override fun toString(): String = "InviteTicket"
}

/** @property keyId the current key of this instance, or `null` without a domain */
internal class NewInvite(val id: Uuid, val makerUserName: String, val code: String, val keyId: String?, val expiresAt: Instant)
