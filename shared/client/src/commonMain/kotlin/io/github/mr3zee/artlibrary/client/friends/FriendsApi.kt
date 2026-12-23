package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.api.friends.FriendInvite
import io.github.mr3zee.artlibrary.api.friends.Friends
import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.OwnInvite
import io.github.mr3zee.artlibrary.api.friends.SentRequestState
import io.github.mr3zee.artlibrary.domain.FriendLimits
import io.github.mr3zee.artlibrary.domain.InviteLink

/**
 * The address book and the letters of the signed-in account. Each change returns the complete new [Friends].
 *
 * The sender of a request learns nothing when it has no success (P-046). No function reports an unknown user, a
 * decline, a block by the other user, or a wrong invite code.
 */
interface FriendsApi {
    suspend fun getFriends(): Friends

    /**
     * Sends a friend request. When the other user already sent one, or the account declined one, it accepts that request.
     * A second request to the same address changes nothing. With an [invite], it replaces the first one.
     *
     * Fails with [ApiErrorCode.INVALID_ADDRESS], [ApiErrorCode.ALREADY_FRIENDS], [ApiErrorCode.ADDRESS_BLOCKED],
     * [ApiErrorCode.FEDERATION_NOT_ALLOWED], [ApiErrorCode.LOCK_CHANGED], or [ApiErrorCode.TOO_MANY_REQUESTS]. All of them
     * come only from the data and the rules of the own side.
     *
     * @param invite the secret part of an [InviteLink]. Show the address of the link to the user first.
     */
    suspend fun sendRequest(address: String, invite: InviteTicket? = null): Friends

    /**
     * Cancels a request, or puts away one with the state [SentRequestState.INVITE_NOT_VALID].
     *
     * Fails with [ApiErrorCode.ALREADY_FRIENDS] when the other user accepted before.
     */
    suspend fun cancelRequest(requestId: String): Friends

    /**
     * Accepts the request in a letter.
     *
     * @param confirmedKeyId the new key ID in the letter, when it has one. [ApiErrorCode.LOCK_CHANGED] means that it isn't
     * the current one.
     */
    suspend fun acceptLetter(letterId: String, confirmedKeyId: String? = null): Friends

    /** Declines the request in a letter. The sender doesn't learn it. A letter without a request only disappears. */
    suspend fun declineLetter(letterId: String): Friends

    /** Ends a friendship. The other user sees no reason. */
    suspend fun removeFriend(friendId: String): Friends

    /**
     * Continues with the new key of the other instance, only for this friend or this sent request.
     *
     * @param confirmedKeyId the new key ID that the user saw. Fails with [ApiErrorCode.LOCK_CHANGED] for another one.
     */
    suspend fun confirmNewLock(id: String, confirmedKeyId: String): Friends

    /** Makes a link for one friendship. At most [FriendLimits.MAX_OPEN_INVITES] links can be open. */
    suspend fun createInvite(): FriendInvite

    /**
     * Stops an open link at once. A person who uses it later gets the same answer as for an unknown link, and the account gets a normal
     * request.
     *
     * Fails with [ApiErrorCode.INVITE_USED] when a person used the link before. The friendship stays. It fails with
     * [ApiErrorCode.NOT_FOUND] for an unknown, revoked, or expired link.
     *
     * @param inviteId the [OwnInvite.id]
     */
    suspend fun revokeInvite(inviteId: String): Friends

    /** Ends each friendship and request with the target. A second block of the same target changes nothing. */
    suspend fun addBlock(target: BlockTarget): Friends

    /** No friendship returns. */
    suspend fun removeBlock(blockId: String): Friends
}
