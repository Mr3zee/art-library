package io.github.mr3zee.artlibrary.federation.grpc

import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.domain.FriendLimits
import io.github.mr3zee.artlibrary.federation.friends.Block
import io.github.mr3zee.artlibrary.federation.friends.Friend
import io.github.mr3zee.artlibrary.federation.friends.FriendCondition
import io.github.mr3zee.artlibrary.federation.friends.Friends
import io.github.mr3zee.artlibrary.federation.friends.FriendsView
import io.github.mr3zee.artlibrary.federation.friends.NewLock
import io.github.mr3zee.artlibrary.federation.friends.SentRequest
import io.github.mr3zee.artlibrary.federation.friends.Invite
import io.github.mr3zee.artlibrary.federation.friends.InviteTicket
import io.github.mr3zee.artlibrary.federation.friends.Letter
import io.github.mr3zee.artlibrary.federation.friends.LetterKind
import io.github.mr3zee.artlibrary.federation.invalid
import io.github.mr3zee.artlibrary.friends.v1.AcceptLetterRequest
import io.github.mr3zee.artlibrary.friends.v1.AcceptLetterResponse
import io.github.mr3zee.artlibrary.friends.v1.AddBlockRequest
import io.github.mr3zee.artlibrary.friends.v1.AddBlockResponse
import io.github.mr3zee.artlibrary.friends.v1.Address
import io.github.mr3zee.artlibrary.friends.v1.BlockTarget
import io.github.mr3zee.artlibrary.friends.v1.CancelRequestRequest
import io.github.mr3zee.artlibrary.friends.v1.CancelRequestResponse
import io.github.mr3zee.artlibrary.friends.v1.ConfirmNewLockRequest
import io.github.mr3zee.artlibrary.friends.v1.ConfirmNewLockResponse
import io.github.mr3zee.artlibrary.friends.v1.CreateInviteRequest
import io.github.mr3zee.artlibrary.friends.v1.CreateInviteResponse
import io.github.mr3zee.artlibrary.friends.v1.DeclineLetterRequest
import io.github.mr3zee.artlibrary.friends.v1.DeclineLetterResponse
import io.github.mr3zee.artlibrary.friends.v1.FriendsService
import io.github.mr3zee.artlibrary.friends.v1.GetFriendsRequest
import io.github.mr3zee.artlibrary.friends.v1.GetFriendsResponse
import io.github.mr3zee.artlibrary.friends.v1.InviteState
import io.github.mr3zee.artlibrary.friends.v1.RemoveBlockRequest
import io.github.mr3zee.artlibrary.friends.v1.RemoveBlockResponse
import io.github.mr3zee.artlibrary.friends.v1.RemoveFriendRequest
import io.github.mr3zee.artlibrary.friends.v1.RemoveFriendResponse
import io.github.mr3zee.artlibrary.friends.v1.RevokeInviteRequest
import io.github.mr3zee.artlibrary.friends.v1.RevokeInviteResponse
import io.github.mr3zee.artlibrary.friends.v1.SendRequestRequest
import io.github.mr3zee.artlibrary.friends.v1.SendRequestResponse
import io.github.mr3zee.artlibrary.friends.v1.SentRequestState
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.github.mr3zee.artlibrary.friends.v1.Block as ProtoBlock
import io.github.mr3zee.artlibrary.friends.v1.Friend as ProtoFriend
import io.github.mr3zee.artlibrary.friends.v1.FriendCondition as ProtoFriendCondition
import io.github.mr3zee.artlibrary.friends.v1.Friends as ProtoFriends
import io.github.mr3zee.artlibrary.friends.v1.Invite as ProtoInvite
import io.github.mr3zee.artlibrary.friends.v1.InviteTicket as ProtoInviteTicket
import io.github.mr3zee.artlibrary.friends.v1.Letter as ProtoLetter
import io.github.mr3zee.artlibrary.friends.v1.LetterKind as ProtoLetterKind
import io.github.mr3zee.artlibrary.friends.v1.NewLock as ProtoNewLock
import io.github.mr3zee.artlibrary.friends.v1.SentRequest as ProtoSentRequest

/** @param ownDomain `null` when the instance has no domain */
internal class FriendsServiceImpl(private val friends: Friends, private val ownDomain: String?) : FriendsService {
    override suspend fun getFriends(message: GetFriendsRequest): GetFriendsResponse =
        change { friends.get(message.accountId) }.let { GetFriendsResponse { friends = it } }

    override suspend fun sendRequest(message: SendRequestRequest): SendRequestResponse = change {
        if (!message.presence.hasTo) invalid("The request has no address.")
        val invite = if (message.presence.hasInvite) message.invite.toCore() else null
        friends.sendRequest(message.accountId, message.to.toCore(), invite)
    }.let { SendRequestResponse { friends = it } }

    override suspend fun cancelRequest(message: CancelRequestRequest): CancelRequestResponse =
        change { friends.cancelRequest(message.accountId, message.requestId) }.let { CancelRequestResponse { friends = it } }

    override suspend fun acceptLetter(message: AcceptLetterRequest): AcceptLetterResponse = change {
        val keyId = if (message.presence.hasConfirmedKeyId) message.confirmedKeyId else null
        friends.acceptLetter(message.accountId, message.letterId, keyId)
    }.let { AcceptLetterResponse { friends = it } }

    override suspend fun declineLetter(message: DeclineLetterRequest): DeclineLetterResponse =
        change { friends.declineLetter(message.accountId, message.letterId) }.let { DeclineLetterResponse { friends = it } }

    override suspend fun removeFriend(message: RemoveFriendRequest): RemoveFriendResponse =
        change { friends.removeFriend(message.accountId, message.friendId) }.let { RemoveFriendResponse { friends = it } }

    override suspend fun confirmNewLock(message: ConfirmNewLockRequest): ConfirmNewLockResponse =
        change { friends.confirmNewLock(message.accountId, message.id, message.confirmedKeyId) }.let { ConfirmNewLockResponse { friends = it } }

    override suspend fun createInvite(message: CreateInviteRequest): CreateInviteResponse = answer {
        val invite = friends.createInvite(message.accountId)
        CreateInviteResponse {
            maker = FriendAddress(invite.makerUserName, domain = null).toProto()
            ticket = ProtoInviteTicket {
                code = invite.code
                invite.keyId?.let { keyId = it }
            }
            expiresAt = invite.expiresAt.toProto()
            inviteId = invite.id.toString()
        }
    }

    override suspend fun revokeInvite(message: RevokeInviteRequest): RevokeInviteResponse =
        change { friends.revokeInvite(message.accountId, message.inviteId) }.let { RevokeInviteResponse { friends = it } }

    override suspend fun addBlock(message: AddBlockRequest): AddBlockResponse = change {
        when (val target = message.target.kind) {
            is BlockTarget.Kind.Address -> friends.blockAddress(message.accountId, target.value.toCore())
            is BlockTarget.Kind.Domain -> friends.blockDomain(message.accountId, target.value)
            null -> invalid("The block has no target.")
        }
    }.let { AddBlockResponse { friends = it } }

    override suspend fun removeBlock(message: RemoveBlockRequest): RemoveBlockResponse =
        change { friends.removeBlock(message.accountId, message.blockId) }.let { RemoveBlockResponse { friends = it } }

    private suspend fun change(call: suspend () -> FriendsView): ProtoFriends = answer { call().toProto() }

    private fun FriendsView.toProto() = ProtoFriends {
        val view = this@toProto
        ownAddress = FriendAddress(view.ownUserName, domain = null).toProto()
        otherInstancesAllowed = view.otherInstancesAllowed
        friends = view.friends.map { it.toProto() }
        sentRequests = view.sentRequests.map { it.toProto() }
        letters = view.letters.map { it.toProto() }
        blocks = view.blocks.map { it.toProto() }
        invites = view.invites.map { it.toProto() }
    }

    private fun Invite.toProto() = ProtoInvite {
        val invite = this@toProto
        id = invite.id.toString()
        createdAt = invite.createdAt.toProto()
        expiresAt = invite.expiresAt.toProto()
        invite.hint?.let { hint = it }
        state = if (invite.isUsed) InviteState.USED else InviteState.OPEN
    }

    private fun Friend.toProto() = ProtoFriend {
        val friend = this@toProto
        id = friend.record.id.toString()
        address = friend.record.friend.toProto()
        displayName = checkNotNull(friend.record.displayName)
        condition = when (friend.condition) {
            FriendCondition.NEW_LOCK -> ProtoFriendCondition.NEW_LOCK
            FriendCondition.PAUSED -> ProtoFriendCondition.PAUSED
            FriendCondition.WAITING -> ProtoFriendCondition.WAITING
            FriendCondition.NOT_AVAILABLE -> ProtoFriendCondition.NOT_AVAILABLE
            FriendCondition.OPEN -> ProtoFriendCondition.OPEN
        }
        friend.newLock?.let { newLock = it.toProto() }
    }

    private fun SentRequest.toProto() = ProtoSentRequest {
        val request = this@toProto
        id = request.record.id.toString()
        address = request.record.friend.toProto()
        sentAt = request.record.startedAt.toProto()
        expiresAt = (request.record.startedAt + FriendLimits.REQUEST_LIFETIME).toProto()
        state = if (request.record.hasInvalidInvite) SentRequestState.INVITE_NOT_VALID else SentRequestState.SENT
        request.newLock?.let { newLock = it.toProto() }
        if (request.record.hasInvalidInvite) endedAt = checkNotNull(request.record.endedAt).toProto()
    }

    private fun NewLock.toProto() = ProtoNewLock {
        knownKeyId = known
        offeredKeyId = offered
        changedAt = this@toProto.changedAt.toProto()
    }

    private fun Letter.toProto() = ProtoLetter {
        val letter = this@toProto
        id = letter.id.toString()
        kind = when (letter.kind) {
            LetterKind.FRIEND_REQUEST -> ProtoLetterKind.FRIEND_REQUEST
            LetterKind.ASKS_AGAIN -> ProtoLetterKind.ASKS_AGAIN
            LetterKind.INVITE_USED -> ProtoLetterKind.INVITE_USED
        }
        address = letter.from.toProto()
        displayName = letter.displayName
        receivedAt = letter.receivedAt.toProto()
        letter.newLock?.let { newLock = it.toProto() }
    }

    private fun Block.toProto() = ProtoBlock {
        val block = this@toProto
        id = block.id.toString()
        target = BlockTarget {
            val (userName, domain) = block.target
            kind = if (userName == null) BlockTarget.Kind.Domain(checkNotNull(domain))
            else BlockTarget.Kind.Address(FriendAddress(userName, domain).toProto())
        }
    }

    /** The address of a user of this instance has the own domain. */
    private fun FriendAddress.toProto() = Address {
        userName = this@toProto.userName
        (this@toProto.domain ?: ownDomain)?.let { domain = it }
    }

    private fun Address.toCore() = FriendAddress(userName, if (presence.hasDomain) domain else null)

    private fun ProtoInviteTicket.toCore() = InviteTicket(code, if (presence.hasKeyId) keyId else null)
}
