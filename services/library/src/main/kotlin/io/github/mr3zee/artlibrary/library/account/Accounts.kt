package io.github.mr3zee.artlibrary.library.account

import io.github.mr3zee.artlibrary.common.RequestSource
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
import io.github.mr3zee.artlibrary.library.PasswordLinkTable
import io.github.mr3zee.artlibrary.library.RequestException
import io.github.mr3zee.artlibrary.library.ReservedUserNameTable
import io.github.mr3zee.artlibrary.library.SessionTable
import io.github.mr3zee.artlibrary.library.ShelfTable
import io.github.mr3zee.artlibrary.library.accountNotFound
import io.github.mr3zee.artlibrary.library.fail
import io.github.mr3zee.artlibrary.library.findAccount
import io.github.mr3zee.artlibrary.library.lockAccount
import io.github.mr3zee.artlibrary.library.lockAccountIfPresent
import io.github.mr3zee.artlibrary.library.notFound
import io.github.mr3zee.artlibrary.library.nowInMicros
import io.github.mr3zee.artlibrary.library.orInvalid
import io.github.mr3zee.artlibrary.library.parseId
import io.github.mr3zee.artlibrary.library.toKotlin
import io.github.mr3zee.artlibrary.library.toSql
import java.util.HexFormat
import kotlin.time.Clock
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Instant
import kotlin.uuid.Uuid
import kotlinx.coroutines.CancellationException
import org.jetbrains.exposed.v1.core.JoinType
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greater
import org.jetbrains.exposed.v1.core.less
import org.jetbrains.exposed.v1.core.neq
import org.jetbrains.exposed.v1.core.statements.StatementType
import org.jetbrains.exposed.v1.core.vendors.ForUpdateOption
import org.jetbrains.exposed.v1.javatime.JavaOffsetDateTimeColumnType
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update

/**
 * Accounts, sessions, and invites. `account.proto` has the rules and the order of the errors.
 *
 * A password hash is slow, so no function computes it inside a transaction. After the hash, the
 * transaction checks the state again.
 *
 * @param passwordChangeLimiter is separate from [signInLimiter], so that wrong sign-ins of a stranger don't
 *   block the owner of a session
 */
class Accounts(
    private val database: ServiceDatabase,
    private val instanceName: String,
    private val registrationMode: RegistrationMode,
    private val passwords: PasswordHasher,
    private val signInLimiter: AttemptLimiter,
    private val passwordChangeLimiter: AttemptLimiter,
    private val registrationLimiter: AttemptLimiter,
    private val passwordLinkLimiter: AttemptLimiter,
    private val clock: Clock,
) {
    suspend fun instanceInfo(): InstanceInfo =
        InstanceInfo(instanceName, registrationMode, hasAccounts = database.query { hasAccounts() })

    suspend fun register(
        userName: String,
        password: String,
        displayName: String,
        inviteCode: String?,
        source: RequestSource,
    ): SignedIn {
        val name = validateUserName(userName).orInvalid()
        validatePassword(password).orInvalid()
        val display = validateDisplayName(displayName).orInvalid()
        val codeHash = optionalText(inviteCode)?.let(Secrets::hash)
        return registrationLimiter.attempt(name, source) { createAccount(name, password, display, codeHash) }
            .also { signInLimiter.remember(name, source) }
    }

    private suspend fun createAccount(name: String, password: String, displayName: String, codeHash: ByteArray?): SignedIn {
        // A registration that isn't allowed costs no hash.
        database.query { checkRegistration(name, codeHash) }
        val passwordHash = passwords.hash(password)
        return database.write {
            // One registration at a time: only one account is the first one, and an invite works one time.
            exec("SELECT pg_advisory_xact_lock($REGISTRATION_LOCK)", explicitStatementType = StatementType.SELECT)
            val isFirst = !hasAccounts()
            checkRegistration(name, codeHash)
            if (!isFirst && registrationMode == RegistrationMode.INVITE) {
                InviteTable.deleteWhere { InviteTable.codeHash eq checkNotNull(codeHash) }
            }
            val role = if (isFirst) AccountRole.ADMINISTRATOR else AccountRole.MEMBER
            val account = Account(Uuid.random(), name, displayName, role)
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
        // Both queries run, so the time doesn't show whether the account still exists.
        val isTaken = !AccountTable.selectAll().where { AccountTable.userName eq userName }.empty()
        val isReserved = !ReservedUserNameTable.selectAll().where { ReservedUserNameTable.nameHash eq Secrets.hash(userName) }.empty()
        if (isTaken || isReserved) fail(ErrorKind.ALREADY_EXISTS, "Another account has the user name $userName.")
    }

    private fun isInvite(codeHash: ByteArray): Boolean {
        val invite = InviteTable.selectAll()
            .where { (InviteTable.codeHash eq codeHash) and (InviteTable.expiresAt greater clock.now().toSql()) }
            .singleOrNull() ?: return false
        val administrator = invite[InviteTable.createdBy] ?: return true
        return AccountTable.selectAll().where { AccountTable.id eq administrator }.singleOrNull()?.get(AccountTable.isOff) == false
    }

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
        database.write {
            val account = findAccount(accountId) ?: accountNotFound()
            if (account[AccountTable.role] != AccountRole.ADMINISTRATOR || account[AccountTable.isOff]) {
                fail(ErrorKind.FORBIDDEN, "Only an administrator can create an invite.")
            }
            deleteExpired()
            InviteTable.insert {
                it[codeHash] = Secrets.hash(invite.code)
                it[expiresAt] = invite.expiresAt.toSql()
                it[createdBy] = account[AccountTable.id]
            }
        }
        return invite
    }

    suspend fun find(key: AccountKey): Account = database.query {
        val account = when (key) {
            is AccountKey.Id -> findAccount(key.id)
            is AccountKey.UserName -> validateUserName(key.userName).valueOrNull()
                ?.let { name -> AccountTable.selectAll().where { AccountTable.userName eq name }.singleOrNull() }
        }
        account?.toAccount() ?: accountNotFound()
    }

    /** Returns all accounts for the administrator [accountId]. The first account is first. */
    suspend fun list(accountId: String): List<Account> = database.query {
        val account = findAccount(accountId) ?: accountNotFound()
        if (account[AccountTable.role] != AccountRole.ADMINISTRATOR) {
            fail(ErrorKind.FORBIDDEN, "Only an administrator can see the accounts.")
        }
        AccountTable.selectAll().orderBy(AccountTable.createdAt).orderBy(AccountTable.id).map { it.toAccount() }
    }

    suspend fun authenticate(userName: String, password: String, source: RequestSource): SignedIn =
        signInLimiter.attempt(userName, source) { authenticate(userName, password) }

    private suspend fun authenticate(userName: String, password: String): SignedIn {
        val name = validateUserName(userName).valueOrNull()
        // No account has such values, so the fast answer tells nothing about the accounts.
        if (name == null || password.length > AccountLimits.PASSWORD_MAX_LENGTH) wrongCredentials()

        val found = database.query {
            AccountTable.selectAll().where { AccountTable.userName eq name }.singleOrNull()
        }
        // An account that is off takes the way of an unknown user name, also with the correct password.
        if (found == null || found[AccountTable.isOff]) {
            passwords.verify(password, hash = null)
            wrongCredentials()
        }

        val (signedIn, hash) = changeWithPassword(found, password, { wrongCredentials() }) { account ->
            if (account[AccountTable.isOff]) wrongCredentials()
            val session = SignedIn(account.toAccount(), startSession(account[AccountTable.id]))
            session to account[AccountTable.passwordHash]
        }
        if (passwords.isOutdated(hash)) replaceHash(signedIn.account.id, hash, passwords.hash(password))
        return signedIn
    }

    /**
     * Checks [password], then runs [change] with the locked account. The stored hash can change between the
     * two steps: a sign-in raised its cost, or the password is another one. Then the check runs once more.
     * A deletion between the two steps is a wrong password, so the answer doesn't show it.
     *
     * @param check runs before the comparison of the hashes, so its error comes first
     */
    private suspend fun <T : Any> changeWithPassword(
        found: ResultRow,
        password: String,
        wrong: () -> Nothing,
        check: () -> Unit = {},
        change: JdbcTransaction.(ResultRow) -> T,
    ): T {
        var hash = found[AccountTable.passwordHash]
        repeat(2) {
            if (!passwords.verify(password, hash)) wrong()
            val (result, currentHash) = database.write {
                val account = lockAccountIfPresent(found[AccountTable.id])
                check()
                if (account == null) wrong()
                val currentHash = account[AccountTable.passwordHash]
                (if (currentHash == hash) change(account) else null) to currentHash
            }
            if (result != null) return result
            hash = currentHash
        }
        wrong()
    }

    /** Does nothing when the password changed after the sign-in. */
    private suspend fun replaceHash(accountId: Uuid, old: String, new: String) {
        database.write {
            AccountTable.update({ (AccountTable.id eq accountId) and (AccountTable.passwordHash eq old) }) {
                it[passwordHash] = new
            }
        }
    }

    private fun wrongCredentials(): Nothing =
        fail(ErrorKind.UNAUTHENTICATED, "The user name or the password is wrong.")

    /** Remembers [source] when it stores a new end of the session, so at most every 5 minutes for each session. */
    suspend fun resolveSession(token: String, source: RequestSource): Account {
        val (account, isRenewed) = findSession(token)
        if (isRenewed) signInLimiter.remember(account.userName, source)
        return account
    }

    private suspend fun findSession(token: String): Pair<Account, Boolean> = database.write {
        val now = clock.now()
        val tokenHash = Secrets.hash(token)
        val session = SessionTable.selectAll()
            .where { (SessionTable.tokenHash eq tokenHash) and (SessionTable.expiresAt greater now.toSql()) }
            .singleOrNull() ?: noSession()
        val newExpiry = now + SESSION_LIFETIME
        val isRenewed = newExpiry - session[SessionTable.expiresAt].toKotlin() > SESSION_RENEWAL_STEP &&
            renewSession(tokenHash, newExpiry)
        // The account can be gone or off since the first query.
        val account = AccountTable.selectAll()
            .where { (AccountTable.id eq session[SessionTable.accountId]) and (AccountTable.isOff eq false) }
            .singleOrNull() ?: noSession()
        account.toAccount() to isRenewed
    }

    /** A page sends many requests at the same time. One of them renews the session, and the others don't wait. */
    private fun renewSession(tokenHash: ByteArray, newExpiry: Instant): Boolean {
        val rowIsFree = !SessionTable.selectAll()
            .where {
                (SessionTable.tokenHash eq tokenHash) and
                    (SessionTable.expiresAt less (newExpiry - SESSION_RENEWAL_STEP).toSql())
            }
            .forUpdate(ForUpdateOption.PostgreSQL.ForUpdate(ForUpdateOption.PostgreSQL.MODE.SKIP_LOCKED))
            .empty()
        if (rowIsFree) SessionTable.update({ SessionTable.tokenHash eq tokenHash }) { it[expiresAt] = newExpiry.toSql() }
        return rowIsFree
    }

    suspend fun endSession(token: String) {
        database.write { SessionTable.deleteWhere { tokenHash eq Secrets.hash(token) } }
    }

    suspend fun updateProfile(accountId: String, displayName: String): Account {
        val name = validateDisplayName(displayName).orInvalid()
        return database.write {
            val account = lockAccount(parseId(accountId))
            AccountTable.update({ AccountTable.id eq account[AccountTable.id] }) {
                it[AccountTable.displayName] = name
                it[sharingCounter] = account[sharingCounter] + 1
            }
            account.toAccount().copy(displayName = name)
        }
    }

    suspend fun changePassword(
        accountId: String,
        token: String,
        currentPassword: String,
        newPassword: String,
        source: RequestSource,
    ) {
        validatePassword(newPassword).orInvalid()
        val found = database.query { findAccount(accountId) } ?: accountNotFound()
        passwordChangeLimiter.attempt(found[AccountTable.userName], source) {
            changePassword(found, token, currentPassword, newPassword)
        }
    }

    private suspend fun changePassword(found: ResultRow, token: String, currentPassword: String, newPassword: String) {
        val id = found[AccountTable.id]
        val tokenHash = Secrets.hash(token)
        database.query { checkSession(tokenHash, id) }
        if (currentPassword.length > AccountLimits.PASSWORD_MAX_LENGTH) wrongPassword()
        val newHash = passwords.hash(newPassword)

        changeWithPassword(found, currentPassword, { wrongPassword() }, check = { checkSession(tokenHash, id) }) {
            AccountTable.update({ AccountTable.id eq id }) { it[passwordHash] = newHash }
            // The change closes each older way into the account.
            PasswordLinkTable.deleteWhere { PasswordLinkTable.accountId eq id }
            SessionTable.deleteWhere { (SessionTable.accountId eq id) and (SessionTable.tokenHash neq tokenHash) }
        }
    }

    suspend fun usePasswordLink(code: String, newPassword: String, source: RequestSource) {
        validatePassword(newPassword).orInvalid()
        val codeHash = Secrets.hash(code)
        val userName = passwordLinkLimiter.attempt(HexFormat.of().formatHex(codeHash), source) {
            // Before the lookup, so each code costs the same.
            val passwordHash = passwords.hash(newPassword)
            database.write { usePasswordLink(codeHash, passwordHash) }
        }
        // The user proved to be the owner. So wrong passwords of a stranger don't stop the sign-in at this place.
        signInLimiter.remember(userName, source)
    }

    /** Returns the user name. */
    private fun usePasswordLink(codeHash: ByteArray, passwordHash: String): String {
        val id = accountOfPasswordLink(codeHash) ?: noPasswordLink()
        // Another call can have deleted the account, or used, replaced, or canceled the link, before the lock.
        val account = lockAccountIfPresent(id) ?: noPasswordLink()
        if (accountOfPasswordLink(codeHash) != id) noPasswordLink()
        PasswordLinkTable.deleteWhere { accountId eq id }
        SessionTable.deleteWhere { accountId eq id }
        AccountTable.update({ AccountTable.id eq id }) {
            it[AccountTable.passwordHash] = passwordHash
            val now = clock.now().toSql()
            it[passwordLinkUsedAt] = now
            it[lastPasswordLinkUseAt] = now
        }
        return account[AccountTable.userName]
    }

    /** One query for each case without a valid link: unknown, used, expired, and off. */
    private fun accountOfPasswordLink(codeHash: ByteArray): Uuid? =
        PasswordLinkTable.join(AccountTable, JoinType.INNER, PasswordLinkTable.accountId, AccountTable.id)
            .select(PasswordLinkTable.accountId)
            .where {
                (PasswordLinkTable.codeHash eq codeHash) and (PasswordLinkTable.expiresAt greater clock.now().toSql()) and
                    (AccountTable.isOff eq false)
            }
            .singleOrNull()?.get(PasswordLinkTable.accountId)

    private fun noPasswordLink(): Nothing = notFound("This link isn't valid any more. Ask your administrator for a new one.")

    suspend fun removePasswordLetter(accountId: String): Account = database.write {
        val account = lockAccount(parseId(accountId))
        AccountTable.update({ AccountTable.id eq account[AccountTable.id] }) { it[passwordLinkUsedAt] = null }
        account.toAccount().copy(passwordLinkUsedAt = null)
    }

    /** Deletes the copies of a user name in memory. */
    suspend fun forget(userName: String) = listOf(signInLimiter, passwordChangeLimiter, registrationLimiter).forEach { it.forget(userName) }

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
        for ((table, key) in listOf("session" to "token_hash", "invite" to "code_hash", "password_link" to "code_hash")) {
            exec(
                "DELETE FROM $table WHERE $key IN " +
                    "(SELECT $key FROM $table WHERE expires_at <= ? FOR UPDATE SKIP LOCKED)",
                args = listOf(JavaOffsetDateTimeColumnType() to clock.now().toSql()),
            )
        }
    }

    /** Runs [action] when no limit is reached, and counts its result. */
    private suspend fun <T> AttemptLimiter.attempt(userName: String, source: RequestSource, action: suspend () -> T): T {
        // The limiter keeps the text, so a long text that isn't a user name must not fill the memory.
        val key = userName.take(AccountLimits.USER_NAME_MAX_LENGTH + 1)
        // One text for all limits, so it doesn't show which one is reached.
        val attempt = start(key, source) ?: fail(ErrorKind.LIMIT_REACHED, "Too many attempts. Try again later.")
        val result = try {
            action()
        } catch (e: CancellationException) {
            // The caller selects the time of the cancellation, so this attempt still counts.
            throw e
        } catch (e: RequestException) {
            attempt.failed()
            throw e
        } catch (e: Exception) {
            attempt.broke()
            throw e
        }
        attempt.succeeded()
        return result
    }

    private companion object {
        val SESSION_LIFETIME = 30.days

        /** A use of a session changes the stored expiry only when the expiry moves by more than this time. */
        val SESSION_RENEWAL_STEP = 5.minutes
        val INVITE_LIFETIME = 7.days

        /** `Administration` has the other advisory lock of the service. */
        const val REGISTRATION_LOCK = 1

        fun hasAccounts(): Boolean = !AccountTable.selectAll().limit(1).empty()

        fun ResultRow.toAccount() = Account(
            id = this[AccountTable.id],
            userName = this[AccountTable.userName],
            displayName = this[AccountTable.displayName],
            role = this[AccountTable.role],
            isOff = this[AccountTable.isOff],
            passwordLinkUsedAt = this[AccountTable.passwordLinkUsedAt]?.toKotlin(),
            lastPasswordLinkUseAt = this[AccountTable.lastPasswordLinkUseAt]?.toKotlin(),
        )
    }
}
