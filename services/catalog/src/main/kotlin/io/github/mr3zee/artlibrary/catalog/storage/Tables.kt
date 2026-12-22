package io.github.mr3zee.artlibrary.catalog.storage

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.core.java.javaUUID
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction

/**
 * Runs a transaction that changes data. Exposed repeats a failed transaction by default. When only the answer
 * of the commit is lost, the second run changes the data again.
 */
internal suspend fun <T> ServiceDatabase.write(block: JdbcTransaction.() -> T): T = query {
    maxAttempts = 1
    block()
}

internal object Works : Table("work") {
    val id = javaUUID("id")
    val bookSource = text("source")
    val sourceKey = text("source_key")
    val title = text("title")
    val authors = array<String>("authors")
}

internal object Covers : Table("cover") {
    val key = text("key")
    val contentType = text("content_type")
    val width = integer("width")
    val height = integer("height")
    val dominantColors = array<String>("dominant_colors")
}

internal object Editions : Table("edition") {
    val id = javaUUID("id")
    val createdOrder = long("created_order").databaseGenerated()
    val workId = javaUUID("work_id")
    val bookSource = text("source")
    val sourceKey = text("source_key")
    val createdByAccountId = text("created_by_account_id").nullable()
    val isbn13 = text("isbn13").nullable()
    val title = text("title")
    val subtitle = text("subtitle").nullable()
    val authors = array<String>("authors")
    val publisher = text("publisher").nullable()
    val publishDate = text("publish_date").nullable()
    val pageCount = integer("page_count").nullable()
    val heightMm = integer("height_mm").nullable()
    val widthMm = integer("width_mm").nullable()
    val thicknessMm = integer("thickness_mm").nullable()
    val language = text("language").nullable()
    val coverKey = text("cover_key").references(Covers.key).nullable()
    val sourceCoverUrl = text("source_cover_url").nullable()
}

internal object EditionIsbns : Table("edition_isbn") {
    val isbn13 = text("isbn13")
    val editionId = javaUUID("edition_id")
}

internal object EditionAliases : Table("edition_alias") {
    val bookSource = text("source")
    val sourceKey = text("source_key")
    val editionId = javaUUID("edition_id")
}
