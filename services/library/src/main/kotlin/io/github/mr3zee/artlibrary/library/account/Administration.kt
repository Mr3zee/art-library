package io.github.mr3zee.artlibrary.library.account

import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.library.AccountDeletionTable
import io.github.mr3zee.artlibrary.library.AccountTable
import io.github.mr3zee.artlibrary.library.DeliveryLineTable
import io.github.mr3zee.artlibrary.library.ErrorKind
import io.github.mr3zee.artlibrary.library.InviteTable
import io.github.mr3zee.artlibrary.library.ItemTable
import io.github.mr3zee.artlibrary.library.PasswordLinkTable
import io.github.mr3zee.artlibrary.library.ReservedUserNameTable
import io.github.mr3zee.artlibrary.library.SessionTable
import io.github.mr3zee.artlibrary.library.fail
import io.github.mr3zee.artlibrary.library.findAccount
import io.github.mr3zee.artlibrary.library.invalid
import io.github.mr3zee.artlibrary.library.lockAccount
import io.github.mr3zee.artlibrary.library.notFound
import io.github.mr3zee.artlibrary.library.nowInMicros
import io.github.mr3zee.artlibrary.library.parseId
import io.github.mr3zee.artlibrary.library.toKotlin
import io.github.mr3zee.artlibrary.library.toSql
import kotlin.time.Clock
import kotlin.time.Duration.Companion.hours
import kotlin.time.Instant
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.JoinType
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.anyFrom
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greater
import org.jetbrains.exposed.v1.core.statements.StatementType
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.insertIgnore
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import org.slf4j.LoggerFactory

/**
 * @property passwordLinkExpiresAt `null` without an open link
 * @property isNew the account is newer than the last [Administration.markSeen] of the administrator who asks. Their own account is never new.
 */
class ManagedAccount(
    val id: Uuid,
    val userName: String,
    val displayName: String,
    val role: AccountRole,
    val isOff: Boolean,
    val createdAt: Instant,
    val passwordLinkExpiresAt: Instant?,
    val isNew: Boolean,
)

/** @property unfinishedDeletions the deleted accounts whose data in the other services isn't gone yet */
/** @property listedAt the time of this list, for [Administration.markSeen] */
class ManagedAccounts(val accounts: List<ManagedAccount>, val unfinishedDeletions: Int, val listedAt: Instant)

/** The [code] is a secret, and the database has only its hash. */
class PasswordLink(val code: String, val expiresAt: Instant)

/**
 * An invite that somebody can still use. It has no part of the code.
 *
 * @property createdBy the user name of the administrator, or `null` for an old invite
 */
class OpenInvite(val id: Uuid, val expiresAt: Instant, val createdBy: String?)

/** The rest of an account that is gone. */
class AccountDeletion(val accountId: Uuid, val userName: String)

/**
 * The actions of an administrator on the accounts and on the registration. `administration.proto` has the rules.
 *
 * @param forget deletes the copies of a user name in memory
 */
class Administration(
    private val database: ServiceDatabase,
    private val forget: suspend (userName: String) -> Unit,
    private val clock: Clock,
) {
    suspend fun list(administratorId: String): ManagedAccounts = database.query {
        val administrator = requireAdministrator(administratorId)
        // Before the accounts are read, so an account that comes during the reading is new at the next look.
        val listedAt = clock.nowInMicros()
        val seenAt = administrator[AccountTable.accountsSeenAt]?.toKotlin()
        val links = PasswordLinkTable.selectAll().where { PasswordLinkTable.expiresAt greater clock.now().toSql() }
            .associate { it[PasswordLinkTable.accountId] to it[PasswordLinkTable.expiresAt].toKotlin() }
        val columns = listOf(
            AccountTable.id, AccountTable.userName, AccountTable.displayName, AccountTable.role, AccountTable.isOff, AccountTable.createdAt,
        )
        val accounts = AccountTable.select(columns).orderBy(AccountTable.createdAt).orderBy(AccountTable.id).map {
            val createdAt = it[AccountTable.createdAt].toKotlin()
            ManagedAccount(
                id = it[AccountTable.id],
                userName = it[AccountTable.userName],
                displayName = it[AccountTable.displayName],
                role = it[AccountTable.role],
                isOff = it[AccountTable.isOff],
                createdAt = createdAt,
                passwordLinkExpiresAt = links[it[AccountTable.id]],
                isNew = it[AccountTable.id] != administrator[AccountTable.id] && (seenAt == null || createdAt > seenAt),
            )
        }
        ManagedAccounts(accounts, AccountDeletionTable.selectAll().count().toInt(), listedAt)
    }

    /**
     * From now on, only the accounts that came after [seenAt] are new for this administrator. It changes nothing for the others, so it writes no log
     * line.
     *
     * @param seenAt the time of the list that the administrator saw. A time in the future is invalid. A time before the stored one changes nothing:
     * another device of the administrator saw a later list.
     */
    suspend fun markSeen(administratorId: String, seenAt: Instant) {
        administer(administratorId) { administrator ->
            if (seenAt > clock.now()) invalid("The time of the list is in the future.")
            val stored = administrator[AccountTable.accountsSeenAt]?.toKotlin()
            if (stored != null && seenAt <= stored) return@administer
            val id = administrator[AccountTable.id]
            val _ = AccountTable.update({ AccountTable.id eq id }) { it[accountsSeenAt] = seenAt.toSql() }
        }
    }

    suspend fun setOff(administratorId: String, accountId: String, isOff: Boolean) {
        val hasChanged = change(administratorId, accountId) { account ->
            val id = account[AccountTable.id]
            AccountTable.update({ AccountTable.id eq id }) { it[AccountTable.isOff] = isOff }
            if (isOff) {
                // A sign-in holds the lock of the account, so no session starts after this.
                SessionTable.deleteWhere { SessionTable.accountId eq id }
                // "Off" is the first reaction to a takeover, so an older link must not work again after "on".
                PasswordLinkTable.deleteWhere { PasswordLinkTable.accountId eq id }
            }
            account[AccountTable.isOff] != isOff
        }
        if (!hasChanged) return
        if (isOff) log.info("An administrator turned an account off.") else log.info("An administrator turned an account on.")
    }

    /**
     * Deletes only an account that is off (P-159). Nobody can bring it back, so the reversible step always comes first.
     *
     * All data of this service is gone with the commit. The other services follow, see [deletions].
     */
    suspend fun delete(administratorId: String, accountId: String) {
        val name = change(administratorId, accountId) { account ->
            if (!account[AccountTable.isOff]) fail(ErrorKind.WRONG_STATE, "This account isn't off. Turn it off first.", RefusalReason.ACCOUNT_IS_ACTIVE)
            val id = account[AccountTable.id]
            AccountDeletionTable.insert {
                it[AccountDeletionTable.accountId] = id
                it[userName] = account[AccountTable.userName]
            }
            ReservedUserNameTable.insertIgnore { it[nameHash] = Secrets.hash(account[AccountTable.userName]) }
            // First, because an item points to its shelf and its status.
            ItemTable.deleteWhere { ItemTable.accountId eq id }
            AccountTable.deleteWhere { AccountTable.id eq id }
            account[AccountTable.userName]
        }
        forget(name)
        log.info("An administrator deleted an account.")
    }

    suspend fun createPasswordLink(administratorId: String, accountId: String): PasswordLink {
        val link = PasswordLink(Secrets.newToken(), clock.nowInMicros() + PASSWORD_LINK_LIFETIME)
        change(administratorId, accountId) { account ->
            if (account[AccountTable.isOff]) fail(ErrorKind.WRONG_STATE, "This account is off. Turn it on first.", RefusalReason.ACCOUNT_IS_OFF)
            val id = account[AccountTable.id]
            PasswordLinkTable.deleteWhere { PasswordLinkTable.accountId eq id }
            PasswordLinkTable.insert {
                it[PasswordLinkTable.accountId] = id
                it[codeHash] = Secrets.hash(link.code)
                it[expiresAt] = link.expiresAt.toSql()
            }
        }
        log.info("An administrator made a password link.")
        return link
    }

    suspend fun cancelPasswordLink(administratorId: String, accountId: String) {
        val isCanceled = change(administratorId, accountId) { account ->
            PasswordLinkTable.deleteWhere { PasswordLinkTable.accountId eq account[AccountTable.id] } > 0
        }
        if (isCanceled) log.info("An administrator canceled a password link.")
    }

    /** The registrations obey the new mode from the commit on. The accounts and the open invites stay as they are. */
    suspend fun setRegistrationMode(administratorId: String, mode: RegistrationMode) {
        administer(administratorId) { _ -> storeRegistrationMode(mode) }
        log.info("An administrator changed the registration mode.")
    }

    /** All administrators see all open invites. */
    suspend fun openInvites(administratorId: String): List<OpenInvite> = database.query {
        requireAdministrator(administratorId)
        InviteTable.join(AccountTable, JoinType.LEFT, InviteTable.createdBy, AccountTable.id)
            .select(InviteTable.id, InviteTable.expiresAt, AccountTable.userName)
            .where { InviteTable.expiresAt greater clock.now().toSql() }
            .orderBy(InviteTable.expiresAt).orderBy(InviteTable.id)
            .map { OpenInvite(it[InviteTable.id], it[InviteTable.expiresAt].toKotlin(), it.getOrNull(AccountTable.userName)) }
    }

    /** A canceled invite leaves no trace, so its code is an unknown code: the same query refuses both. */
    suspend fun cancelInvite(administratorId: String, inviteId: String) {
        administer(administratorId) { _ ->
            // A registration that already checked this code ends first. So no account comes with the code after this call.
            lockRegistrations()
            val isCanceled = parseId(inviteId)?.let { id ->
                InviteTable.deleteWhere { (InviteTable.id eq id) and (expiresAt greater clock.now().toSql()) } > 0
            }
            if (isCanceled != true) notFound("This invite isn't open any more.")
        }
        log.info("An administrator canceled an invite.")
    }

    /** Runs [action] with the locked account, which is never the own one. */
    private suspend fun <T> change(administratorId: String, accountId: String, action: JdbcTransaction.(ResultRow) -> T): T =
        administer(administratorId) { administrator ->
            val id = parseId(accountId)
            if (id == administrator[AccountTable.id]) {
                fail(ErrorKind.WRONG_STATE, "This is your own account. Another administrator can change it.", RefusalReason.OWN_ACCOUNT)
            }
            action(lockAccount(id))
        }

    /**
     * Checks the role in the transaction of the change. One change runs at a time: two administrators can't turn each other off, so one of them
     * always stays active.
     */
    private suspend fun <T> administer(administratorId: String, action: JdbcTransaction.(administrator: ResultRow) -> T): T = database.write {
        exec("SELECT pg_advisory_xact_lock($ADMINISTRATION_LOCK)", explicitStatementType = StatementType.SELECT)
        action(requireAdministrator(administratorId))
    }

    private fun requireAdministrator(id: String): ResultRow =
        findAccount(id)?.takeIf { it[AccountTable.role] == AccountRole.ADMINISTRATOR && !it[AccountTable.isOff] }
            ?: fail(ErrorKind.FORBIDDEN, "Only an administrator can do this.")

    // The work for the other services.

    suspend fun inactiveAccounts(): List<Uuid> = database.query {
        AccountTable.select(AccountTable.id).where { AccountTable.isOff eq true }.map { it[AccountTable.id] }
    }

    suspend fun deletions(): List<AccountDeletion> = database.query {
        AccountDeletionTable.selectAll().orderBy(AccountDeletionTable.sequence)
            .map { AccountDeletion(it[AccountDeletionTable.accountId], it[AccountDeletionTable.userName]) }
    }

    /**
     * The query has no condition on the kind or the wing: a record of any kind stays in the catalog as long as one account has it. A record that waits in
     * a delivery counts too.
     */
    suspend fun usedRecords(recordIds: List<String>): List<Uuid> = database.query {
        // One parameter for all IDs, so the number of records has no limit.
        val ids = recordIds.mapNotNull(::parseId)
        val ofItems = ItemTable.select(ItemTable.recordId).withDistinct().where { ItemTable.recordId eq anyFrom(ids) }.map { it[ItemTable.recordId] }
        val waiting = DeliveryLineTable.select(DeliveryLineTable.recordId).withDistinct()
            .where { DeliveryLineTable.recordId eq anyFrom(ids) }
            .mapNotNull { it[DeliveryLineTable.recordId] }
        (ofItems + waiting).distinct()
    }

    suspend fun finishDeletion(accountId: String) {
        val id = parseId(accountId) ?: return
        database.write { AccountDeletionTable.deleteWhere { AccountDeletionTable.accountId eq id } }
    }

    private companion object {
        val PASSWORD_LINK_LIFETIME = 1.hours

        /** `lockRegistrations` has the lock 1. */
        const val ADMINISTRATION_LOCK = 2
        val log = LoggerFactory.getLogger(Administration::class.java)
    }
}
