package io.github.mr3zee.artlibrary.sync.storage

import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.valueOrNull
import io.github.mr3zee.artlibrary.sync.BookDetails
import io.github.mr3zee.artlibrary.sync.BookFacts
import io.github.mr3zee.artlibrary.sync.FactMark
import io.github.mr3zee.artlibrary.sync.ImportEntry
import io.github.mr3zee.artlibrary.sync.ImportedOpinion
import io.github.mr3zee.artlibrary.sync.ImportedRead
import io.github.mr3zee.artlibrary.sync.OriginalValues
import io.github.mr3zee.artlibrary.sync.SourceShelf
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.JoinType
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.jdbc.batchInsert
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.select

/** An entry has one row of facts, or two: see `entry_facts` in the migration. */
internal data class FactsKey(val entryId: Uuid, val isNew: Boolean)

private const val PART = 1_000

internal fun readFacts(sourceId: Uuid): Map<FactsKey, BookFacts> {
    val reads = ReadTable.join(EntryTable, JoinType.INNER, ReadTable.entryId, EntryTable.id).select(ReadTable.columns)
        .where { EntryTable.sourceId eq sourceId }.orderBy(ReadTable.position)
        .groupBy({ FactsKey(it[ReadTable.entryId], it[ReadTable.isNew]) }, ::toRead)
    val shelves = ShelfTable.join(EntryTable, JoinType.INNER, ShelfTable.entryId, EntryTable.id).select(ShelfTable.columns)
        .where { EntryTable.sourceId eq sourceId }.orderBy(ShelfTable.position)
        .groupBy({ FactsKey(it[ShelfTable.entryId], it[ShelfTable.isNew]) }, { SourceShelf(it[ShelfTable.name], it[ShelfTable.placeOnShelf]) })
    return (FactsTable innerJoin EntryTable).select(FactsTable.columns).where { EntryTable.sourceId eq sourceId }.associate { row ->
        val key = FactsKey(row[FactsTable.entryId], row[FactsTable.isNew])
        key to toFacts(row, reads[key].orEmpty(), shelves[key].orEmpty())
    }
}

/** Replaces the facts of the entries. */
internal fun storeFacts(entries: List<ImportEntry>) {
    // The reads and the shelves go with the facts.
    for (part in entries.chunked(PART)) FactsTable.deleteWhere { entryId inList part.map { it.id } }
    val facts = entries.flatMap { entry ->
        listOfNotNull(FactsKey(entry.id, isNew = false) to entry.facts, entry.newFacts?.let { FactsKey(entry.id, isNew = true) to it })
    }
    FactsTable.batchInsert(facts, shouldReturnGeneratedValues = false) { (key, facts) ->
        this[FactsTable.entryId] = key.entryId
        this[FactsTable.isNew] = key.isNew
        this[FactsTable.title] = facts.details.title
        this[FactsTable.authors] = facts.details.authors
        this[FactsTable.publisher] = facts.details.publisher
        this[FactsTable.pages] = facts.details.pages
        this[FactsTable.year] = facts.details.year
        this[FactsTable.originalYear] = facts.details.originalYear
        this[FactsTable.binding] = facts.details.binding
        this[FactsTable.isbn13] = facts.isbn?.value
        this[FactsTable.place] = facts.place
        this[FactsTable.status] = facts.status
        this[FactsTable.statusGroup] = facts.statusGroup
        this[FactsTable.format] = facts.format
        this[FactsTable.opinionRatingQuarters] = facts.opinion?.rating?.quarters
        this[FactsTable.opinionReview] = facts.opinion?.review
        this[FactsTable.privateNotes] = facts.privateNotes
        this[FactsTable.readCount] = facts.readCount
        this[FactsTable.marks] = facts.marks.map { it.name }
        this[FactsTable.originalIsbn10] = facts.original.isbn10
        this[FactsTable.originalIsbn13] = facts.original.isbn13
        this[FactsTable.originalStars] = facts.original.stars
        this[FactsTable.originalDateRead] = facts.original.dateRead
        this[FactsTable.originalShelf] = facts.original.exclusiveShelf
    }
    val reads = facts.flatMap { (key, facts) -> facts.reads.withIndex().map { key to it } }
    ReadTable.batchInsert(reads, shouldReturnGeneratedValues = false) { (key, read) ->
        this[ReadTable.entryId] = key.entryId
        this[ReadTable.isNew] = key.isNew
        this[ReadTable.position] = read.index
        this[ReadTable.sourceKey] = read.value.id
        this[ReadTable.date] = read.value.date?.toString()
        this[ReadTable.ratingQuarters] = read.value.rating?.quarters
        this[ReadTable.review] = read.value.review
    }
    val shelves = facts.flatMap { (key, facts) -> facts.shelves.withIndex().map { key to it } }
    ShelfTable.batchInsert(shelves, shouldReturnGeneratedValues = false) { (key, shelf) ->
        this[ShelfTable.entryId] = key.entryId
        this[ShelfTable.isNew] = key.isNew
        this[ShelfTable.position] = shelf.index
        this[ShelfTable.name] = shelf.value.name
        this[ShelfTable.placeOnShelf] = shelf.value.position
    }
}

private fun toFacts(row: ResultRow, reads: List<ImportedRead>, shelves: List<SourceShelf>): BookFacts {
    val rating = row[FactsTable.opinionRatingQuarters]?.let(::toRating)
    val review = row[FactsTable.opinionReview]
    return BookFacts(
        details = BookDetails(
            title = row[FactsTable.title],
            authors = row[FactsTable.authors],
            publisher = row[FactsTable.publisher],
            pages = row[FactsTable.pages],
            year = row[FactsTable.year],
            originalYear = row[FactsTable.originalYear],
            binding = row[FactsTable.binding],
        ),
        isbn = row[FactsTable.isbn13]?.let(::toIsbn),
        place = row[FactsTable.place],
        status = row[FactsTable.status],
        statusGroup = row[FactsTable.statusGroup],
        format = row[FactsTable.format],
        shelves = shelves,
        reads = reads,
        opinion = if (rating == null && review == null) null else ImportedOpinion(rating, review),
        privateNotes = row[FactsTable.privateNotes],
        readCount = row[FactsTable.readCount],
        marks = row[FactsTable.marks].mapTo(mutableSetOf(), FactMark::valueOf),
        original = OriginalValues(
            isbn10 = row[FactsTable.originalIsbn10],
            isbn13 = row[FactsTable.originalIsbn13],
            stars = row[FactsTable.originalStars],
            dateRead = row[FactsTable.originalDateRead],
            exclusiveShelf = row[FactsTable.originalShelf],
        ),
    )
}

private fun toRead(row: ResultRow) = ImportedRead(
    id = row[ReadTable.sourceKey],
    date = row[ReadTable.date]?.let { checkNotNull(PartialDate.parse(it).valueOrNull()) { "A stored date isn't valid." } },
    rating = row[ReadTable.ratingQuarters]?.let(::toRating),
    review = row[ReadTable.review],
)

private fun toRating(quarters: Int): Rating = checkNotNull(Rating.ofQuarters(quarters).valueOrNull()) { "A stored rating isn't valid." }

private fun toIsbn(text: String): Isbn13 = checkNotNull(Isbn13.parse(text) as? IsbnParseResult.Valid) { "A stored ISBN isn't valid." }.isbn
