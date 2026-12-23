package io.github.mr3zee.artlibrary.gateway.friends

import com.google.protobuf.kotlin.toInstant
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.friends.Friend
import io.github.mr3zee.artlibrary.api.friends.FriendBlock
import io.github.mr3zee.artlibrary.api.friends.FriendCondition
import io.github.mr3zee.artlibrary.api.friends.FriendInvite
import io.github.mr3zee.artlibrary.api.friends.Friends
import io.github.mr3zee.artlibrary.api.friends.InviteState
import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.Letter
import io.github.mr3zee.artlibrary.api.friends.LetterKind
import io.github.mr3zee.artlibrary.api.friends.NewLock
import io.github.mr3zee.artlibrary.api.friends.OwnInvite
import io.github.mr3zee.artlibrary.api.friends.SentRequest
import io.github.mr3zee.artlibrary.api.friends.SentRequestState
import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.domain.InviteLink
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.isInviteCode
import io.github.mr3zee.artlibrary.domain.validateInstanceDomain
import io.github.mr3zee.artlibrary.friends.v1.Address
import io.github.mr3zee.artlibrary.friends.v1.Block
import io.github.mr3zee.artlibrary.friends.v1.BlockTarget
import io.github.mr3zee.artlibrary.friends.v1.CreateInviteResponse
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.github.mr3zee.artlibrary.gateway.ApiException
import io.github.mr3zee.artlibrary.gateway.badRequest
import io.ktor.http.HttpStatusCode
import io.github.mr3zee.artlibrary.api.friends.BlockTarget as ApiBlockTarget
import io.github.mr3zee.artlibrary.friends.v1.Friend as ProtoFriend
import io.github.mr3zee.artlibrary.friends.v1.FriendCondition as ProtoFriendCondition
import io.github.mr3zee.artlibrary.friends.v1.Friends as ProtoFriends
import io.github.mr3zee.artlibrary.friends.v1.Invite as ProtoInvite
import io.github.mr3zee.artlibrary.friends.v1.InviteState as ProtoInviteState
import io.github.mr3zee.artlibrary.friends.v1.InviteTicket as ProtoInviteTicket
import io.github.mr3zee.artlibrary.friends.v1.Letter as ProtoLetter
import io.github.mr3zee.artlibrary.friends.v1.LetterKind as ProtoLetterKind
import io.github.mr3zee.artlibrary.friends.v1.NewLock as ProtoNewLock
import io.github.mr3zee.artlibrary.friends.v1.SentRequest as ProtoSentRequest
import io.github.mr3zee.artlibrary.friends.v1.SentRequestState as ProtoSentRequestState

internal fun ProtoFriends.toApi() = Friends(
    ownAddress = ownAddress.toDomain().toString(),
    otherInstancesAllowed = otherInstancesAllowed,
    friends = friends.map { it.toApi() },
    sentRequests = sentRequests.map { it.toApi() },
    letters = letters.map { it.toApi() },
    blocks = blocks.map { it.toApi() },
    invites = invites.map { it.toApi() },
)

private fun Address.toDomain() = FriendAddress(userName, if (presence.hasDomain) domain else null)

private fun ProtoFriend.toApi() = Friend(
    id = id,
    address = address.toDomain().toString(),
    displayName = displayName,
    condition = condition.toApi(),
    newLock = if (presence.hasNewLock) newLock.toApi() else null,
)

private fun ProtoFriendCondition.toApi(): FriendCondition = when (this) {
    ProtoFriendCondition.NEW_LOCK -> FriendCondition.NEW_LOCK
    ProtoFriendCondition.PAUSED -> FriendCondition.PAUSED
    ProtoFriendCondition.WAITING -> FriendCondition.WAITING
    ProtoFriendCondition.NOT_AVAILABLE -> FriendCondition.NOT_AVAILABLE
    ProtoFriendCondition.OPEN -> FriendCondition.OPEN
    ProtoFriendCondition.UNSPECIFIED, is ProtoFriendCondition.UNRECOGNIZED -> error("The federation service returned the condition $this.")
}

private fun ProtoNewLock.toApi() = NewLock(knownKeyId, offeredKeyId)

private fun ProtoSentRequest.toApi() = SentRequest(
    id = id,
    address = address.toDomain().toString(),
    sentAt = sentAt.toInstant(),
    expiresAt = expiresAt.toInstant(),
    newLock = if (presence.hasNewLock) newLock.toApi() else null,
    state = state.toApi(),
)

private fun ProtoSentRequestState.toApi(): SentRequestState = when (this) {
    ProtoSentRequestState.SENT -> SentRequestState.SENT
    ProtoSentRequestState.INVITE_NOT_VALID -> SentRequestState.INVITE_NOT_VALID
    ProtoSentRequestState.UNSPECIFIED, is ProtoSentRequestState.UNRECOGNIZED ->
        error("The federation service returned the state $this of a sent request.")
}

private fun ProtoInvite.toApi() = OwnInvite(
    id = id,
    createdAt = createdAt.toInstant(),
    expiresAt = expiresAt.toInstant(),
    hint = if (presence.hasHint) hint else null,
    state = when (val state = state) {
        ProtoInviteState.OPEN -> InviteState.OPEN
        ProtoInviteState.USED -> InviteState.USED
        ProtoInviteState.UNSPECIFIED, is ProtoInviteState.UNRECOGNIZED -> error("The federation service returned the invite state $state.")
    },
)

private fun ProtoLetter.toApi() = Letter(
    id = id,
    kind = kind.toApi(),
    address = address.toDomain().toString(),
    displayName = displayName,
    receivedAt = receivedAt.toInstant(),
    newLock = if (presence.hasNewLock) newLock.toApi() else null,
)

private fun ProtoLetterKind.toApi(): LetterKind = when (this) {
    ProtoLetterKind.FRIEND_REQUEST -> LetterKind.FRIEND_REQUEST
    ProtoLetterKind.ASKS_AGAIN -> LetterKind.ASKS_AGAIN
    ProtoLetterKind.INVITE_USED -> LetterKind.INVITE_USED
    ProtoLetterKind.UNSPECIFIED, is ProtoLetterKind.UNRECOGNIZED -> error("The federation service returned the letter $this.")
}

private fun Block.toApi() = FriendBlock(
    id = id,
    target = when (val kind = target.kind) {
        is BlockTarget.Kind.Address -> ApiBlockTarget.Address(kind.value.toDomain().toString())
        is BlockTarget.Kind.Domain -> ApiBlockTarget.Domain(kind.value)
        null -> error("The federation service returned a block without a target.")
    },
)

/** @param publicUrl the start of the link when the instance has no domain */
internal fun CreateInviteResponse.toApi(publicUrl: String): FriendInvite {
    val link = InviteLink(maker.toDomain(), ticket.code, if (ticket.presence.hasKeyId) ticket.keyId else null)
    return FriendInvite(inviteId, link.toText(publicUrl), expiresAt.toInstant())
}

/** Trims and checks an address that the user typed. */
internal fun parseAddress(text: String): Address {
    val address = FriendAddress.parse(text).orInvalidAddress()
    return Address {
        userName = address.userName
        address.domain?.let { domain = it }
    }
}

internal fun InviteTicket.toProto(): ProtoInviteTicket {
    val ticket = this
    if (!isInviteCode(ticket.code) || ticket.keyId?.let(::isInviteCode) == false) badRequest("The invite link isn't complete.")
    return ProtoInviteTicket {
        code = ticket.code
        ticket.keyId?.let { keyId = it }
    }
}

internal fun ApiBlockTarget.toProto(): BlockTarget {
    val protoKind = when (this) {
        is ApiBlockTarget.Address -> BlockTarget.Kind.Address(parseAddress(address))
        is ApiBlockTarget.Domain -> BlockTarget.Kind.Domain(validateInstanceDomain(domain.trim()).orInvalidAddress())
    }
    return BlockTarget { kind = protoKind }
}

private fun <T : Any> Validation<T>.orInvalidAddress(): T = when (this) {
    is Validation.Valid -> value
    is Validation.Invalid -> throw ApiException(HttpStatusCode.BadRequest, ApiErrorCode.INVALID_ADDRESS, message)
}
