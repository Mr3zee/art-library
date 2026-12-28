package io.github.mr3zee.artlibrary.client.auth

import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.auth.ChangeOpenedLettersRequest
import io.github.mr3zee.artlibrary.api.auth.ChangePasswordRequest
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.Invite
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.OpenedLetters
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.auth.UpdateProfileRequest
import io.github.mr3zee.artlibrary.api.auth.UsePasswordLinkRequest
import io.github.mr3zee.artlibrary.client.GatewayHttp
import io.github.mr3zee.artlibrary.client.jsonBody

internal class HttpAuthApi(private val http: GatewayHttp) : AuthApi {
    override suspend fun instance(): InstanceInfo = http.get("instance")

    override suspend fun register(request: RegisterRequest): Account = http.post("auth/register") { jsonBody(request) }

    override suspend fun login(request: LoginRequest): Account = http.post("auth/login") { jsonBody(request) }

    override suspend fun logout(): Unit = http.post("auth/logout")

    override suspend fun me(): Account = http.get("auth/me")

    override suspend fun updateProfile(displayName: String): Account =
        http.put("auth/profile") { jsonBody(UpdateProfileRequest(displayName)) }

    override suspend fun changePassword(request: ChangePasswordRequest): Unit =
        http.put("auth/password") { jsonBody(request) }

    override suspend fun createInvite(): Invite = http.post("auth/invites")

    override suspend fun usePasswordLink(request: UsePasswordLinkRequest): Unit =
        http.post("auth/password-link") { jsonBody(request) }

    override suspend fun removePasswordLetter(): Account = http.delete("auth/password-letter")

    override suspend fun openedLetters(): OpenedLetters = http.get("auth/opened-letters")

    override suspend fun changeOpenedLetters(request: ChangeOpenedLettersRequest): OpenedLetters =
        http.post("auth/opened-letters") { jsonBody(request) }
}
