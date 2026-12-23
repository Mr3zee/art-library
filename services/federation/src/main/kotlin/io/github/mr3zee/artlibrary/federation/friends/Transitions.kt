package io.github.mr3zee.artlibrary.federation.friends

import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.domain.FriendLimits
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState.ACTIVE
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState.DECLINED
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState.ENDED
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState.RECEIVED
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState.SENT
import kotlin.time.Instant
import kotlin.uuid.Uuid

// The table "Messages and states" in `docs/federation.md`. No other code changes the state of a record.
//
// On one instance, a message arrives in the transaction that sends it. So the two records are both ACTIVE, or none is.

/** The account of a request to a name that no account has. */
internal val NOBODY: Uuid = Uuid.NIL

/** The message `RequestFriendship`. */
internal class FriendRequest(val friendshipId: Uuid, val sender: LocalAccount, val sentAt: Instant) {
    val expiresAt = sentAt + FriendLimits.REQUEST_LIFETIME
}

/**
 * What the recipient of a request has.
 *
 * @property accountId [NOBODY] when no account has the name
 * @property record the live record for the sender
 * @property isBlocking the recipient blocks the sender
 * @property hasInvite the request has the valid code of an open invite of the recipient
 * @property friends the number of friends and sent requests
 * @property waiting the number of received requests that wait
 */
internal class Recipient(
    val accountId: Uuid,
    val record: Friendship?,
    val isBlocking: Boolean,
    val hasInvite: Boolean,
    val friends: Int,
    val waiting: Int,
)

/** The record of the sender for a new request. */
internal fun newRequest(sender: LocalAccount, to: FriendAddress, recipientId: Uuid?, now: Instant) = Friendship(
    id = Uuid.random(),
    friendshipId = Uuid.random(),
    accountId = sender.id,
    friend = to,
    friendAccountId = recipientId,
    displayName = null,
    state = SENT,
    isOwnRequest = true,
    startedAt = now,
    expiresAt = now + FriendLimits.REQUEST_LIFETIME,
)

/**
 * Returns the record of the recipient after a request.
 *
 * - ACTIVE: both users agreed.
 * - ENDED: the request has no effect. The record is the marker for its ID. It exists also for [NOBODY], so that each
 *   request does the same work (P-046).
 */
internal fun Recipient.receive(request: FriendRequest): Friendship {
    val new = Friendship(
        id = Uuid.random(),
        friendshipId = request.friendshipId,
        accountId = accountId,
        friend = FriendAddress(request.sender.userName, domain = null),
        friendAccountId = request.sender.id,
        displayName = request.sender.displayName,
        state = RECEIVED,
        isOwnRequest = false,
        startedAt = request.sentAt,
        expiresAt = request.expiresAt,
    )
    if (accountId == NOBODY || isBlocking) return new.end(request.sentAt)

    // The own sent request has a place already.
    val hasPlace = record?.state == SENT || friends < FriendLimits.MAX_FRIENDS
    if (hasInvite && hasPlace) return (record ?: new).activate(request.friendshipId, request.sender)
    return when (record?.state) {
        null -> if (waiting < FriendLimits.MAX_WAITING_REQUESTS) new else new.end(request.sentAt)
        SENT -> record.activate(request.friendshipId, request.sender)
        RECEIVED -> record.copy(
            friendshipId = request.friendshipId,
            displayName = request.sender.displayName,
            expiresAt = request.expiresAt,
        )

        // The old expiry stays, and no new letter arrives.
        DECLINED -> record.copy(
            friendshipId = request.friendshipId,
            displayName = request.sender.displayName,
            isCanceled = false,
        )

        ACTIVE, ENDED -> error("The sender of a request on this instance has no friendship with the recipient")
    }
}

/** Both users agreed. The ID that the account sees stays. */
internal fun Friendship.activate(friendshipId: Uuid, friend: LocalAccount): Friendship = copy(
    friendshipId = friendshipId,
    friendAccountId = friend.id,
    displayName = friend.displayName,
    state = ACTIVE,
    expiresAt = null,
    isCanceled = false,
)

/** The user of the record puts the letter away. */
internal fun Friendship.decline(): Friendship {
    check(state == RECEIVED)
    return copy(state = DECLINED)
}

/** The user of the record ends it, or it expires. */
internal fun Friendship.end(now: Instant): Friendship =
    copy(state = ENDED, displayName = null, expiresAt = null, isCanceled = false, endedAt = now)

/** The other user ended the friendship or canceled the request: the message `EndFriendship`. */
internal fun Friendship.receiveEnd(now: Instant): Friendship = when (state) {
    ENDED -> this
    // It keeps later requests quiet until it expires.
    DECLINED -> copy(isCanceled = true)
    SENT, RECEIVED, ACTIVE -> end(now)
}

/** The user can accept the request. After a cancel, the request doesn't exist any more. */
internal val Friendship.isOpenRequest: Boolean get() = state == RECEIVED || state == DECLINED && !isCanceled
