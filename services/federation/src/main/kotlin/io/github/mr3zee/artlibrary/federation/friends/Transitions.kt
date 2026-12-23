package io.github.mr3zee.artlibrary.federation.friends

import io.github.mr3zee.artlibrary.common.federation.InstancePublicKey
import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.domain.FriendLimits
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState.ACTIVE
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState.CONFIRMING
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState.DECLINED
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState.ENDED
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState.RECEIVED
import io.github.mr3zee.artlibrary.federation.friends.FriendshipState.SENT
import java.security.MessageDigest
import kotlin.time.Duration.Companion.days
import kotlin.time.Instant
import kotlin.uuid.Uuid

// The table "Messages and states" in `docs/federation.md`. No other code changes the state of a record.
//
// On one instance, a message arrives in the transaction that sends it. So the two records are both ACTIVE, or none is. With
// another instance, the messages arrive later, and CONFIRMING is the time between the two changes.
//
// Each function returns the rows to store. An ended row is before the row that takes its place.

/** An ended record stays for this time, so that a late message can't start the friendship again. */
internal val END_MARKER_LIFETIME = 30.days

/**
 * The account of a request to a name that no account has. Each name has its own one. Otherwise the rows of all such requests are in one
 * place, and an attacker can make the lookups for unknown names slower (P-046). The ID never leaves the database, so it needs no secret.
 */
internal fun nobody(userName: String): Uuid {
    val hash = MessageDigest.getInstance("SHA-256").digest(userName.encodeToByteArray()).copyOf(Uuid.SIZE_BYTES)
    hash[VERSION_BYTE] = (hash[VERSION_BYTE].toInt() and 0x0F or 0x80).toByte()
    return Uuid.fromByteArray(hash)
}

/** An account of `library` has a random UUID, so its version is 4. */
internal fun isNobody(accountId: Uuid): Boolean = accountId.toByteArray()[VERSION_BYTE].toInt() and 0xF0 == 0x80

private const val VERSION_BYTE = 6

/** Received requests that wait, for one user, from all domains of one owner. */
internal const val MAX_WAITING_OF_OWNER = 10

/**
 * The message `RequestFriendship`.
 *
 * @property from has no domain for a user of this instance
 * @property senderId `null` for a user of another instance
 * @property key the key of the signature, or `null` for a user of this instance
 * @property hasOldKey the domain has a newer key now, but some user didn't confirm it yet
 */
internal class FriendRequest(
    val friendshipId: Uuid,
    val from: FriendAddress,
    val displayName: String,
    val senderId: Uuid?,
    val key: InstancePublicKey?,
    val receivedAt: Instant,
    val hasOldKey: Boolean = false,
) {
    val expiresAt = receivedAt + FriendLimits.REQUEST_LIFETIME
}

/**
 * What the recipient of a request has.
 *
 * @property accountId [nobody] when no account has the name
 * @property records the live records for the sender
 * @property isBlocking the recipient blocks the sender, or accepts no request from other instances
 * @property isSeen the ID of the request isn't new
 * @property hasInvite the request has the valid proof of an open invite of the recipient
 * @property hasUnconfirmedLink the own request has an invite link with another key than the one of this request
 * @property friends the number of friends and sent requests
 * @property waiting the number of received requests that wait
 * @property waitingOfOwner the number of them from the same registrable domain
 */
internal class Recipient(
    val accountId: Uuid,
    val records: Records,
    val isBlocking: Boolean,
    val isSeen: Boolean,
    val hasInvite: Boolean,
    val hasUnconfirmedLink: Boolean,
    val friends: Int,
    val waiting: Int,
    val waitingOfOwner: Int,
)

/**
 * The result of a request at its recipient. Without an agreement of both users, there is exactly one row, so each request does the
 * same work (P-046). A request without effect has a row in the state ENDED.
 *
 * @property agreed the record, when both users agreed: ACTIVE for a user of this instance, otherwise CONFIRMING
 * @property usesInvite the invite made the agreement, so its code is used
 */
internal class ReceivedRequest(val rows: List<Friendship>, val agreed: Friendship? = null, val usesInvite: Boolean = false)

/** The record of the sender for a new request. */
internal fun newRequest(sender: LocalAccount, to: FriendAddress, recipientId: Uuid?, key: InstancePublicKey?, now: Instant) = Friendship(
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
    key = key,
)

/** The column `RequestFriendship`. */
internal fun Recipient.receive(request: FriendRequest): ReceivedRequest {
    val new = Friendship(
        id = Uuid.random(),
        friendshipId = request.friendshipId,
        accountId = accountId,
        friend = request.from,
        friendAccountId = request.senderId,
        displayName = request.displayName,
        state = RECEIVED,
        isOwnRequest = false,
        startedAt = request.receivedAt,
        expiresAt = request.expiresAt,
        key = request.key,
    )
    fun one(row: Friendship) = ReceivedRequest(listOf(row))
    // A row can have the ID already when the ID isn't new.
    val nothing = one(new.copy(friendshipId = if (isSeen) Uuid.random() else request.friendshipId).withoutEffect(request))
    if (isNobody(accountId) || isBlocking || isSeen) return nothing

    val main = records.main
    // A request with another key is never an agreement, also not with an invite.
    if (main != null && main.key != request.key) {
        // The record has the new key already. A letter about the old one would ask the user to end a good friendship.
        return if (request.hasOldKey) nothing else one(waitNextTo(new, request))
    }

    // The link says that this isn't the instance of the maker, so a false certificate gets only a letter. An invite of the recipient changes nothing.
    if (main?.state == SENT && hasUnconfirmedLink) return one(waitNextTo(new, request))

    // These records have a place already.
    val hasPlace = main?.state == SENT || main?.state == CONFIRMING || main?.state == ACTIVE || friends < FriendLimits.MAX_FRIENDS
    val isInvited = hasInvite && hasPlace
    fun agree(record: Friendship, before: List<Friendship> = emptyList()): ReceivedRequest {
        val agreed = record.agree(request)
        // The sender has only one live request.
        val older = listOfNotNull(records.waiting?.takeIf { it.key == request.key }?.end(request.receivedAt))
        return ReceivedRequest(before + older + agreed, agreed, usesInvite = isInvited)
    }
    return when (main?.state) {
        null -> when {
            isInvited -> agree(new)
            waiting >= FriendLimits.MAX_WAITING_REQUESTS || waitingOfOwner >= MAX_WAITING_OF_OWNER -> nothing
            else -> one(new)
        }

        SENT -> agree(main)
        RECEIVED, DECLINED -> if (isInvited) agree(main) else one(main.renew(request))
        // The sender canceled the accepted request before this one.
        CONFIRMING -> if (isInvited) agree(main) else one(main.copy(state = RECEIVED, supersededId = null).renew(request))
        ACTIVE -> {
            checkNotNull(request.key) { "The sender of a request on this instance has no friendship with the recipient" }
            // A new friendship. The ID of the old friend is unknown from now on.
            if (isInvited) agree(new, before = listOf(main.end(request.receivedAt))) else one(waitNextTo(new, request))
        }

        ENDED -> error("An ended record isn't live")
    }
}

/**
 * The row of another instance has no use after this transaction, because the service stores the ID as seen. So the next cleanup deletes it.
 * On this instance, a cancel finds the row by its ID.
 */
private fun Friendship.withoutEffect(request: FriendRequest): Friendship =
    if (request.key == null) end(request.receivedAt) else asFiller(request.receivedAt)

/** A row that only makes the work equal (P-046). */
private fun Friendship.asFiller(now: Instant): Friendship = end(now).copy(endedAt = now - END_MARKER_LIFETIME)

/** One request waits next to a live record. The newest one wins. */
private fun Recipient.waitNextTo(new: Friendship, request: FriendRequest): Friendship {
    val waiting = records.waiting ?: return new.copy(isWaiting = true)
    if (waiting.key == request.key) return waiting.renew(request)
    return waiting.copy(state = RECEIVED, isCanceled = false, key = request.key).renew(request)
}

/** A new request takes the place of the old one, in the same letter. */
private fun Friendship.renew(request: FriendRequest): Friendship {
    val renewed = copy(friendshipId = request.friendshipId, displayName = request.displayName, isCanceled = false)
    // After a decline, the old expiry stays, and no new letter arrives.
    return if (state == DECLINED) renewed else renewed.copy(expiresAt = request.expiresAt)
}

/** Both users agreed on [request]. The ID that the account sees stays. */
private fun Friendship.agree(request: FriendRequest): Friendship {
    if (request.key == null) {
        return activate(request.friendshipId, checkNotNull(request.senderId), request.displayName)
    }
    return copy(
        friendshipId = request.friendshipId,
        // Two requests crossed. The other instance can know this friendship by the ID of the own request.
        supersededId = friendshipId.takeIf { state == SENT },
        displayName = request.displayName,
        state = CONFIRMING,
        expiresAt = request.expiresAt,
        isCanceled = false,
    )
}

/** Both users of this instance agreed. */
internal fun Friendship.activate(friendshipId: Uuid, friendAccountId: Uuid, displayName: String): Friendship = copy(
    friendshipId = friendshipId,
    friendAccountId = friendAccountId,
    displayName = displayName,
    state = ACTIVE,
    expiresAt = null,
    isCanceled = false,
)

/** The other instance knows the friendship. Of the two IDs that it can have, [friendshipId] is the common one. */
private fun Friendship.activateRemote(friendshipId: Uuid, otherId: Uuid?, displayName: String): Friendship = copy(
    friendshipId = friendshipId,
    supersededId = otherId.takeIf { it != friendshipId },
    displayName = displayName,
    state = ACTIVE,
    expiresAt = null,
)

internal sealed interface ConfirmResult {
    data object NotFound : ConfirmResult
    data object Paused : ConfirmResult

    /** @property id the ID for the answer */
    class Active(val id: Uuid, val rows: List<Friendship>) : ConfirmResult
}

/** The column `ConfirmFriendship`. */
internal fun Records.receiveConfirm(
    id: Uuid,
    superseded: Uuid?,
    key: InstancePublicKey,
    displayName: String,
    now: Instant,
): ConfirmResult {
    if (main == null || !main.matches(id) && superseded?.let(main::matches) != true) return ConfirmResult.NotFound
    if (main.key != key) return if (main.showsPause) ConfirmResult.Paused else ConfirmResult.NotFound
    fun active(commonId: Uuid): ConfirmResult.Active {
        val otherId = if (commonId == id) superseded else id
        // The confirmed request of the other user can also be the waiting one.
        val answered = waiting?.takeIf { it.key == key && (it.friendshipId == id || it.friendshipId == superseded) }?.end(now)
        return ConfirmResult.Active(commonId, listOfNotNull(answered, main.activateRemote(commonId, otherId, displayName)))
    }
    return when (main.state) {
        SENT -> active(main.friendshipId)
        ACTIVE -> ConfirmResult.Active(main.friendshipId, emptyList())
        CONFIRMING -> {
            val isCrossed = main.supersededId != null && superseded != null &&
                setOf(id, superseded) == setOf(main.friendshipId, main.supersededId)
            if (isCrossed) active(smaller(id, superseded)) else ConfirmResult.NotFound
        }

        RECEIVED, DECLINED -> ConfirmResult.NotFound
        ENDED -> error("An ended record isn't live")
    }
}

private fun smaller(first: Uuid, second: Uuid): Uuid =
    if (java.util.Arrays.compareUnsigned(first.toByteArray(), second.toByteArray()) < 0) first else second

/**
 * The own user sent the request or is a friend. So the answer "paused" shows the other instance nothing new. In all other
 * states, it shows that the user exists (P-046).
 */
private val Friendship.showsPause: Boolean get() = state == SENT || state == ACTIVE

internal sealed interface EndResult {
    /** No record has the ID. */
    data object Unknown : EndResult
    data object Paused : EndResult
    class Done(val rows: List<Friendship>) : EndResult
}

/** The column `EndFriendship`. */
internal fun Records.receiveEnd(id: Uuid, key: InstancePublicKey, now: Instant): EndResult {
    if (waiting != null && waiting.friendshipId == id) {
        return EndResult.Done(if (waiting.key == key) listOf(waiting.receiveEnd(now)) else emptyList())
    }
    if (main == null || !main.matches(id)) return EndResult.Unknown
    if (main.key != key) return if (main.showsPause) EndResult.Paused else EndResult.Done(emptyList())
    val rows = listOf(main.receiveEnd(now))
    return EndResult.Done(if (main.state == DECLINED) rows else rows + promoted())
}

/**
 * The rows to store for the message `EndFriendship`. Their number is always the same, so an end for a user without a record does the same
 * work as one that changes something (P-046).
 */
internal fun EndResult.rowsToStore(accountId: Uuid, from: FriendAddress, key: InstancePublicKey, now: Instant): List<Friendship> {
    val rows = if (this is EndResult.Done) rows else emptyList()
    return rows + List(MAX_ROWS_OF_END - rows.size) {
        Friendship(
            id = Uuid.random(),
            friendshipId = Uuid.random(),
            accountId = accountId,
            friend = from,
            friendAccountId = null,
            displayName = null,
            state = ENDED,
            isOwnRequest = false,
            startedAt = now,
            expiresAt = null,
            key = key,
        ).asFiller(now)
    }
}

/** The ended record and the request that takes its place. */
private const val MAX_ROWS_OF_END = 2

/** The other user ended the friendship or canceled the request. */
internal fun Friendship.receiveEnd(now: Instant): Friendship = when (state) {
    ENDED -> this
    // It keeps later requests quiet until it expires.
    DECLINED -> copy(isCanceled = true)
    SENT, RECEIVED, CONFIRMING, ACTIVE -> end(now)
}

/** The waiting request takes the place of the ended record. */
private fun Records.promoted(): List<Friendship> = listOfNotNull(waiting?.copy(isWaiting = false))

internal sealed interface ReadResult {
    data object NotFriends : ReadResult
    data object Paused : ReadResult
    class Allowed(val record: Friendship) : ReadResult
}

/** @property rows the record can become ACTIVE also when the read isn't allowed */
internal class ReceivedRead(val result: ReadResult, val rows: List<Friendship> = emptyList())

/**
 * The column "Valid read". The state comes before the key and the pause.
 *
 * @param isPaused the administrator pauses the contact, or the domain has another key now
 */
internal fun Records.receiveRead(id: Uuid, key: InstancePublicKey, isPaused: Boolean): ReceivedRead {
    val record = main?.takeIf { it.matches(id) } ?: return ReceivedRead(ReadResult.NotFriends)
    val active = when {
        record.state == ACTIVE -> record
        // The other instance knows the friendship, but its answer got lost.
        record.state == CONFIRMING && record.key == key -> {
            val otherId = if (id == record.friendshipId) record.supersededId else record.friendshipId
            record.activateRemote(id, otherId, checkNotNull(record.displayName))
        }

        else -> return ReceivedRead(ReadResult.NotFriends)
    }
    val rows = listOf(active).filter { it != record }
    return ReceivedRead(if (active.key != key || isPaused) ReadResult.Paused else ReadResult.Allowed(active), rows)
}

/**
 * The signed answer to the own `ConfirmFriendship` with [id] and [superseded].
 *
 * @param commonId the ID in the answer, or `null` for NOT_FOUND
 */
internal fun Records.receiveConfirmAnswer(id: Uuid, superseded: Uuid?, commonId: Uuid?, now: Instant): List<Friendship> {
    // An answer about an older friendship changes nothing.
    if (main == null || main.state != CONFIRMING && main.state != ACTIVE || !main.matches(id)) return emptyList()
    if (commonId == null) return listOf(main.end(now)) + promoted()
    if (commonId != id && commonId != superseded || !main.matches(commonId)) return emptyList()
    val otherId = if (commonId == main.friendshipId) main.supersededId else main.friendshipId
    return listOf(main.activateRemote(commonId, otherId, checkNotNull(main.displayName)))
}

/**
 * The key in the invite link isn't in the document of the other instance, so the own request with [id] never leaves (P-058). For all
 * messages, the record is ENDED. Only its user still sees it.
 *
 * @return nothing when the users agreed in another way already
 */
internal fun Records.endForInvalidInvite(id: Uuid, now: Instant): List<Friendship> {
    if (main?.state != SENT || main.friendshipId != id) return emptyList()
    return listOf(main.end(now).copy(hasInvalidInvite = true)) + promoted()
}

/**
 * The own user sends a new request, which becomes [Records.main]. A received request stays as a letter next to it: the user has an invite link
 * with another key than the one of the letter.
 */
internal fun Records.makePlaceForRequest(now: Instant): List<Friendship> = when {
    main?.state == RECEIVED && waiting?.state != RECEIVED -> listOfNotNull(waiting?.end(now), main.copy(isWaiting = true))
    else -> listOfNotNull(main?.end(now))
}

/**
 * The user accepts a request of another instance.
 *
 * @param request [Records.main] or [Records.waiting]
 * @param key the current key of the other instance. The user confirmed it when it isn't the key of the request.
 */
internal fun Records.accept(request: Friendship, key: InstancePublicKey?, now: Instant): List<Friendship> {
    check(request.isOpenRequest)
    val accepted = request.copy(
        state = CONFIRMING,
        expiresAt = now + FriendLimits.REQUEST_LIFETIME,
        key = key,
        isWaiting = false,
    )
    if (request.id != waiting?.id) return listOf(accepted)
    checkNotNull(main)
    // The ID of an own request stays. After an ACTIVE friendship, the account gets a new friend.
    if (main.state == SENT) {
        return listOf(
            waiting.end(now).copy(friendshipId = Uuid.random()),
            accepted.copy(id = main.id, isOwnRequest = true, startedAt = main.startedAt),
        )
    }
    return listOf(main.end(now), accepted)
}

/** The user of the record puts the letter away. */
internal fun Friendship.decline(): Friendship {
    check(state == RECEIVED)
    return copy(state = DECLINED)
}

/** The user ends the main record. A request that waits stays. */
internal fun Records.endMain(now: Instant): List<Friendship> = listOf(checkNotNull(main).end(now)) + promoted()

/** The user of the record ends it, or it expires. */
internal fun Friendship.end(now: Instant): Friendship = copy(
    state = ENDED,
    displayName = null,
    expiresAt = null,
    isCanceled = false,
    endedAt = now,
    isWaiting = false,
    mark = null,
)

/** The other instance must hear about the end of the record. The sender of a waiting request learns nothing. */
internal val Friendship.needsEndMessage: Boolean get() = state == SENT || state == CONFIRMING || state == ACTIVE

/** The user can accept the request. After a cancel, the request doesn't exist any more. */
internal val Friendship.isOpenRequest: Boolean get() = state == RECEIVED || state == DECLINED && !isCanceled

/** The current key of the instance of [this] record isn't the key of the record. */
internal fun Friendship.isPausedByKey(current: InstancePublicKey?): Boolean = key != null && current != null && key != current
