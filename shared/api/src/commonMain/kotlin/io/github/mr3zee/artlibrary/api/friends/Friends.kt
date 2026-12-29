package io.github.mr3zee.artlibrary.api.friends

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlin.time.Instant

/**
 * Everything about the friends of the account: the address book and the letters. Each change of the friends returns
 * the complete new state, so a client replaces the old one. Each list has the oldest entry first.
 *
 * An address is a text such as `kim@b.example`. Show it complete. It has no domain only when the instance has none.
 */
@Serializable
data class Friends(
    val ownAddress: String,
    /**
     * False: an administrator turned off the contact with other instances, for the instance or for the account. Friends on
     * the own instance still work.
     */
    val otherInstancesAllowed: Boolean,
    val friends: List<Friend> = emptyList(),
    val sentRequests: List<SentRequest> = emptyList(),
    val letters: List<Letter> = emptyList(),
    val blocks: List<FriendBlock> = emptyList(),
    /** The own invite links that didn't expire. A revoked link isn't in the list. */
    val invites: List<OwnInvite> = emptyList(),
)

@Serializable
data class Friend(
    val id: String,
    val address: String,
    /** Show it next to the [address] and never in place of it, because each user selects the own name. */
    val displayName: String,
    val condition: FriendCondition = FriendCondition.UNKNOWN,
    /** Only with [FriendCondition.NEW_LOCK]. */
    val newLock: NewLock? = null,
)

@Serializable
enum class FriendCondition {
    /** The server never sends this value. A client uses it for a value that a newer server added. The door is closed. */
    UNKNOWN,

    /** The user can visit. The instance of the friend can still be offline. */
    OPEN,

    /** The user accepted, and the instance of the friend doesn't know it yet. */
    WAITING,

    /** The key of the instance of the friend changed without proof. The user confirms it or removes the friend. */
    NEW_LOCK,

    /** Not open at the moment, because of an administrator on one of the two instances. */
    PAUSED,

    /** The last visit failed, because the instance of the friend doesn't know the friendship. The user can remove the friend. */
    NOT_AVAILABLE,
}

/** The IDs of the two instance keys. The user can compare the new one with the friend. */
@Serializable
data class NewLock(
    val knownKeyId: String,
    /** The value for the confirmation. */
    val offeredKeyId: String,
    /** The time when the own instance got the offered key. */
    val changedAt: Instant,
)

/**
 * A request without an answer. It looks the same when the other user didn't answer, declined, blocked the sender, or
 * doesn't exist (P-046).
 */
@Serializable
data class SentRequest(
    val id: String,
    val address: String,
    val sentAt: Instant,
    /** The request then disappears. */
    val expiresAt: Instant,
    /** The key of the complete instance changed. It tells nothing about the user. */
    val newLock: NewLock? = null,
    val state: SentRequestState = SentRequestState.UNKNOWN,
    /** The time when the server found that the invite isn't valid. `null` with another state. */
    val endedAt: Instant? = null,
)

@Serializable
enum class SentRequestState {
    /** The server never sends this value. A client uses it for a value that a newer server added. Show it as [SENT]. */
    UNKNOWN,

    /** The request has no answer. The user can't know more. */
    SENT,

    /**
     * The key in the invite link isn't a key of the other instance, so nothing was sent and nobody there knows about the request. The
     * server decides it after two checks with at least 1 hour between them. Until then, the state is [SENT]. The user needs a new link. The state says nothing about the other user. `DELETE /api/v1/friends/requests/{id}` puts it away.
     */
    INVITE_NOT_VALID,
}

@Serializable
data class Letter(
    val id: String,
    val kind: LetterKind = LetterKind.UNKNOWN,
    val address: String,
    /** The rule of [Friend.displayName] applies. */
    val displayName: String,
    val receivedAt: Instant,
    /** The account knows the address with another key. To accept, send [NewLock.offeredKeyId]. */
    val newLock: NewLock? = null,
)

@Serializable
enum class LetterKind {
    /** The server never sends this value. A client uses it for a value that a newer server added. It can only put it away. */
    UNKNOWN,
    FRIEND_REQUEST,

    /** A friend sends a request again. It can be another person with the same address. */
    ASKS_AGAIN,

    /** A person used an invite link of the account and is a friend now. */
    INVITE_USED,
}

@Serializable
data class FriendBlock(val id: String, val target: BlockTarget)

@Serializable
sealed interface BlockTarget {
    @Serializable
    @SerialName("ADDRESS")
    data class Address(val address: String) : BlockTarget

    /** The domain with all names under it. It never matches a user of the own instance. */
    @Serializable
    @SerialName("DOMAIN")
    data class Domain(val domain: String) : BlockTarget
}

/**
 * The body of `POST /api/v1/friends/requests`.
 *
 * @property address `kim@b.example`, or `kim` for a user of the own instance
 * @property invite the secret part of an invite link. A wrong or old code makes a normal request.
 */
@Serializable
data class SendFriendRequest(val address: String, val invite: InviteTicket? = null)

/** The values `code` and `key` of an invite link. `InviteLink` in `shared/domain` reads the link. */
@Serializable
data class InviteTicket(val code: String, val keyId: String? = null) {
    override fun toString(): String = "InviteTicket"
}

/** The body of `POST /api/v1/friends/letters/{letterId}/accept`. */
@Serializable
data class AcceptLetterRequest(
    /** [NewLock.offeredKeyId] of the letter that the user saw. Required when the letter has a [Letter.newLock]. */
    val confirmedKeyId: String? = null,
)

/** The body of `PUT /api/v1/friends/{id}/lock`. */
@Serializable
data class ConfirmLockRequest(
    /** [NewLock.offeredKeyId] that the user saw. */
    val confirmedKeyId: String,
)

/**
 * The response of `POST /api/v1/friends/invites`. The link makes one friendship. It is a secret, and no other response has it.
 *
 * @property id the [OwnInvite.id] of the link
 */
@Serializable
data class FriendInvite(val id: String, val link: String, val expiresAt: Instant) {
    override fun toString(): String = "FriendInvite(id=$id, expiresAt=$expiresAt)"
}

/** An invite link of the account, without its secret. `DELETE /api/v1/friends/invites/{id}` revokes an open one. */
@Serializable
data class OwnInvite(
    val id: String,
    val createdAt: Instant,
    val expiresAt: Instant,
    /** The last characters of the link code, so that the user finds the link in a chat. `null` for a link of an old version. */
    val hint: String? = null,
    val state: InviteState = InviteState.UNKNOWN,
)

@Serializable
enum class InviteState {
    /** The server never sends this value. A client uses it for a value that a newer server added. */
    UNKNOWN,
    OPEN,

    /** A person used the link. The user can't revoke it. To end the friendship, the user removes the friend. */
    USED,
}

/** The body of `POST /api/v1/friends/blocks`. */
@Serializable
data class AddBlockRequest(val target: BlockTarget)
