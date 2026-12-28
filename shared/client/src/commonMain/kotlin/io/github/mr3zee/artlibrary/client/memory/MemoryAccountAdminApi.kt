package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.admin.ManagedAccount
import io.github.mr3zee.artlibrary.api.admin.ManagedAccountList
import io.github.mr3zee.artlibrary.api.admin.NewPasswordLink
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.client.admin.AccountAdminApi
import io.github.mr3zee.artlibrary.domain.PasswordLink
import kotlin.random.Random
import kotlin.time.Duration.Companion.hours

/** A deletion is complete at once, so `unfinishedDeletions` is always 0. */
internal class MemoryAccountAdminApi(
    private val state: MemoryState,
    private val friends: MemoryFriends,
    private val call: MemoryCalls,
) : AccountAdminApi {
    private suspend fun <T> administrator(action: (own: MemoryAccount) -> T): T = call {
        val own = state.session()
        if (own.account.role != AccountRole.ADMINISTRATOR) fail(403, ApiErrorCode.FORBIDDEN, "You don't have access.")
        action(own)
    }

    private suspend fun <T> change(accountId: String, action: (MemoryAccount) -> T): T = administrator { own ->
        if (own.account.id == accountId) {
            conflict(ApiErrorCode.CONFLICT, "This is your own account. Another administrator can change it.", ApiErrorReason.OWN_ACCOUNT)
        }
        action(state.accounts.values.find { it.account.id == accountId } ?: notFound("This account doesn't exist."))
    }

    override suspend fun getAccounts(): ManagedAccountList = administrator { list() }

    override suspend fun setState(accountId: String, state: AccountState): ManagedAccountList {
        if (state == AccountState.UNKNOWN) return administrator { badRequest("The state is unknown.") }
        return change(accountId) {
            it.isOff = state == AccountState.OFF
            if (it.isOff) it.passwordLink = null
            list()
        }
    }

    override suspend fun delete(accountId: String): ManagedAccountList = change(accountId) { account ->
        if (!account.isOff) conflict(ApiErrorCode.CONFLICT, "This account isn't off. Turn it off first.", ApiErrorReason.ACCOUNT_IS_ACTIVE)
        friends.deleteAccount(account)
        state.accounts.remove(account.account.userName)
        state.reservedNames += account.account.userName
        state.invites.values.removeAll { it.createdBy == account }
        val used = state.accounts.values.flatMap { it.wings }.flatMap { it.library.items }.map { it.recordId }.toSet()
        state.editions.values.removeAll { it.createdBy == accountId && it.edition.id !in used }
        list()
    }

    override suspend fun createPasswordLink(accountId: String): NewPasswordLink = change(accountId) { account ->
        if (account.isOff) conflict(ApiErrorCode.CONFLICT, "This account is off. Turn it on first.", ApiErrorReason.ACCOUNT_IS_OFF)
        val code = CharArray(43) { CODE_CHARS[Random.nextInt(CODE_CHARS.length)] }.concatToString()
        val expiresAt = state.clock.now().withoutNanos() + 1.hours
        account.passwordLink = code to expiresAt
        NewPasswordLink(PasswordLink(code).toText(PUBLIC_URL), expiresAt)
    }

    override suspend fun cancelPasswordLink(accountId: String): ManagedAccountList = change(accountId) {
        it.passwordLink = null
        list()
    }

    override suspend fun setRegistrationMode(mode: RegistrationMode): InstanceInfo = administrator {
        state.registrationMode = mode
        state.instance()
    }

    private fun list(): ManagedAccountList {
        val now = state.clock.now()
        return ManagedAccountList(
            state.accounts.values.map {
                ManagedAccount(
                    id = it.account.id,
                    userName = it.account.userName,
                    displayName = it.account.displayName,
                    role = it.account.role,
                    state = if (it.isOff) AccountState.OFF else AccountState.ACTIVE,
                    createdAt = it.createdAt,
                    passwordLinkExpiresAt = it.passwordLink?.second?.takeIf { end -> now < end },
                )
            },
        )
    }

    private companion object {
        const val CODE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
    }
}
