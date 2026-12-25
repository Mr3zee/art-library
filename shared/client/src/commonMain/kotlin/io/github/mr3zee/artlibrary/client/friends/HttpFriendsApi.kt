package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.friends.AcceptLetterRequest
import io.github.mr3zee.artlibrary.api.friends.AddBlockRequest
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.api.friends.ConfirmLockRequest
import io.github.mr3zee.artlibrary.api.friends.FriendInvite
import io.github.mr3zee.artlibrary.api.friends.Friends
import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.SendFriendRequest
import io.github.mr3zee.artlibrary.api.friends.SetHiddenRequest
import io.github.mr3zee.artlibrary.api.friends.SetWingSharedRequest
import io.github.mr3zee.artlibrary.api.friends.SharingSettings
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.friends.VisitPage
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.client.GatewayHttp
import io.github.mr3zee.artlibrary.client.jsonBody
import io.github.mr3zee.artlibrary.client.pathPart
import io.github.mr3zee.artlibrary.domain.Wing
import io.ktor.client.request.HttpRequestBuilder
import io.ktor.client.request.parameter

internal class HttpFriendsApi(private val http: GatewayHttp) : FriendsApi {
    override suspend fun getFriends(): Friends = http.get("friends")

    override suspend fun sendRequest(address: String, invite: InviteTicket?): Friends =
        http.post("friends/requests") { jsonBody(SendFriendRequest(address, invite)) }

    override suspend fun cancelRequest(requestId: String): Friends = http.delete("friends/requests/${pathPart(requestId)}")

    override suspend fun acceptLetter(letterId: String, confirmedKeyId: String?): Friends =
        http.post("friends/letters/${pathPart(letterId)}/accept") { jsonBody(AcceptLetterRequest(confirmedKeyId)) }

    override suspend fun declineLetter(letterId: String): Friends =
        http.post("friends/letters/${pathPart(letterId)}/decline")

    override suspend fun removeFriend(friendId: String): Friends = http.delete("friends/${pathPart(friendId)}")

    override suspend fun confirmNewLock(id: String, confirmedKeyId: String): Friends =
        http.put("friends/${pathPart(id)}/lock") { jsonBody(ConfirmLockRequest(confirmedKeyId)) }

    override suspend fun createInvite(): FriendInvite = http.post("friends/invites")

    override suspend fun revokeInvite(inviteId: String): Friends = http.delete("friends/invites/${pathPart(inviteId)}")

    override suspend fun addBlock(target: BlockTarget): Friends =
        http.post("friends/blocks") { jsonBody(AddBlockRequest(target)) }

    override suspend fun removeBlock(blockId: String): Friends = http.delete("friends/blocks/${pathPart(blockId)}")
}

internal class HttpVisitApi(private val http: GatewayHttp) : VisitApi {
    override suspend fun firstPage(friendId: String, wing: Wing, knownVersion: String?): VisitPage = visit(friendId, wing) { parameter("version", knownVersion) }

    override suspend fun nextPage(friendId: String, wing: Wing, page: String): VisitPage = visit(friendId, wing) { parameter("page", page) }

    private suspend fun visit(friendId: String, wing: Wing, place: HttpRequestBuilder.() -> Unit): VisitPage =
        http.visit("friends/${pathPart(friendId)}/library") {
            parameter("wing", wing.name)
            place()
        }

    override suspend fun copyCover(friendId: String, itemId: String): RecordCover =
        http.copyCover("friends/${pathPart(friendId)}/items/${pathPart(itemId)}/cover/copy")
}

internal class HttpSharingApi(private val http: GatewayHttp) : SharingApi {
    override suspend fun getSharing(): SharingSettings = http.get("library/sharing")

    override suspend fun setSwitches(switches: SharingSwitches): SharingSettings =
        http.put("library/sharing") { jsonBody(switches) }

    override suspend fun setWingShared(wing: Wing, isShared: Boolean): SharingSettings =
        http.put("library/sharing/wings/$wing") { jsonBody(SetWingSharedRequest(isShared)) }

    override suspend fun removeFriendsLetter(): SharingSettings = http.delete("library/sharing/letter")

    override suspend fun setHidden(itemId: String, hidden: Boolean): LibraryChange =
        http.put("library/items/${pathPart(itemId)}/hidden") { jsonBody(SetHiddenRequest(hidden)) }
}
