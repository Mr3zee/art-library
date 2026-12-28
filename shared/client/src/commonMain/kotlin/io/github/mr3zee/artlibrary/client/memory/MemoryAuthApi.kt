package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.auth.ChangeOpenedLettersRequest
import io.github.mr3zee.artlibrary.api.auth.ChangePasswordRequest
import io.github.mr3zee.artlibrary.api.auth.InstanceInfo
import io.github.mr3zee.artlibrary.api.auth.Invite
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.OpenedLetters
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.auth.UsePasswordLinkRequest
import io.github.mr3zee.artlibrary.client.auth.AuthApi
import io.github.mr3zee.artlibrary.domain.LetterLimits
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.validateDisplayName
import io.github.mr3zee.artlibrary.domain.validateLetterIds
import io.github.mr3zee.artlibrary.domain.validatePassword
import io.github.mr3zee.artlibrary.domain.validateUserName
import kotlin.time.Duration.Companion.days

internal class MemoryAuthApi(private val state: MemoryState, private val call: MemoryCalls) : AuthApi {
    override suspend fun instance(): InstanceInfo = call { state.instance() }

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
            val invite = inviteCode?.let(state.invites::get)
            if (invite == null || invite.createdBy.isOff || invite.expiresAt <= state.clock.now()) {
                fail(404, ApiErrorCode.INVALID_INVITE, "The invite code isn't valid. Ask for a new code.")
            }
        }
        if (userName in state.accounts || userName in state.reservedNames) {
            conflict(ApiErrorCode.USER_NAME_TAKEN, "Another account has the user name $userName.")
        }

        if (mode == RegistrationMode.INVITE) state.invites.remove(inviteCode)
        state.createAccount(userName, password, displayName).also { state.signedIn = it }.account
    }

    override suspend fun login(request: LoginRequest): Account = call {
        state.failEntry()
        val account = state.accounts[request.userName]?.takeIf { it.password == request.password && !it.isOff }
            ?: fail(401, ApiErrorCode.INVALID_CREDENTIALS, "The user name or the password is wrong.")
        state.signedIn = account
        account.account
    }

    override suspend fun logout() = call {
        state.signedIn?.failIfAsked()
        state.signedIn = null
    }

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
        session.passwordLink = null
    }

    override suspend fun createInvite(): Invite = call {
        val session = state.session()
        if (session.account.role != AccountRole.ADMINISTRATOR) {
            fail(403, ApiErrorCode.FORBIDDEN, "Only an administrator can create an invite.")
        }
        val number = state.nextNumber()
        val invite = Invite("INVITE$number", expiresAt = state.clock.now() + 7.days)
        state.invites[invite.code] = StoredInvite("invite-$number", session, invite.expiresAt)
        invite
    }

    override suspend fun usePasswordLink(request: UsePasswordLinkRequest) = call {
        val newPassword = validatePassword(request.newPassword).orBadRequest()
        val now = state.clock.now()
        val account = state.accounts.values.find { it.passwordLink?.first == request.code }
            ?.takeIf { now < checkNotNull(it.passwordLink).second }
            ?: fail(404, ApiErrorCode.INVALID_PASSWORD_LINK, "This link isn't valid any more. Ask your administrator for a new one.")
        account.passwordLink = null
        account.password = newPassword
        val usedAt = now.withoutNanos()
        account.account = account.account.copy(passwordLinkUsedAt = usedAt, lastPasswordLinkUseAt = usedAt)
        if (state.signedIn == account) state.signedIn = null
    }

    override suspend fun removePasswordLetter(): Account = call {
        val session = state.session()
        session.account = session.account.copy(passwordLinkUsedAt = null)
        session.account
    }

    override suspend fun openedLetters(): OpenedLetters = call { state.session().newestLetters() }

    override suspend fun changeOpenedLetters(request: ChangeOpenedLettersRequest): OpenedLetters = call {
        val session = state.session()
        validateLetterIds(request.opened + request.gone).orBadRequest()
        session.openedLetters += (request.opened.toSet() - session.openedLetters).sortedDescending()
        session.openedLetters -= request.gone.toSet()
        session.openedLetters -= session.openedLetters.toList().dropLast(LetterLimits.MAX_OPENED).toSet()
        session.newestLetters()
    }

    private fun MemoryAccount.newestLetters() = OpenedLetters(openedLetters.reversed())
}
