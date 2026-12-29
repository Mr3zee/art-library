package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.admin.ManagedAccountList
import io.github.mr3zee.artlibrary.api.admin.NewPasswordLink
import io.github.mr3zee.artlibrary.api.admin.OpenInviteList
import io.github.mr3zee.artlibrary.api.admin.SeenAccountsRequest
import io.github.mr3zee.artlibrary.api.admin.SetAccountStateRequest
import io.github.mr3zee.artlibrary.api.admin.SetRegistrationModeRequest
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.client.GatewayHttp
import io.github.mr3zee.artlibrary.client.jsonBody
import io.github.mr3zee.artlibrary.client.pathPart
import kotlin.time.Instant

internal class HttpAccountAdminApi(private val http: GatewayHttp) : AccountAdminApi {
    override suspend fun getAccounts(): ManagedAccountList = http.get(PATH)

    override suspend fun markSeen(listedAt: Instant): ManagedAccountList =
        http.put("$PATH/seen") { jsonBody(SeenAccountsRequest(listedAt)) }

    override suspend fun setState(accountId: String, state: AccountState): ManagedAccountList =
        http.put("${path(accountId)}/state") { jsonBody(SetAccountStateRequest(state)) }

    override suspend fun delete(accountId: String): ManagedAccountList = http.delete(path(accountId))

    override suspend fun createPasswordLink(accountId: String): NewPasswordLink = http.post("${path(accountId)}/password-link")

    override suspend fun cancelPasswordLink(accountId: String): ManagedAccountList = http.delete("${path(accountId)}/password-link")

    override suspend fun getInvites(): OpenInviteList = http.get(INVITES)

    override suspend fun cancelInvite(inviteId: String): OpenInviteList = http.delete("$INVITES/${pathPart(inviteId)}")

    override suspend fun setRegistrationMode(mode: RegistrationMode): InstanceInfo =
        http.put("admin/registration") { jsonBody(SetRegistrationModeRequest(mode)) }

    private fun path(accountId: String) = "$PATH/${pathPart(accountId)}"

    private companion object {
        const val PATH = "admin/accounts"
        const val INVITES = "admin/invites"
    }
}
