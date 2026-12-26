package io.github.mr3zee.artlibrary.catalog.storage

import io.github.mr3zee.artlibrary.catalog.core.Cover
import io.github.mr3zee.artlibrary.catalog.core.noCover
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.insertIgnore
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update

internal class CoverRepository(private val database: ServiceDatabase) {
    suspend fun find(key: String): Cover? = database.query {
        Covers.selectAll().where { Covers.key eq key }.singleOrNull()?.toCover()
    }

    /**
     * Stores the file and the row. An existing row stays. The lock keeps a deletion of the same cover away, so a row always has its file.
     *
     * @param accountId the account of an upload, or `null` for a cover from a source
     * @param copiedFromFriend see `UploadCoverRequest` in `catalog.proto`
     * @param writeFile does nothing when the file exists
     */
    suspend fun store(cover: Cover, accountId: String?, copiedFromFriend: Boolean, writeFile: () -> Unit) {
        database.write {
            accountId?.let { requireAccount(it) }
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
                    it[CoverUploads.copiedFromFriend] = copiedFromFriend
                }
                // An own upload stays an own upload, also after a copy of the same image.
                if (!copiedFromFriend) {
                    CoverUploads.update({ (CoverUploads.accountId eq accountId) and (CoverUploads.coverKey eq cover.key) }) {
                        it[CoverUploads.copiedFromFriend] = false
                    }
                }
            }
        }
    }

    /** The keys of the covers that the account uploaded itself, in their order. */
    suspend fun uploadedBy(accountId: String): List<String> = database.query {
        CoverUploads.select(CoverUploads.coverKey)
            .where { (CoverUploads.accountId eq accountId) and (CoverUploads.copiedFromFriend eq false) }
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
