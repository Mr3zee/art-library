package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.federation.AccountFederation
import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.api.federation.FederationSettings
import io.github.mr3zee.artlibrary.api.federation.RuleList
import io.github.mr3zee.artlibrary.api.federation.SelfTestReport
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.api.friends.FriendInvite
import io.github.mr3zee.artlibrary.api.friends.Friends
import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.SharingSettings
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.friends.VisitResponse
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.federation.FederationAdminApi

/** Sends no request. The status tells the caller that nothing changed. */
private fun notImplemented(): Nothing =
    throw GatewayException("The HTTP client for friends isn't implemented in F1b.", status = 404)

internal object HttpFriendsApi : FriendsApi {
    override suspend fun getFriends(): Friends = notImplemented()
    override suspend fun sendRequest(address: String, invite: InviteTicket?): Friends = notImplemented()
    override suspend fun cancelRequest(requestId: String): Friends = notImplemented()
    override suspend fun acceptLetter(letterId: String, confirmedKeyId: String?): Friends = notImplemented()
    override suspend fun declineLetter(letterId: String): Friends = notImplemented()
    override suspend fun removeFriend(friendId: String): Friends = notImplemented()
    override suspend fun confirmNewLock(id: String, confirmedKeyId: String): Friends = notImplemented()
    override suspend fun createInvite(): FriendInvite = notImplemented()
    override suspend fun addBlock(target: BlockTarget): Friends = notImplemented()
    override suspend fun removeBlock(blockId: String): Friends = notImplemented()
}

internal object HttpVisitApi : VisitApi {
    override suspend fun visit(friendId: String, knownVersion: String?): VisitResponse = notImplemented()
}

internal object HttpSharingApi : SharingApi {
    override suspend fun getSharing(): SharingSettings = notImplemented()
    override suspend fun setSwitches(switches: SharingSwitches): SharingSettings = notImplemented()
    override suspend fun setHidden(itemId: String, hidden: Boolean): LibraryChange = notImplemented()
}

internal object HttpFederationAdminApi : FederationAdminApi {
    override suspend fun getSettings(): FederationSettings = notImplemented()
    override suspend fun setMode(mode: FederationMode): FederationSettings = notImplemented()
    override suspend fun addRule(list: RuleList, pattern: String): FederationSettings = notImplemented()
    override suspend fun removeRule(ruleId: String): FederationSettings = notImplemented()
    override suspend fun getAccounts(): List<AccountFederation> = notImplemented()
    override suspend fun setAccountEnabled(accountId: String, enabled: Boolean): List<AccountFederation> = notImplemented()
    override suspend fun rotateKey(): FederationSettings = notImplemented()
    override suspend fun confirmKeyBackup(keyId: String): FederationSettings = notImplemented()
    override suspend fun runSelfTest(): SelfTestReport = notImplemented()
}
