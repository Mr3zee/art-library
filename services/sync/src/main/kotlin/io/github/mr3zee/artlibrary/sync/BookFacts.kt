package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.Rating

// The classes here hold private data. So `toString` has only the name of the class, and no log and no exception can get a text of the user.

/** Where the import proposes to put a book. The user decides. */
enum class SuggestedPlace { CART, SHELF }

/** What the packing slip tells the user about one book. */
enum class FactMark {
    /** The source has an ISBN with a mistake. It counts as missing. */
    WRONG_ISBN,

    /** The rating is outside the scale of the source. It counts as missing. */
    WRONG_RATING,

    /** The import can't read the date. The read has no date. */
    WRONG_DATE,

    /** The source can write January 1 for a date with only a year. */
    JANUARY_1,

    /** The source counts more reads than it has dates. The import invents no reads. */
    MORE_READS,

    /** The user shortens the text before the library can take it. The text here is complete. */
    REVIEW_TOO_LONG,
    PRIVATE_NOTES_TOO_LONG,

    /** A book on the cart has no reads, no rating, and no review. The entry keeps them until the book goes to a shelf. */
    WAITS_FOR_A_SHELF,
}

/** The book as the source describes it: for the draft of an edition, and for the match by title and author. */
data class BookDetails(
    val title: String,
    val authors: List<String>,
    val publisher: String?,
    val pages: Int?,
    val year: Int?,
    val originalYear: Int?,
    val binding: String?,
) {
    override fun toString(): String = "BookDetails"
}

/** @property position `null` when the source doesn't say it */
data class SourceShelf(val name: String, val position: Int?) {
    override fun toString(): String = "SourceShelf"
}

/**
 * @property id the date at the source, or an empty text. When a book has one read before and after a change of the date, the read keeps its ID.
 * @property date `null`: the user finished the book, and the date isn't known
 */
data class ImportedRead(val id: String, val date: PartialDate?, val rating: Rating?, val review: String?) {
    override fun toString(): String = "ImportedRead"
}

/** The rating and the review of a book without a finished read. At least one of them isn't `null`. */
data class ImportedOpinion(val rating: Rating?, val review: String?) {
    override fun toString(): String = "ImportedOpinion"
}

/** The texts of the source for the values that the import converts. So a conversion never looks like a change at the source. */
data class OriginalValues(val isbn10: String, val isbn13: String, val stars: String, val dateRead: String, val exclusiveShelf: String) {
    override fun toString(): String = "OriginalValues"
}

/**
 * All that a source knows about one book, in the terms of the library.
 *
 * @property status `null` on the cart, and for a shelf that the import doesn't know: see [statusGroup]
 * @property statusGroup the exclusive shelf of the source, when the user selects one status for all books on it
 * @property shelves the other shelves of the source, in its order
 * @property reads the latest one is first
 * @property privateNotes only the owner ever sees them. They are never a part of a review, because friends see the reviews.
 * @property readCount as the source counts
 */
data class BookFacts(
    val details: BookDetails,
    val isbn: Isbn13?,
    val place: SuggestedPlace,
    val status: BuiltInStatus?,
    val statusGroup: String?,
    val format: BookFormat?,
    val shelves: List<SourceShelf>,
    val reads: List<ImportedRead>,
    val opinion: ImportedOpinion?,
    val privateNotes: String?,
    val readCount: Int?,
    val marks: Set<FactMark>,
    val original: OriginalValues,
) {
    override fun toString(): String = "BookFacts"
}
