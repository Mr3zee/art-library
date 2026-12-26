package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.admin.ManagedAccountList
import io.github.mr3zee.artlibrary.api.admin.NewPasswordLink
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode

/**
 * The accounts of the instance and the registration, for the administrator. Each function fails with [ApiErrorCode.FORBIDDEN] for another account. Each
 * change of an account fails with [ApiErrorCode.CONFLICT] for the own account, and with [ApiErrorCode.NOT_FOUND] for an account that doesn't exist.
 */
interface AccountAdminApi {
    suspend fun getAccounts(): ManagedAccountList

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

    /** Sets who can register, from now on. The accounts and the open invites stay as they are. */
    suspend fun setRegistrationMode(mode: RegistrationMode): InstanceInfo
}
