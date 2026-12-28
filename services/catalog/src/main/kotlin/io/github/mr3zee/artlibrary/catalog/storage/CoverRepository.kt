package io.github.mr3zee.artlibrary.catalog.storage

import io.github.mr3zee.artlibrary.catalog.core.CatalogException
import io.github.mr3zee.artlibrary.catalog.core.CatalogException.Kind
import io.github.mr3zee.artlibrary.catalog.core.Cover
import io.github.mr3zee.artlibrary.catalog.core.noCover
import io.github.mr3zee.artlibrary.common.Refusal
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greater
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.insertIgnore
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import kotlin.time.Clock
import kotlin.time.Duration.Companion.days

/** @param maxNewPerDay the covers that one account can upload in 24 hours */
internal class CoverRepository(private val database: ServiceDatabase, private val maxNewPerDay: Int) {
    suspend fun find(key: String): Cover? = database.query {
        Covers.selectAll().where { Covers.key eq key }.singleOrNull()?.toCover()
    }

    /**
     * Stores the file and the row. An existing row stays. The lock keeps a deletion of the same cover away, so a row always has its file.
     *
     * @param accountId the account of an upload, or `null` for a cover from a source
     * @param writeFile does nothing when the file exists
     */
    suspend fun store(cover: Cover, accountId: String?, writeFile: () -> Unit) {
        database.write {
            if (accountId != null) {
                requireAccountAlone(accountId)
                requirePlaceToday(accountId, cover.key)
            }
            shareCovers()
            writeFile()
            Covers.insertIgnore {
                it[key] = cover.key
                it[contentType] = cover.contentType
                it[width] = cover.width
                it[height] = cover.height
                it[dominantColors] = cover.dominantColors
            }
            if (accountId != null) {
                CoverUploads.insertIgnore {
                    it[CoverUploads.accountId] = accountId
                    it[coverKey] = cover.key
                }
                // The reader wants this cover again, so it isn't one of the unused ones.
                CoverUploads.update({ (CoverUploads.accountId eq accountId) and (CoverUploads.coverKey eq cover.key) }) { it[unusedSince] = null }
            }
        }
    }

    /** A cover that the account already uploaded needs no new place, so it has no limit. */
    private fun requirePlaceToday(accountId: String, key: String) {
        val ofAccount = CoverUploads.accountId eq accountId
        if (CoverUploads.selectAll().where { ofAccount and (CoverUploads.coverKey eq key) }.any()) return
        val dayAgo = (Clock.System.now() - 1.days).toSql()
        val uploaded = CoverUploads.selectAll().where { ofAccount and (CoverUploads.uploadedAt greater dayAgo) }.count()
        if (uploaded >= maxNewPerDay) {
            throw CatalogException(
                Kind.BUSY,
                "The account added $uploaded covers in the last 24 hours.",
                Refusal(RefusalReason.COVERS_OF_THE_DAY, max = maxNewPerDay),
            )
        }
    }

    /** The keys of the covers that the account uploaded, in their order. */
    suspend fun uploadedBy(accountId: String): List<String> = database.query {
        CoverUploads.select(CoverUploads.coverKey)
            .where { CoverUploads.accountId eq accountId }
            .orderBy(CoverUploads.coverKey)
            .map { it[CoverUploads.coverKey] }
    }
}

/** The cover stays until the transaction ends. Returns `false` when it doesn't exist. */
internal fun JdbcTransaction.shareCover(key: String): Boolean {
    shareCovers()
    return Covers.select(Covers.key).where { Covers.key eq key }.any()
}

internal fun JdbcTransaction.requireCover(key: String) {
    if (!shareCover(key)) noCover()
}

internal fun ResultRow.toCover() = Cover(
    key = this[Covers.key],
    contentType = this[Covers.contentType],
    width = this[Covers.width],
    height = this[Covers.height],
    dominantColors = this[Covers.dominantColors],
)
