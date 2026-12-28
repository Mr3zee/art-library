package io.github.mr3zee.artlibrary.catalog.storage

import io.github.mr3zee.artlibrary.catalog.core.BatchResultState
import org.jetbrains.exposed.v1.core.Sequence
import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.core.java.javaUUID
import org.jetbrains.exposed.v1.javatime.timestampWithTimeZone
import java.time.OffsetDateTime
import java.time.ZoneOffset
import kotlin.time.Instant
import kotlin.time.toJavaInstant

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
    val createdAt = timestampWithTimeZone("created_at").databaseGenerated()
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

internal object IsbnBatches : Table("isbn_batch") {
    val id = javaUUID("id")
    val createdOrder = long("created_order").databaseGenerated()
    val accountId = text("account_id")
    val createdAt = timestampWithTimeZone("created_at")
    val canceled = bool("canceled")
    val clientKey = text("client_key").nullable()
}

internal object IsbnBatchItems : Table("isbn_batch_item") {
    val batchId = javaUUID("batch_id").references(IsbnBatches.id)
    val position = integer("position")
    val isbn13 = text("isbn13")
    val state = enumerationByName<BatchResultState>("state", 20)
    val bookSource = text("source")
    val attempts = integer("attempts")
    val splits = integer("splits")
    val unanswered = bool("unanswered")
    val editionId = javaUUID("edition_id").nullable()
    val version = long("version").databaseGenerated()

    /** Set [version] to its next value in each change that a client can see. */
    val versions = Sequence("isbn_batch_item_version")
}

internal object CoverDownloads : Table("cover_download") {
    val editionId = javaUUID("edition_id").references(Editions.id)
    val createdOrder = long("created_order").databaseGenerated()
    val attempts = integer("attempts").databaseGenerated()
}

internal object CoverUploads : Table("cover_upload") {
    val accountId = text("account_id")
    val coverKey = text("cover_key").references(Covers.key)
    val uploadedAt = timestampWithTimeZone("uploaded_at").databaseGenerated()
    val unusedSince = timestampWithTimeZone("unused_since").nullable()

    override val primaryKey = PrimaryKey(accountId, coverKey)
}

internal object DeletedAccounts : Table("deleted_account") {
    val accountId = text("account_id")
    val deletedAt = timestampWithTimeZone("deleted_at")

    override val primaryKey = PrimaryKey(accountId)
}

internal fun Instant.toSql(): OffsetDateTime = toJavaInstant().atOffset(ZoneOffset.UTC)
