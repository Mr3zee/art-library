package io.github.mr3zee.artlibrary.federation.friends

import io.github.mr3zee.artlibrary.domain.FriendAddress
import kotlin.time.Instant
import kotlin.uuid.Uuid

/** An account of this instance. */
internal class LocalAccount(val id: Uuid, val userName: String, val displayName: String)

/** Finds the accounts of this instance. The `library` service has them. */
internal interface AccountDirectory {
    suspend fun byId(id: Uuid): LocalAccount?
    suspend fun byUserName(userName: String): LocalAccount?
}

/** The states of "Messages and states" in `docs/federation.md`, without CONFIRMING: it needs another instance. */
internal enum class FriendshipState { SENT, RECEIVED, DECLINED, ACTIVE, ENDED }

/**
 * The record of one account for one address.
 *
 * @property id the ID that the account sees
 * @property friendshipId both users of a friendship have the same one
 * @property friend has no domain for a user of this instance
 * @property friendAccountId `null` for a user of another instance, and when no account has the name
 * @property isCanceled the sender canceled the declined request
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
)

internal enum class LetterKind { FRIEND_REQUEST, INVITE_USED }

internal class Letter(
    val id: Uuid,
    val kind: LetterKind,
    val from: FriendAddress,
    val displayName: String,
    val receivedAt: Instant,
)

/** @property userName `null` for a block of the complete [domain] */
internal data class BlockTarget(val userName: String?, val domain: String?)

internal class Block(val id: Uuid, val target: BlockTarget)

/** What one account sees. Each list has the oldest entry first. */
internal class FriendsView(
    val ownUserName: String,
    val otherInstancesAllowed: Boolean,
    val friends: List<Friendship>,
    val sentRequests: List<Friendship>,
    val letters: List<Letter>,
    val blocks: List<Block>,
)

internal class InviteTicket(val code: String, val keyId: String?) {
    /** Has no code, because the code is a secret. */
    override fun toString(): String = "InviteTicket"
}

internal class NewInvite(val makerUserName: String, val code: String, val expiresAt: Instant)
