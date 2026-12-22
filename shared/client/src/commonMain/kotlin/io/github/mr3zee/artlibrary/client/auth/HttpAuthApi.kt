package io.github.mr3zee.artlibrary.client.auth

import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.auth.ChangePasswordRequest
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.Invite
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.client.notImplementedInWpc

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
