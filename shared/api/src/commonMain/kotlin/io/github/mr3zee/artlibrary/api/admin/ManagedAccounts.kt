package io.github.mr3zee.artlibrary.api.admin

import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import kotlinx.serialization.Serializable
import kotlin.time.Instant

/** The response of `GET /api/v1/admin/accounts` and of the changes below it. The first account is first. */
@Serializable
data class ManagedAccountList(
    val accounts: List<ManagedAccount>,
    /** The time of this list on the server, for [SeenAccountsRequest]. */
    val listedAt: Instant,
    /** The deleted accounts whose data in some services isn't gone yet. The server continues the work without a call. */
    val unfinishedDeletions: Int = 0,
)

/** The complete view of an administrator on one account. It never has the books or the friends, and no number of them (P-079). */
@Serializable
data class ManagedAccount(
    val id: String,
    val userName: String,
    val displayName: String,
    val role: AccountRole = AccountRole.MEMBER,
    val state: AccountState = AccountState.UNKNOWN,
    val createdAt: Instant,
    /** The end of the open password link, or `null` without one. */
    val passwordLinkExpiresAt: Instant? = null,
    /** The account came after the [SeenAccountsRequest.seenAt] of the last `PUT /api/v1/admin/accounts/seen` of the administrator who asks. The own account is never new. */
    val isNew: Boolean = false,
)

@Serializable
enum class AccountState {
    /** A client uses it for a state that a newer server added. */
    UNKNOWN,
    ACTIVE,

    /** The user can't sign in, and the friends find a closed door. No data is lost. */
    OFF,
}

/**
 * The body of `PUT /api/v1/admin/accounts/seen`.
 *
 * @property seenAt the [ManagedAccountList.listedAt] of the list that the administrator saw. A time in the future is invalid. A time before the
 * stored one changes nothing.
 */
@Serializable
data class SeenAccountsRequest(val seenAt: Instant)

/** The body of `PUT /api/v1/admin/accounts/{accountId}/state`. */
@Serializable
data class SetAccountStateRequest(val state: AccountState = AccountState.UNKNOWN)

/**
 * The response of `GET /api/v1/admin/invites` and of `DELETE /api/v1/admin/invites/{inviteId}`: the invites for new accounts that somebody can
 * still use. The one that ends first is first.
 */
@Serializable
data class OpenInviteList(val invites: List<OpenInvite>)

/** It never has the code or a part of it. */
@Serializable
data class OpenInvite(
    val id: String,
    val expiresAt: Instant,
    /** The user name of the administrator who made it, or `null` for an old invite. */
    val createdBy: String? = null,
)

/** The body of `PUT /api/v1/admin/registration`. The response is the new `InstanceInfo`, as from `GET /api/v1/instance`. */
@Serializable
data class SetRegistrationModeRequest(val registrationMode: RegistrationMode)

/** The response of `POST /api/v1/admin/accounts/{accountId}/password-link`. The server can't show the [link] a second time. */
@Serializable
data class NewPasswordLink(val link: String, val expiresAt: Instant) {
    override fun toString(): String = "NewPasswordLink(expiresAt=$expiresAt)"
}
