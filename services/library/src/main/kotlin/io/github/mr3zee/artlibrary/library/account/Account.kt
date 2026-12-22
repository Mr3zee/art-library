package io.github.mr3zee.artlibrary.library.account

import kotlin.time.Instant
import kotlin.uuid.Uuid

enum class AccountRole { MEMBER, ADMINISTRATOR }

/** Says who can register. The first account can register in every mode. */
enum class RegistrationMode { OPEN, INVITE, CLOSED }

data class Account(val id: Uuid, val userName: String, val displayName: String, val role: AccountRole)

data class InstanceInfo(val name: String, val registrationMode: RegistrationMode, val hasAccounts: Boolean)

/** A new session. The [token] is a secret, and the database has only its hash. */
class SignedIn(val account: Account, val token: String)

/** The [code] is a secret, and the database has only its hash. */
class Invite(val code: String, val expiresAt: Instant)
