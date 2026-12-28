package io.github.mr3zee.artlibrary.catalog.storage

import io.github.mr3zee.artlibrary.catalog.cover.coverFileNames
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.exists
import org.jetbrains.exposed.v1.core.isNotNull
import org.jetbrains.exposed.v1.core.isNull
import org.jetbrains.exposed.v1.core.lessEq
import org.jetbrains.exposed.v1.core.not
import org.jetbrains.exposed.v1.core.or
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import kotlin.time.Instant

/**
 * The uploaded covers that their account doesn't use any more, for example after it replaced the picture of a book.
 *
 * Each function holds the lock of the covers. So no upload and no save of a record is in the middle, and each check sees all that they stored.
 */
internal class UnusedCoverRepository(private val database: ServiceDatabase, private val files: CoverFiles) {
    /** Writes [now] at each upload that became unused, and removes the time from each one that is in use again. */
    suspend fun mark(now: Instant) {
        database.write {
            lockCovers()
            CoverUploads.update({ CoverUploads.unusedSince.isNull() and not(isUsedByItsAccount()) }) { it[unusedSince] = now.toSql() }
            CoverUploads.update({ CoverUploads.unusedSince.isNotNull() and isUsedByItsAccount() }) { it[unusedSince] = null }
        }
    }

    /** Deletes some uploads that are unused since [time] or longer. Returns `false` when none is left. */
    suspend fun deleteUntil(time: Instant): Boolean = database.write {
        lockCovers()
        val unused = CoverUploads.select(CoverUploads.accountId, CoverUploads.coverKey)
            .where { (CoverUploads.unusedSince lessEq time.toSql()) and not(isUsedByItsAccount()) }
            .limit(COVER_PART)
            .map { it[CoverUploads.accountId] to it[CoverUploads.coverKey] }
        for ((account, key) in unused) deleteUpload(account, key, files)
        unused.isNotEmpty()
    }

    /** A record by hand of the account that made the upload has the cover. */
    private fun isUsedByItsAccount(): Op<Boolean> {
        val edition = Editions.selectAll()
            .where { (Editions.coverKey eq CoverUploads.coverKey) and (Editions.createdByAccountId eq CoverUploads.accountId) }
        val record = Records.selectAll()
            .where { (Records.coverKey eq CoverUploads.coverKey) and (Records.createdByAccountId eq CoverUploads.accountId) }
        return exists(edition) or exists(record)
    }
}

/** Small, because all stores of covers wait for one part. */
internal const val COVER_PART = 20

/**
 * Deletes the upload of this account. The cover and its files go too when no other account uploaded it, and no record of anybody has it.
 *
 * The files go before the commit. After a crash the row is still there, so the next call completes the work. Call it after [lockCovers].
 */
internal fun JdbcTransaction.deleteUpload(accountId: String, key: String, files: CoverFiles) {
    CoverUploads.deleteWhere { (CoverUploads.accountId eq accountId) and (coverKey eq key) }
    val isHeld = CoverUploads.selectAll().where { CoverUploads.coverKey eq key }.limit(1).any() ||
        Editions.select(Editions.id).where { Editions.coverKey eq key }.limit(1).any() ||
        Records.select(Records.id).where { Records.coverKey eq key }.limit(1).any()
    if (!isHeld) {
        coverFileNames(key).forEach(files::deleteNow)
        Covers.deleteWhere { Covers.key eq key }
    }
}
