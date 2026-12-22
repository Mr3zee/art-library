package io.github.mr3zee.artlibrary.client.auth

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.auth.ChangePasswordRequest
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.Invite
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.client.notImplementedInWpc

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
}

internal class HttpAuthApi : AuthApi {
    override suspend fun instance(): InstanceInfo = notImplementedInWpc()
    override suspend fun register(request: RegisterRequest): Account = notImplementedInWpc()
    override suspend fun login(request: LoginRequest): Account = notImplementedInWpc()
    override suspend fun logout(): Unit = notImplementedInWpc()
    override suspend fun me(): Account = notImplementedInWpc()
    override suspend fun updateProfile(displayName: String): Account = notImplementedInWpc()
    override suspend fun changePassword(request: ChangePasswordRequest): Unit = notImplementedInWpc()
    override suspend fun createInvite(): Invite = notImplementedInWpc()
}
