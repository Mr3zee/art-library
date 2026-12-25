package io.github.mr3zee.artlibrary.library.account

import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.time.Instant
import kotlin.uuid.Uuid

enum class AccountRole { MEMBER, ADMINISTRATOR }

/** Says who can register. The first account can register in every mode. */
enum class RegistrationMode { OPEN, INVITE, CLOSED }

/**
 * @property isOff an administrator turned the account off
 * @property passwordLinkUsedAt somebody used a password link, and the user didn't put the letter about it away
 * @property lastPasswordLinkUseAt the last use of a password link. It stays after the letter, and nobody can clear it.
 */
data class Account(
    val id: Uuid,
    val userName: String,
    val displayName: String,
    val role: AccountRole,
    val isOff: Boolean = false,
    val passwordLinkUsedAt: Instant? = null,
    val lastPasswordLinkUseAt: Instant? = null,
)

/** The key of a search. The values aren't checked. */
sealed interface AccountKey {
    data class Id(val id: String) : AccountKey
    data class UserName(val userName: String) : AccountKey
}

data class InstanceInfo(val name: String, val registrationMode: RegistrationMode, val hasAccounts: Boolean, val wings: Set<Wing>)

/** A new session. The [token] is a secret, and the database has only its hash. */
class SignedIn(val account: Account, val token: String)

/** The [code] is a secret, and the database has only its hash. */
class Invite(val code: String, val expiresAt: Instant)
