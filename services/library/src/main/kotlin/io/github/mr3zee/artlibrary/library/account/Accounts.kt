package io.github.mr3zee.artlibrary.library.account

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.domain.AccountLimits
import io.github.mr3zee.artlibrary.domain.FIRST_SHELF_NAME
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.validateDisplayName
import io.github.mr3zee.artlibrary.domain.validatePassword
import io.github.mr3zee.artlibrary.domain.validateUserName
import io.github.mr3zee.artlibrary.domain.valueOrNull
import io.github.mr3zee.artlibrary.library.AccountTable
import io.github.mr3zee.artlibrary.library.ErrorKind
import io.github.mr3zee.artlibrary.library.InviteTable
import io.github.mr3zee.artlibrary.library.SessionTable
import io.github.mr3zee.artlibrary.library.ShelfTable
import io.github.mr3zee.artlibrary.library.accountNotFound
import io.github.mr3zee.artlibrary.library.change
import io.github.mr3zee.artlibrary.library.fail
import io.github.mr3zee.artlibrary.library.lockAccount
import io.github.mr3zee.artlibrary.library.notFound
import io.github.mr3zee.artlibrary.library.nowInMicros
import io.github.mr3zee.artlibrary.library.orInvalid
import io.github.mr3zee.artlibrary.library.parseId
import io.github.mr3zee.artlibrary.library.toSql
import kotlin.time.Clock
import kotlin.time.Duration.Companion.days
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greater
import org.jetbrains.exposed.v1.core.neq
import org.jetbrains.exposed.v1.core.statements.StatementType
import org.jetbrains.exposed.v1.javatime.JavaOffsetDateTimeColumnType
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import org.jetbrains.exposed.v1.jdbc.updateReturning

/**
 * Accounts, sessions, and invites. `account.proto` has the rules and the order of the errors.
 *
 * A password hash is slow, so no function computes it inside a transaction. After the hash, the
 * transaction checks the state again.
 *
 * @param signInLimiter also limits the changes of a password, because they check the same password
 */
class Accounts(
    private val database: ServiceDatabase,
    private val instanceName: String,
    private val registrationMode: RegistrationMode,
    private val passwords: PasswordHasher,
    private val signInLimiter: AttemptLimiter,
    private val registrationLimiter: AttemptLimiter,
    private val clock: Clock,
) {
    suspend fun instanceInfo(): InstanceInfo =
        InstanceInfo(instanceName, registrationMode, hasAccounts = database.query { hasAccounts() })

    suspend fun register(userName: String, password: String, displayName: String, inviteCode: String?): SignedIn {
        val name = validateUserName(userName).orInvalid()
        validatePassword(password).orInvalid()
        val display = validateDisplayName(displayName).orInvalid()
        val codeHash = optionalText(inviteCode)?.let(Secrets::hash)
        registrationLimiter.acquire(name)

        // A registration that isn't allowed costs no hash.
        database.query { checkRegistration(name, codeHash) }
        val passwordHash = passwords.hash(password)
        return database.change {
            // One registration at a time: only one account is the first one, and an invite works one time.
            exec("SELECT pg_advisory_xact_lock($REGISTRATION_LOCK)", explicitStatementType = StatementType.SELECT)
            val isFirst = !hasAccounts()
            checkRegistration(name, codeHash)
            if (!isFirst && registrationMode == RegistrationMode.INVITE) {
                InviteTable.deleteWhere { InviteTable.codeHash eq checkNotNull(codeHash) }
            }
            val role = if (isFirst) AccountRole.ADMINISTRATOR else AccountRole.MEMBER
            val account = Account(Uuid.random(), name, display, role)
            insertAccount(account, passwordHash)
            SignedIn(account, startSession(account.id))
        }
    }

    private fun checkRegistration(userName: String, codeHash: ByteArray?) {
        if (hasAccounts()) when (registrationMode) {
            RegistrationMode.OPEN -> Unit
            RegistrationMode.CLOSED -> fail(ErrorKind.FORBIDDEN, "This instance doesn't accept new accounts.")
            RegistrationMode.INVITE -> if (codeHash == null || !isInvite(codeHash)) {
                notFound("The invite code isn't valid. Ask for a new code.")
            }
        }
        if (!AccountTable.selectAll().where { AccountTable.userName eq userName }.empty()) {
            fail(ErrorKind.ALREADY_EXISTS, "Another account has the user name $userName.")
        }
    }

    private fun isInvite(codeHash: ByteArray): Boolean = !InviteTable.selectAll()
        .where { (InviteTable.codeHash eq codeHash) and (InviteTable.expiresAt greater clock.now().toSql()) }
        .empty()

    private fun insertAccount(account: Account, passwordHash: String) {
        AccountTable.insert {
            it[id] = account.id
            it[userName] = account.userName
            it[displayName] = account.displayName
            it[AccountTable.passwordHash] = passwordHash
            it[role] = account.role
            it[createdAt] = clock.now().toSql()
        }
        ShelfTable.insert {
            it[id] = Uuid.random()
            it[accountId] = account.id
            it[name] = FIRST_SHELF_NAME
            it[position] = 0
        }
    }

    suspend fun createInvite(accountId: String): Invite {
        val invite = Invite(Secrets.newInviteCode(), clock.nowInMicros() + INVITE_LIFETIME)
        database.change {
            val account = findAccount(accountId) ?: accountNotFound()
            if (account[AccountTable.role] != AccountRole.ADMINISTRATOR) {
                fail(ErrorKind.FORBIDDEN, "Only an administrator can create an invite.")
            }
            deleteExpired()
            InviteTable.insert {
                it[codeHash] = Secrets.hash(invite.code)
                it[expiresAt] = invite.expiresAt.toSql()
            }
        }
        return invite
    }

    suspend fun authenticate(userName: String, password: String): SignedIn {
        signInLimiter.acquire(userName)
        val name = validateUserName(userName).valueOrNull()
        // No account has such values, so the fast answer tells nothing about the accounts.
        if (name == null || password.length > AccountLimits.PASSWORD_MAX_LENGTH) wrongCredentials()

        val found = database.query {
            AccountTable.selectAll().where { AccountTable.userName eq name }.singleOrNull()
        }
        val hash = found?.get(AccountTable.passwordHash)
        if (!passwords.verify(password, hash) || found == null || hash == null) wrongCredentials()
        val newHash = if (passwords.isOutdated(hash)) passwords.hash(password) else hash

        val signedIn = database.change {
            val account = lockAccount(found[AccountTable.id])
            // The password changed after the check, and the change ended all sessions.
            if (account[AccountTable.passwordHash] != hash) wrongCredentials()
            if (newHash != hash) setPassword(account[AccountTable.id], newHash)
            SignedIn(account.toAccount(), startSession(account[AccountTable.id]))
        }
        signInLimiter.reset(userName)
        return signedIn
    }

    private fun wrongCredentials(): Nothing =
        fail(ErrorKind.UNAUTHENTICATED, "The user name or the password is wrong.")

    suspend fun resolveSession(token: String): Account = database.change {
        val now = clock.now()
        val session = SessionTable.updateReturning(
            returning = listOf(SessionTable.accountId),
            where = { (SessionTable.tokenHash eq Secrets.hash(token)) and (SessionTable.expiresAt greater now.toSql()) },
        ) { it[expiresAt] = (now + SESSION_LIFETIME).toSql() }.singleOrNull() ?: noSession()
        AccountTable.selectAll().where { AccountTable.id eq session[SessionTable.accountId] }.single().toAccount()
    }

    suspend fun endSession(token: String) {
        database.change { SessionTable.deleteWhere { tokenHash eq Secrets.hash(token) } }
    }

    suspend fun updateProfile(accountId: String, displayName: String): Account {
        val name = validateDisplayName(displayName).orInvalid()
        return database.change {
            val account = lockAccount(parseId(accountId)).toAccount().copy(displayName = name)
            AccountTable.update({ AccountTable.id eq account.id }) { it[AccountTable.displayName] = name }
            account
        }
    }

    suspend fun changePassword(accountId: String, token: String, currentPassword: String, newPassword: String) {
        validatePassword(newPassword).orInvalid()
        val found = database.query { findAccount(accountId) } ?: accountNotFound()
        val id = found[AccountTable.id]
        val userName = found[AccountTable.userName]
        signInLimiter.acquire(userName)

        val tokenHash = Secrets.hash(token)
        database.query { checkSession(tokenHash, id) }
        val hash = found[AccountTable.passwordHash]
        if (currentPassword.length > AccountLimits.PASSWORD_MAX_LENGTH || !passwords.verify(currentPassword, hash)) {
            wrongPassword()
        }
        val newHash = passwords.hash(newPassword)

        database.change {
            val account = lockAccount(id)
            checkSession(tokenHash, id)
            if (account[AccountTable.passwordHash] != hash) wrongPassword()
            setPassword(id, newHash)
            SessionTable.deleteWhere { (SessionTable.accountId eq id) and (SessionTable.tokenHash neq tokenHash) }
        }
        signInLimiter.reset(userName)
    }

    private fun wrongPassword(): Nothing = fail(ErrorKind.FORBIDDEN, "The current password is wrong.")

    private fun noSession(): Nothing = fail(ErrorKind.UNAUTHENTICATED, "Sign in first.")

    private fun checkSession(tokenHash: ByteArray, accountId: Uuid) {
        val sessions = SessionTable.selectAll().where {
            (SessionTable.tokenHash eq tokenHash) and
                (SessionTable.accountId eq accountId) and
                (SessionTable.expiresAt greater clock.now().toSql())
        }
        if (sessions.empty()) noSession()
    }

    private fun setPassword(accountId: Uuid, hash: String) {
        AccountTable.update({ AccountTable.id eq accountId }) { it[passwordHash] = hash }
    }

    private fun JdbcTransaction.startSession(accountId: Uuid): String {
        deleteExpired()
        val token = Secrets.newToken()
        SessionTable.insert {
            it[tokenHash] = Secrets.hash(token)
            it[SessionTable.accountId] = accountId
            it[expiresAt] = (clock.now() + SESSION_LIFETIME).toSql()
        }
        return token
    }

    /** Two calls at the same time delete different rows, so they don't wait for each other. */
    private fun JdbcTransaction.deleteExpired() {
        for ((table, key) in listOf("session" to "token_hash", "invite" to "code_hash")) {
            exec(
                "DELETE FROM $table WHERE $key IN " +
                    "(SELECT $key FROM $table WHERE expires_at <= ? FOR UPDATE SKIP LOCKED)",
                args = listOf(JavaOffsetDateTimeColumnType() to clock.now().toSql()),
            )
        }
    }

    private suspend fun AttemptLimiter.acquire(userName: String) {
        // The limiter keeps the text, so a long text that isn't a user name must not fill the memory.
        val key = userName.take(AccountLimits.USER_NAME_MAX_LENGTH + 1)
        if (!tryAcquire(key)) fail(ErrorKind.LIMIT_REACHED, "Too many attempts. Wait some minutes and try again.")
    }

    private companion object {
        val SESSION_LIFETIME = 30.days
        val INVITE_LIFETIME = 7.days

        /** The service has no other advisory lock. */
        const val REGISTRATION_LOCK = 1

        fun hasAccounts(): Boolean = !AccountTable.selectAll().limit(1).empty()

        fun findAccount(id: String): ResultRow? =
            parseId(id)?.let { AccountTable.selectAll().where { AccountTable.id eq it }.singleOrNull() }

        fun ResultRow.toAccount() = Account(
            id = this[AccountTable.id],
            userName = this[AccountTable.userName],
            displayName = this[AccountTable.displayName],
            role = this[AccountTable.role],
        )
    }
}
