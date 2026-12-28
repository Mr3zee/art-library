package io.github.mr3zee.artlibrary.client.auth

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.auth.ChangeOpenedLettersRequest
import io.github.mr3zee.artlibrary.api.auth.ChangePasswordRequest
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.Invite
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.OpenedLetters
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.auth.UsePasswordLinkRequest

/** Accounts and the session. The browser keeps the session in a cookie, so no function returns a token. */
interface AuthApi {
    /** Works without a session. */
    suspend fun instance(): InstanceInfo

    /** Creates an account and signs in. */
    suspend fun register(request: RegisterRequest): Account

    /** Signs in. A wrong user name or password fails with [ApiErrorCode.INVALID_CREDENTIALS]. */
    suspend fun login(request: LoginRequest): Account

    /** Signs out. Works without a session. */
    suspend fun logout()

    /** Returns the account of the session. Without a session, it fails with [ApiErrorCode.UNAUTHENTICATED]. */
    suspend fun me(): Account

    suspend fun updateProfile(displayName: String): Account

    /** Changes the password and ends all other sessions of the account. */
    suspend fun changePassword(request: ChangePasswordRequest)

    /** Only an administrator can create an invite. */
    suspend fun createInvite(): Invite

    /**
     * Sets a new password with a link from an administrator, and ends all sessions of its account. Works without a session, and starts
     * none. Fails with [ApiErrorCode.INVALID_PASSWORD_LINK] for each link that has no effect.
     */
    suspend fun usePasswordLink(request: UsePasswordLinkRequest)

    /** Ends [Account.passwordLinkUsedAt]. A second call changes nothing. */
    suspend fun removePasswordLetter(): Account

    /** Returns the letters that the reader opened, on each device. */
    suspend fun openedLetters(): OpenedLetters

    /** Returns the new list. A second call with the same request changes nothing. */
    suspend fun changeOpenedLetters(request: ChangeOpenedLettersRequest): OpenedLetters
}
