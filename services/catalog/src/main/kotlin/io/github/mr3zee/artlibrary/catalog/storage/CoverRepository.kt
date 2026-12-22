package io.github.mr3zee.artlibrary.catalog.storage

import io.github.mr3zee.artlibrary.catalog.core.Cover
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.insertIgnore
import org.jetbrains.exposed.v1.jdbc.selectAll

internal class CoverRepository(private val database: ServiceDatabase) {
    suspend fun find(key: String): Cover? = database.query {
        Covers.selectAll().where { Covers.key eq key }.singleOrNull()?.toCover()
    }

    /** Does nothing when the database has the cover. */
    suspend fun store(cover: Cover) {
        database.query {
            Covers.insertIgnore {
                it[key] = cover.key
                it[contentType] = cover.contentType
                it[width] = cover.width
                it[height] = cover.height
                it[dominantColors] = cover.dominantColors
            }
        }
    }
}

internal fun ResultRow.toCover() = Cover(
    key = this[Covers.key],
    contentType = this[Covers.contentType],
    width = this[Covers.width],
    height = this[Covers.height],
    dominantColors = this[Covers.dominantColors],
)
