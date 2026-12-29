package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.admin.ManagedAccountList
import io.github.mr3zee.artlibrary.api.admin.NewPasswordLink
import io.github.mr3zee.artlibrary.api.admin.OpenInviteList
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import kotlin.time.Instant

/**
 * The accounts of the instance and the registration, for the administrator. Each function fails with [ApiErrorCode.FORBIDDEN] for another account. Each
 * change of an account fails with [ApiErrorCode.CONFLICT] for the own account, and with [ApiErrorCode.NOT_FOUND] for an account that doesn't exist.
 */
interface AccountAdminApi {
    suspend fun getAccounts(): ManagedAccountList

    /**
     * The administrator looked at the list of [listedAt]. From now on, only the accounts that came after that time are new for them.
     *
     * @param listedAt the [ManagedAccountList.listedAt] of the list
     */
    suspend fun markSeen(listedAt: Instant): ManagedAccountList

    /** Off ends all sessions of the account and closes its room for the friends. Active opens everything again, except the sessions. */
    suspend fun setState(accountId: String, state: AccountState): ManagedAccountList

    /**
     * Deletes the account with all its data. Nobody can bring it back, and no new account can have its user name. Fails with
     * [ApiErrorCode.CONFLICT] for an account that isn't off.
     */
    suspend fun delete(accountId: String): ManagedAccountList

    /** Makes a link that sets a new password one time. It replaces the open link. Fails with [ApiErrorCode.CONFLICT] for an account that is off. */
    suspend fun createPasswordLink(accountId: String): NewPasswordLink

    /** Without an open link, it changes nothing. */
    suspend fun cancelPasswordLink(accountId: String): ManagedAccountList

    /** The invites for new accounts that somebody can still use, of all administrators. It has no code. */
    suspend fun getInvites(): OpenInviteList

    /** From now on, nobody can register with its code. Fails with [ApiErrorCode.NOT_FOUND] for an invite that isn't open any more. */
    suspend fun cancelInvite(inviteId: String): OpenInviteList

    /** Sets who can register, from now on. The accounts and the open invites stay as they are. */
    suspend fun setRegistrationMode(mode: RegistrationMode): InstanceInfo
}
