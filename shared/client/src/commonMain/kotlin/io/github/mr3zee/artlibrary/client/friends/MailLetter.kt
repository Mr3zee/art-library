package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.friends.Friends
import io.github.mr3zee.artlibrary.api.friends.Letter
import io.github.mr3zee.artlibrary.api.friends.LetterKind
import io.github.mr3zee.artlibrary.api.friends.SentRequest
import io.github.mr3zee.artlibrary.api.friends.SentRequestState
import kotlin.time.Instant
import io.github.mr3zee.artlibrary.api.friends.NewLock as LockChange

/**
 * One letter of the mail. The names come from other users, so always show the complete address with them (T-101). No letter tells the end of a
 * friendship, a decline, or a block.
 */
sealed interface MailLetter {
    /** Different for each letter. A lock that changes again is a new letter. */
    val id: String

    /** The time of its cause, from the server. So the order of the letters is the same after each reload. `null` only for [FriendsExist]. */
    val receivedAt: Instant?

    /**
     * A person asks to be a friend.
     *
     * @property newLock the account knows the address with another key. To accept, the user confirms the new one.
     * @property isFriendAlready a friend with this address exists. It can be another person now. An acceptance ends the old friendship.
     * @property hasUnconfirmedInvite the user wrote to this address with an invite link, and its key isn't confirmed yet. So this letter can be from
     *   another person (P-092).
     */
    data class Request(
        override val id: String,
        val address: String,
        val displayName: String,
        override val receivedAt: Instant,
        val newLock: LockChange?,
        val isFriendAlready: Boolean,
        val hasUnconfirmedInvite: Boolean,
    ) : MailLetter

    /** A person used an invite link of the user. @property friendId `null`: the friend isn't there any more */
    data class InviteUsed(
        override val id: String,
        val address: String,
        val displayName: String,
        override val receivedAt: Instant,
        val friendId: String?,
    ) : MailLetter

    /**
     * The key of the other instance changed without a proof (P-053). It stays until the user decides.
     *
     * @property targetId the friend or the sent request
     * @property displayName `null` for a sent request
     */
    data class NewLock(
        val targetId: String,
        val address: String,
        val displayName: String?,
        val lock: LockChange,
        override val receivedAt: Instant,
    ) : MailLetter {
        override val id: String get() = "lock-$targetId-${lock.offeredKeyId}"
        val isFriend: Boolean get() = displayName != null
    }

    /**
     * The key in an invite link was wrong in two checks, so nothing was sent (P-058, P-093). Only the server decides it.
     */
    data class InviteNotValid(val requestId: String, val address: String, override val receivedAt: Instant) : MailLetter {
        override val id: String get() = "invite-$requestId"
    }

    /**
     * The first letter about friends in an account from an older version. The server has no time for it. It is always the oldest letter, because the
     * account got it before it could have a friend.
     */
    data object FriendsExist : MailLetter {
        override val id: String get() = "friends-exist"
        override val receivedAt: Instant? get() = null
    }

    /** Somebody set a new password with a link from an administrator (P-079). */
    data class PasswordLinkUsed(override val receivedAt: Instant) : MailLetter {
        override val id: String get() = "password-link-$receivedAt"
    }

    /** The key of the instance needs the administrator. Only an administrator gets it, and it stays until the cause is gone. */
    data class InstanceKey(val isBackupMissing: Boolean, val isRejected: Boolean, override val receivedAt: Instant) : MailLetter {
        override val id: String get() = "instance-key-$isBackupMissing-$isRejected"
    }

    /** A kind from a newer server. The user can only put it away. */
    data class Other(
        override val id: String,
        val address: String,
        val displayName: String,
        override val receivedAt: Instant,
    ) : MailLetter

    /** False: the letter stays until the user or an administrator solves its cause. A request has "accept" and "decline". */
    val canPutAway: Boolean get() = this !is Request && this !is NewLock && this !is InstanceKey
}

/** The requests that wait for an answer of the user, the oldest first. */
internal fun Friends.requests(): List<MailLetter.Request> = letters.mapNotNull { toMail(it) as? MailLetter.Request }

/** All letters that come from the friends, without an order. */
internal fun Friends.mail(): List<MailLetter> = letters.map(::toMail) +
    friends.mapNotNull { friend -> friend.newLock?.let { MailLetter.NewLock(friend.id, friend.address, friend.displayName.ifBlank { friend.address }, it, it.changedAt) } } +
    sentRequests.mapNotNull(::mailAbout)

private fun mailAbout(request: SentRequest): MailLetter? {
    val lock = request.newLock
    return when {
        request.state == SentRequestState.INVITE_NOT_VALID -> MailLetter.InviteNotValid(request.id, request.address, request.endedAt ?: request.sentAt)
        // The key can be older than the request.
        lock != null -> MailLetter.NewLock(request.id, request.address, displayName = null, lock, maxOf(lock.changedAt, request.sentAt))
        else -> null
    }
}

private fun Friends.toMail(letter: Letter): MailLetter = with(letter) {
    val name = displayName.ifBlank { address }
    when (kind) {
        LetterKind.UNKNOWN -> MailLetter.Other(id, address, name, receivedAt)
        LetterKind.INVITE_USED -> MailLetter.InviteUsed(id, address, name, receivedAt, friends.find { it.address == address }?.id)
        LetterKind.FRIEND_REQUEST, LetterKind.ASKS_AGAIN -> MailLetter.Request(
            id, address, name, receivedAt, newLock,
            isFriendAlready = kind == LetterKind.ASKS_AGAIN,
            // Two normal requests make a friendship at once. So a sent request beside a letter has a link without a confirmed key.
            hasUnconfirmedInvite = sentRequests.any { it.address == address && it.state != SentRequestState.INVITE_NOT_VALID },
        )
    }
}
