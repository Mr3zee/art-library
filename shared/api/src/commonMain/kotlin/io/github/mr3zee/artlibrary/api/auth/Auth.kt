package io.github.mr3zee.artlibrary.api.auth

import kotlinx.serialization.Serializable
import kotlin.time.Instant

/** The response of `GET /api/v1/instance`. */
@Serializable
data class InstanceInfo(
    val name: String,
    val registrationMode: RegistrationMode,
    /** False: the next registration creates the administrator, in every [registrationMode]. */
    val hasAccounts: Boolean,
)

@Serializable
enum class RegistrationMode { OPEN, INVITE, CLOSED }

@Serializable
data class Account(
    val id: String,
    val userName: String,
    val displayName: String,
    val role: AccountRole = AccountRole.MEMBER,
    /**
     * Somebody set the password with a link from an administrator at this time, and the user didn't put the letter about it away. `null`
     * without a letter.
     */
    val passwordLinkUsedAt: Instant? = null,
    /**
     * The last time that somebody set the password with a link from an administrator, or `null`. It stays after the letter, and nobody can
     * clear it.
     */
    val lastPasswordLinkUseAt: Instant? = null,
)

@Serializable
enum class AccountRole { MEMBER, ADMINISTRATOR }

/** The body of `POST /api/v1/auth/register`. */
@Serializable
data class RegisterRequest(
    val userName: String,
    val password: String,
    val displayName: String,
    /** Required when the registration mode is [RegistrationMode.INVITE] and the instance has accounts. */
    val inviteCode: String? = null,
) {
    override fun toString(): String = "RegisterRequest(userName=$userName, displayName=$displayName)"
}

/** The body of `POST /api/v1/auth/login`. */
@Serializable
data class LoginRequest(val userName: String, val password: String) {
    override fun toString(): String = "LoginRequest(userName=$userName)"
}

/** The body of `PUT /api/v1/auth/profile`. */
@Serializable
data class UpdateProfileRequest(val displayName: String)

/** The body of `PUT /api/v1/auth/password`. */
@Serializable
data class ChangePasswordRequest(val currentPassword: String, val newPassword: String) {
    override fun toString(): String = "ChangePasswordRequest"
}

/** The body of `POST /api/v1/auth/password-link`. The [code] is from a [io.github.mr3zee.artlibrary.domain.PasswordLink]. */
@Serializable
data class UsePasswordLinkRequest(val code: String, val newPassword: String) {
    override fun toString(): String = "UsePasswordLinkRequest"
}

/** The response of `POST /api/v1/auth/invites`. The [code] is valid for one registration. */
@Serializable
data class Invite(val code: String, val expiresAt: Instant)
