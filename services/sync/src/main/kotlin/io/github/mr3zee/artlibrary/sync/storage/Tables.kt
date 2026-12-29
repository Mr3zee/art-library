package io.github.mr3zee.artlibrary.sync.storage

import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.sync.EntryChange
import io.github.mr3zee.artlibrary.sync.EntryState
import io.github.mr3zee.artlibrary.sync.RunResult
import io.github.mr3zee.artlibrary.sync.SourceKind
import io.github.mr3zee.artlibrary.sync.SuggestedPlace
import io.github.mr3zee.artlibrary.sync.file.RowProblem
import java.time.OffsetDateTime
import java.time.ZoneOffset
import kotlin.time.Instant
import kotlin.time.toJavaInstant
import kotlin.time.toKotlinInstant
import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.javatime.timestampWithTimeZone

// The migrations in `db/sync` create the tables and their constraints.

internal object SourceTable : Table("source") {
    val id = uuid("id")
    val accountId = uuid("account_id")
    val kind = enumerationByName<SourceKind>("kind", 20)

    override val primaryKey = PrimaryKey(id)
}

internal object RunTable : Table("run") {
    val id = uuid("id")
    val sourceId = uuid("source_id").references(SourceTable.id)
    val sequence = integer("sequence")
    val startedAt = timestampWithTimeZone("started_at")
    val endedAt = timestampWithTimeZone("ended_at")
    val fileHash = text("file_hash")
    val result = enumerationByName<RunResult>("result", 20)
    val isEncodingGuess = bool("is_encoding_guess")

    override val primaryKey = PrimaryKey(id)
}

internal object RunSkippedRowTable : Table("run_skipped_row") {
    val runId = uuid("run_id").references(RunTable.id)
    val position = integer("position")
    val rowNumber = integer("row_number")
    val problem = enumerationByName<RowProblem>("problem", 20)

    override val primaryKey = PrimaryKey(runId, position)
}

internal object EntryTable : Table("entry") {
    val id = uuid("id")
    val sourceId = uuid("source_id").references(SourceTable.id)
    val sourceKey = text("source_key")
    val sequence = integer("sequence")
    val state = enumerationByName<EntryState>("state", 20)
    val loadKey = text("load_key").nullable()
    val deliveryId = uuid("delivery_id").nullable()
    val lineId = uuid("line_id").nullable()

    override val primaryKey = PrimaryKey(id)
}

internal object RunEntryTable : Table("run_entry") {
    val runId = uuid("run_id").references(RunTable.id)
    val entryId = uuid("entry_id").references(EntryTable.id)
    val position = integer("position")
    val change = enumerationByName<EntryChange>("change", 20)

    override val primaryKey = PrimaryKey(runId, entryId)
}

internal object FactsTable : Table("entry_facts") {
    val entryId = uuid("entry_id").references(EntryTable.id)
    val isNew = bool("is_new")
    val title = text("title")
    val authors = array<String>("authors")
    val publisher = text("publisher").nullable()
    val pages = integer("pages").nullable()
    val year = integer("year").nullable()
    val originalYear = integer("original_year").nullable()
    val binding = text("binding").nullable()
    val isbn13 = text("isbn13").nullable()
    val place = enumerationByName<SuggestedPlace>("place", 20)
    val status = enumerationByName<BuiltInStatus>("status", 20).nullable()
    val statusGroup = text("status_group").nullable()
    val format = enumerationByName<BookFormat>("format", 20).nullable()
    val opinionRatingQuarters = integer("opinion_rating_quarters").nullable()
    val opinionReview = text("opinion_review").nullable()
    val privateNotes = text("private_notes").nullable()
    val readCount = integer("read_count").nullable()
    val marks = array<String>("marks")
    val originalIsbn10 = text("original_isbn10")
    val originalIsbn13 = text("original_isbn13")
    val originalStars = text("original_stars")
    val originalDateRead = text("original_date_read")
    val originalShelf = text("original_shelf")

    override val primaryKey = PrimaryKey(entryId, isNew)
}

internal object ReadTable : Table("entry_read") {
    val entryId = uuid("entry_id")
    val isNew = bool("is_new")
    val position = integer("position")
    val sourceKey = text("source_key")
    val date = text("date").nullable()
    val ratingQuarters = integer("rating_quarters").nullable()
    val review = text("review").nullable()

    override val primaryKey = PrimaryKey(entryId, isNew, position)
}

internal object ShelfTable : Table("entry_shelf") {
    val entryId = uuid("entry_id")
    val isNew = bool("is_new")
    val position = integer("position")
    val name = text("name")
    val placeOnShelf = integer("place_on_shelf").nullable()

    override val primaryKey = PrimaryKey(entryId, isNew, position)
}

internal object DeletedAccountTable : Table("deleted_account") {
    val accountId = uuid("account_id")
    val deletedAt = timestampWithTimeZone("deleted_at")

    override val primaryKey = PrimaryKey(accountId)
}

internal fun Instant.toSql(): OffsetDateTime = toJavaInstant().atOffset(ZoneOffset.UTC)

internal fun OffsetDateTime.toKotlin(): Instant = toInstant().toKotlinInstant()
