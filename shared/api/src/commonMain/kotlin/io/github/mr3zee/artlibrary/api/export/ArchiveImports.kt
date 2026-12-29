package io.github.mr3zee.artlibrary.api.export

import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import kotlin.time.Instant
import kotlinx.serialization.Serializable

/**
 * `imports.json`: the files that the owner imported from other book services, and each book in them. A book is here also when it isn't in the room, because
 * nothing else in the archive has its reads, its review, and its private notes.
 */
@Serializable
data class ArchiveImports(
    /** The newest is first. */
    val runs: List<ArchiveImportRun>,
    /** In the order of the first import of each book. */
    val books: List<ArchiveImportedBook>,
)

enum class ArchiveImportSource { GOODREADS }

/** One imported file. The numbers count books. */
@Serializable
data class ArchiveImportRun(
    val source: ArchiveImportSource,
    val startedAt: Instant,
    val endedAt: Instant,
    val result: ArchiveImportResult,
    val new: Int,
    val changed: Int,
    val equal: Int,
    /** The rows that the import couldn't read. */
    val skippedRows: List<ArchiveSkippedRow>,
    /** Letters with accents can be wrong. */
    val encodingIsAGuess: Boolean,
)

enum class ArchiveImportResult { COMPLETE, SAME_FILE }

/** @property row the number that a spreadsheet shows */
@Serializable
data class ArchiveSkippedRow(val row: Int, val problem: ArchiveRowProblem)

enum class ArchiveRowProblem { OPEN_QUOTE, FIELD_TOO_LONG, WRONG_COLUMN_COUNT, NO_ID, ID_TWICE }

/**
 * @property key the ID of the book at the source
 * @property facts the values that the owner has, or can have, in the room
 * @property newFacts newer values of the source that the owner didn't answer yet
 */
@Serializable
data class ArchiveImportedBook(
    val source: ArchiveImportSource,
    val key: String,
    val state: ArchiveImportState,
    val facts: ArchiveImportedFacts,
    val newFacts: ArchiveImportedFacts? = null,
)

/** `IN_CRATE`: the book waits on the porter's trolley. `LEFT_OUT`: the owner didn't want it. `REMOVED_HERE`: the owner removed it from the room. */
enum class ArchiveImportState { MATCHING, IN_CRATE, PLACED, LEFT_OUT, REMOVED_HERE }

@Serializable
data class ArchiveImportedFacts(
    val title: String,
    val authors: List<String>,
    val publisher: String? = null,
    val pages: Int? = null,
    val year: Int? = null,
    /** The year of the first publication. */
    val originalYear: Int? = null,
    /** The text of the source. */
    val binding: String? = null,
    val isbn13: String? = null,
    /** Where the import proposes to put the book. */
    val place: ArchiveImportPlace,
    val status: BuiltInStatus? = null,
    /** The shelf of the source that the import has no status for. */
    val unknownStatus: String? = null,
    val format: BookFormat? = null,
    val shelves: List<ArchiveSourceShelf>,
    /** The latest one is first. */
    val reads: List<ArchiveImportedRead>,
    /** The rating and the review of a book without a finished read. */
    val opinion: ArchiveOpinion? = null,
    val privateNotes: String? = null,
    /** As the source counts. */
    val readCount: Int? = null,
    val marks: List<ArchiveImportMark>,
    val original: ArchiveOriginalValues,
)

enum class ArchiveImportPlace { CART, SHELF }

/** @property position the place of the book on this shelf at the source */
@Serializable
data class ArchiveSourceShelf(val name: String, val position: Int? = null)

/** @property date `2015`, `2015-03`, or `2015-03-14` */
@Serializable
data class ArchiveImportedRead(val date: String? = null, val ratingQuarters: Int? = null, val review: String? = null)

/** What the owner has to know about the values. */
enum class ArchiveImportMark {
    WRONG_ISBN, WRONG_RATING, WRONG_DATE, JANUARY_1, MORE_READS, REVIEW_TOO_LONG, PRIVATE_NOTES_TOO_LONG, WAITS_FOR_A_SHELF
}

/** The texts of the source for the values that the import converts. */
@Serializable
data class ArchiveOriginalValues(val isbn10: String, val isbn13: String, val stars: String, val dateRead: String, val exclusiveShelf: String)

internal fun ArchiveImportedBook.withoutPrivateNotes() =
    copy(facts = facts.withoutPrivateNotes(), newFacts = newFacts?.withoutPrivateNotes())

/** Also without the mark, because it says that there was a note. */
private fun ArchiveImportedFacts.withoutPrivateNotes() =
    copy(privateNotes = null, marks = marks - ArchiveImportMark.PRIVATE_NOTES_TOO_LONG)
