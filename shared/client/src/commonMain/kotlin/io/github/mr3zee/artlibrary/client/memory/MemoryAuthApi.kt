package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.auth.ChangePasswordRequest
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.Invite
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.client.auth.AuthApi
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.validateDisplayName
import io.github.mr3zee.artlibrary.domain.validatePassword
import io.github.mr3zee.artlibrary.domain.validateUserName
import kotlin.time.Duration.Companion.days

internal class MemoryAuthApi(private val state: MemoryState, private val call: MemoryCalls) : AuthApi {
    override suspend fun instance(): InstanceInfo = call {
        InstanceInfo("Demo library", state.registrationMode, hasAccounts = state.accounts.isNotEmpty())
    }

    override suspend fun register(request: RegisterRequest): Account = call {
        state.failEntry()
        val userName = validateUserName(request.userName).orBadRequest()
        val password = validatePassword(request.password).orBadRequest()
        val displayName = validateDisplayName(request.displayName).orBadRequest()
        val inviteCode = optionalText(request.inviteCode)

        // The first account needs no permission.
        val mode = if (state.accounts.isEmpty()) RegistrationMode.OPEN else state.registrationMode
        if (mode == RegistrationMode.CLOSED) {
            fail(403, ApiErrorCode.REGISTRATION_CLOSED, "This instance doesn't accept new accounts.")
        }
        if (mode == RegistrationMode.INVITE) {
            val expiresAt = inviteCode?.let(state.invites::get)
            if (expiresAt == null || expiresAt <= state.clock.now()) {
                fail(404, ApiErrorCode.INVALID_INVITE, "The invite code isn't valid. Ask for a new code.")
            }
        }
        if (userName in state.accounts) {
            conflict(ApiErrorCode.USER_NAME_TAKEN, "Another account has the user name $userName.")
        }

        if (mode == RegistrationMode.INVITE) state.invites.remove(inviteCode)
        state.createAccount(userName, password, displayName).also { state.signedIn = it }.account
    }

    override suspend fun login(request: LoginRequest): Account = call {
        state.failEntry()
        val account = state.accounts[request.userName]?.takeIf { it.password == request.password }
            ?: fail(401, ApiErrorCode.INVALID_CREDENTIALS, "The user name or the password is wrong.")
        state.signedIn = account
        account.account
    }

    override suspend fun logout() = call { state.signedIn = null }

    override suspend fun me(): Account = call { state.session().account }

    override suspend fun updateProfile(displayName: String): Account = call {
        val session = state.session()
        val name = validateDisplayName(displayName).orBadRequest()
        session.account = session.account.copy(displayName = name)
        session.account
    }

    override suspend fun changePassword(request: ChangePasswordRequest) = call {
        val session = state.session()
        val newPassword = validatePassword(request.newPassword).orBadRequest()
        if (request.currentPassword != session.password) {
            fail(403, ApiErrorCode.WRONG_PASSWORD, "The current password is wrong.")
        }
        session.password = newPassword
    }

    override suspend fun createInvite(): Invite = call {
        if (state.session().account.role != AccountRole.ADMINISTRATOR) {
            fail(403, ApiErrorCode.FORBIDDEN, "Only an administrator can create an invite.")
        }
        val invite = Invite("INVITE${state.nextNumber()}", expiresAt = state.clock.now() + 7.days)
        state.invites[invite.code] = invite.expiresAt
        invite
    }
}
