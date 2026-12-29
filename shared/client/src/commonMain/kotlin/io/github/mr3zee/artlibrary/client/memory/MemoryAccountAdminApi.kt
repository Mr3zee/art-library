package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.admin.ManagedAccount
import io.github.mr3zee.artlibrary.api.admin.ManagedAccountList
import io.github.mr3zee.artlibrary.api.admin.NewPasswordLink
import io.github.mr3zee.artlibrary.api.admin.OpenInvite
import io.github.mr3zee.artlibrary.api.admin.OpenInviteList
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.client.admin.AccountAdminApi
import io.github.mr3zee.artlibrary.domain.PasswordLink
import kotlin.random.Random
import kotlin.time.Duration.Companion.hours

/** A deletion is complete at once, so `unfinishedDeletions` is always 0. */import kotlin.time.Instant

internal class MemoryAccountAdminApi(
    private val state: MemoryState,
    private val friends: MemoryFriends,
    private val call: MemoryCalls,
    private val isFailing: () -> Boolean,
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

    override suspend fun getAccounts(): ManagedAccountList = administrator {
        if (isFailing()) fail(503, ApiErrorCode.SERVICE_UNAVAILABLE, "The accounts don't answer.")
        list()
    }

    override suspend fun markSeen(listedAt: Instant): ManagedAccountList = administrator { own ->
        if (listedAt > state.clock.now()) badRequest("The time of the list is in the future.")
        val stored = own.accountsSeenAt
        if (stored == null || listedAt > stored) own.accountsSeenAt = listedAt
        list()
    }

    override suspend fun setState(accountId: String, state: AccountState): ManagedAccountList {
        if (state == AccountState.UNKNOWN) return administrator { badRequest("The state is unknown.") }
        return change(accountId) {
            switch(it, isOff = state == AccountState.OFF)
            list()
        }
    }

    override suspend fun delete(accountId: String): ManagedAccountList = change(accountId) { account ->
        if (!account.isOff) conflict(ApiErrorCode.CONFLICT, "This account isn't off. Turn it off first.", ApiErrorReason.ACCOUNT_IS_ACTIVE)
        remove(account)
        list()
    }

    private fun switch(account: MemoryAccount, isOff: Boolean) {
        account.isOff = isOff
        if (isOff) account.passwordLink = null
    }

    private fun remove(account: MemoryAccount) {
        val accountId = account.account.id
        friends.deleteAccount(account)
        state.accounts.remove(account.account.userName)
        state.reservedNames += account.account.userName
        state.invites.values.removeAll { it.createdBy == account }
        val used = state.accounts.values.flatMap { it.wings }.flatMap { it.library.items }.map { it.recordId }.toSet()
        state.editions.values.removeAll { it.createdBy == accountId && it.edition.id !in used }
    }

    /** Another administrator changes an account, or deletes it with `null`. This session doesn't know it yet. For tests of the UI. */
    fun changeElsewhere(userName: String, to: AccountState?) {
        val account = state.accounts[userName] ?: error("No account has the name $userName.")
        if (to == null) remove(account) else switch(account, isOff = to == AccountState.OFF)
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

    override suspend fun getInvites(): OpenInviteList = administrator {
        if (isFailing()) fail(503, ApiErrorCode.SERVICE_UNAVAILABLE, "The invites don't answer.")
        openInvites()
    }

    override suspend fun cancelInvite(inviteId: String): OpenInviteList = administrator {
        if (openInvites().invites.none { it.id == inviteId }) notFound("This invite isn't open any more.")
        state.invites.values.removeAll { it.id == inviteId }
        openInvites()
    }

    private fun openInvites(): OpenInviteList {
        val now = state.clock.now()
        val open = state.invites.values.filter { now < it.expiresAt }.sortedBy { it.expiresAt }
        return OpenInviteList(open.map { OpenInvite(it.id, it.expiresAt, it.createdBy.account.userName) })
    }

    override suspend fun setRegistrationMode(mode: RegistrationMode): InstanceInfo = administrator {
        state.registrationMode = mode
        state.instance()
    }

    private fun list(): ManagedAccountList {
        val own = state.session()
        val seenAt = own.accountsSeenAt
        val now = state.clock.now()
        return ManagedAccountList(
            listedAt = now,
            accounts = state.accounts.values.map {
                ManagedAccount(
                    id = it.account.id,
                    userName = it.account.userName,
                    displayName = it.account.displayName,
                    role = it.account.role,
                    state = if (it.isOff) AccountState.OFF else AccountState.ACTIVE,
                    createdAt = it.createdAt,
                    passwordLinkExpiresAt = it.passwordLink?.second?.takeIf { end -> now < end },
                    isNew = it != own && (seenAt == null || it.createdAt > seenAt),
                )
            },
        )
    }

    private companion object {
        const val CODE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
    }
}
