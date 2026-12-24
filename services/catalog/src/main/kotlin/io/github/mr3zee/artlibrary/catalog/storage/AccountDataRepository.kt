package io.github.mr3zee.artlibrary.catalog.storage

import io.github.mr3zee.artlibrary.catalog.core.EditionSource
import io.github.mr3zee.artlibrary.catalog.core.notFound
import io.github.mr3zee.artlibrary.catalog.cover.coverFileNames
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import org.jetbrains.exposed.v1.core.TextColumnType
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.core.lessEq
import org.jetbrains.exposed.v1.core.statements.StatementType
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insertIgnore
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import java.util.UUID
import kotlin.time.Instant

/** The data that belongs to one account. */
internal class AccountDataRepository(private val database: ServiceDatabase, private val files: CoverFiles) {
    suspend fun manualRecords(accountId: String): List<UUID> = database.query {
        Editions.select(Editions.id).where { Editions.createdByAccountId eq accountId }.map { it[Editions.id] } +
            Records.select(Records.id).where { Records.createdByAccountId eq accountId }.map { it[Records.id] }
    }

    /**
     * Deletes the jobs and the manual records of the account, and stops its calls. The records in [kept] stay without an account.
     * After it, each cover that can go is in the uploads of the account, see [deleteCovers].
     */
    suspend fun deleteRecords(accountId: String, kept: Set<UUID>, now: Instant) {
        database.write {
            lockAccount(accountId)
            DeletedAccounts.insertIgnore {
                it[DeletedAccounts.accountId] = accountId
                it[deletedAt] = now.toSql()
            }
            lockIsbnBatches()
            IsbnBatches.deleteWhere { IsbnBatches.accountId eq accountId }

            val editions = Editions.select(Editions.id, Editions.coverKey).where { Editions.createdByAccountId eq accountId }
                .associate { it[Editions.id] to it[Editions.coverKey] }
            val records = Records.select(Records.id, Records.coverKey).where { Records.createdByAccountId eq accountId }
                .associate { it[Records.id] to it[Records.coverKey] }
            for (cover in (editions.values + records.values).filterNotNull().distinct()) {
                CoverUploads.insertIgnore {
                    it[CoverUploads.accountId] = accountId
                    it[coverKey] = cover
                }
            }
            for (ids in (editions.keys - kept).chunked(PART)) {
                Editions.deleteWhere { Editions.id inList ids }
                // The source key of a manual work is the ID of its edition.
                Works.deleteWhere { (bookSource eq EditionSource.MANUAL.name) and (sourceKey inList ids.map { it.toString() }) }
            }
            Editions.update({ Editions.createdByAccountId eq accountId }) { it[createdByAccountId] = NO_ACCOUNT }
            // The rows of the other tables go with the record.
            for (ids in (records.keys - kept).chunked(PART)) Records.deleteWhere { Records.id inList ids }
            Records.update({ Records.createdByAccountId eq accountId }) { it[createdByAccountId] = NO_ACCOUNT }
        }
    }

    /**
     * Deletes some uploads of the account, and their covers when nothing else has them. Returns `false` when no upload is left.
     *
     * The files go before the commit. After a crash the row is still there, so the next call completes the work.
     */
    suspend fun deleteCovers(accountId: String): Boolean = database.write {
        exec("SELECT pg_advisory_xact_lock($COVER_LOCK)", explicitStatementType = StatementType.SELECT)
        val keys = CoverUploads.select(CoverUploads.coverKey).where { CoverUploads.accountId eq accountId }.limit(COVER_PART)
            .map { it[CoverUploads.coverKey] }
        for (key in keys) {
            CoverUploads.deleteWhere { (CoverUploads.accountId eq accountId) and (coverKey eq key) }
            val isUsed = CoverUploads.selectAll().where { CoverUploads.coverKey eq key }.limit(1).any() ||
                Editions.select(Editions.id).where { Editions.coverKey eq key }.limit(1).any() ||
                Records.select(Records.id).where { Records.coverKey eq key }.limit(1).any()
            if (!isUsed) {
                coverFileNames(key).forEach(files::deleteNow)
                Covers.deleteWhere { Covers.key eq key }
            }
        }
        keys.isNotEmpty()
    }

    suspend fun forgetDeletedUntil(time: Instant) {
        database.write { DeletedAccounts.deleteWhere { deletedAt lessEq time.toSql() } }
    }

    private companion object {
        const val PART = 1_000

        /** Small, because all stores of covers wait for one part. */
        const val COVER_PART = 20

        /** The creator of a manual record that stays without its account. No account has this ID. */
        const val NO_ACCOUNT = "deleted"
    }
}

// The advisory locks. A transaction that takes more than one uses this order: the account, the jobs (`lockIsbnBatches`), the covers.

private const val ACCOUNT_LOCK = 2
private const val COVER_LOCK = 3L

private fun JdbcTransaction.lockAccount(id: String, function: String = "pg_advisory_xact_lock") {
    exec("SELECT $function($ACCOUNT_LOCK, hashtext(?))", listOf(TextColumnType() to id), StatementType.SELECT)
}

/** Fails when the account is deleted, and lets a deletion wait for this transaction. Call it first in each transaction that stores data of an account. */
internal fun JdbcTransaction.requireAccount(id: String) {
    lockAccount(id, "pg_advisory_xact_lock_shared")
    checkNotDeleted(id)
}

/**
 * As [requireAccount], and all other changes of the account wait for this transaction. For a rule that counts or compares what the account
 * has: two calls at the same time can't pass it together.
 */
internal fun JdbcTransaction.requireAccountAlone(id: String) {
    lockAccount(id)
    checkNotDeleted(id)
}

private fun checkNotDeleted(id: String) {
    if (DeletedAccounts.selectAll().where { DeletedAccounts.accountId eq id }.any()) notFound("This account doesn't exist.")
}

/** Lets a deletion of covers wait for this transaction. */
internal fun JdbcTransaction.shareCovers() {
    exec("SELECT pg_advisory_xact_lock_shared($COVER_LOCK)", explicitStatementType = StatementType.SELECT)
}
