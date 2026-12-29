package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.valueOrNull
import io.github.mr3zee.artlibrary.sync.file.GoodreadsRow
import io.github.mr3zee.artlibrary.sync.file.htmlToText

// The tables of "Mapping" in `docs/import-sync.md`.

fun GoodreadsRow.toFacts(): BookFacts {
    val marks = mutableSetOf<FactMark>()
    val shelf = shelfKey(exclusiveShelf)
    val place = if (shelf == TO_READ && (ownedCopies.toIntOrNull() ?: 0) <= 0) SuggestedPlace.CART else SuggestedPlace.SHELF
    val status = if (place == SuggestedPlace.CART) null else STATUSES[shelf]
    val stars = ratingOfStars(rating)
    if (stars.isWrong) marks += FactMark.WRONG_RATING
    val review = reviewText(marks)

    val finished = finishDate(marks)
    val hasRead = finished != null || FactMark.WRONG_DATE in marks || shelf == READ
    // The file has the date of one read at most, and the rating and the review belong to it.
    val reads = if (hasRead) listOf(ImportedRead(dateRead, finished, stars.rating, review)) else emptyList()
    val opinion = if (hasRead || stars.rating == null && review == null) null else ImportedOpinion(stars.rating, review)
    if (place == SuggestedPlace.CART && (hasRead || opinion != null)) marks += FactMark.WAITS_FOR_A_SHELF

    val count = readCount.toIntOrNull()
    if (count != null && count > reads.size) marks += FactMark.MORE_READS

    val notes = htmlToText(privateNotes).ifEmpty { null }
    if (notes != null && notes.length > LibraryLimits.PRIVATE_NOTES_MAX_LENGTH) marks += FactMark.PRIVATE_NOTES_TOO_LONG
    return BookFacts(
        details = details(),
        isbn = isbn(marks),
        place = place,
        status = status,
        statusGroup = exclusiveShelf.takeIf { shelf != TO_READ && shelf !in STATUSES },
        format = formatOf(binding),
        shelves = otherShelves(),
        reads = reads,
        opinion = opinion,
        privateNotes = notes,
        readCount = count,
        marks = marks,
        original = OriginalValues(isbn10, isbn13, rating, dateRead, exclusiveShelf),
    )
}

private const val TO_READ = "to-read"
private const val READ = "read"

private val STATUSES = mapOf(
    TO_READ to BuiltInStatus.NOT_STARTED,
    "currently-reading" to BuiltInStatus.IN_PROGRESS,
    READ to BuiltInStatus.FINISHED,
    "did-not-finish" to BuiltInStatus.DROPPED,
    "dnf" to BuiltInStatus.DROPPED,
    "abandoned" to BuiltInStatus.DROPPED,
    "paused" to BuiltInStatus.POSTPONED,
    "on-hold" to BuiltInStatus.POSTPONED,
)

/** Users write the names of their own shelves with spaces, hyphens, or underscores. */
private fun shelfKey(name: String): String = name.trim().lowercase().replace(Regex("[\\s_-]+"), "-")

/** ISBN-13 first, then ISBN-10. */
private fun GoodreadsRow.isbn(marks: MutableSet<FactMark>): Isbn13? {
    val written = listOf(isbn13, isbn10).filter { it.isNotEmpty() }
    val isbn = written.firstNotNullOfOrNull { (Isbn13.parse(it) as? IsbnParseResult.Valid)?.isbn }
    if (isbn == null && written.isNotEmpty()) marks += FactMark.WRONG_ISBN
    return isbn
}

private fun GoodreadsRow.reviewText(marks: MutableSet<FactMark>): String? {
    val text = htmlToText(review).ifEmpty { return null }
    val complete = if (spoiler.lowercase() in setOf("true", "yes", "1")) "$SPOILERS\n$text" else text
    if (complete.length > LibraryLimits.REVIEW_MAX_LENGTH) marks += FactMark.REVIEW_TOO_LONG
    return complete
}

/** The first line of a review with the spoiler flag. */
internal const val SPOILERS = "Spoilers"

private val DATE = Regex("([0-9]{4})(?:/([0-9]{1,2})(?:/([0-9]{1,2}))?)?")

private fun GoodreadsRow.finishDate(marks: MutableSet<FactMark>): PartialDate? {
    if (dateRead.isEmpty()) return null
    val parts = DATE.matchEntire(dateRead)?.groupValues?.drop(1)?.map { it.toIntOrNull() }
    val date = parts?.let { (year, month, day) -> PartialDate.of(checkNotNull(year), month, day).valueOrNull() }
    if (date == null) marks += FactMark.WRONG_DATE
    if (date?.month == 1 && date.day == 1) marks += FactMark.JANUARY_1
    return date
}

private val AUDIO = listOf("audio", "audible", "mp3")
private val EBOOK = listOf("ebook", "e-book", "kindle", "nook")
private val PAPER = listOf("paperback", "hardcover", "hardback", "board book", "library binding", "spiral-bound", "leather bound")

/** An unknown binding means no format. */
private fun formatOf(binding: String): BookFormat? {
    fun hasOneOf(words: List<String>) = words.any { binding.contains(it, ignoreCase = true) }
    return when {
        hasOneOf(AUDIO) -> BookFormat.AUDIOBOOK
        hasOneOf(EBOOK) -> BookFormat.EBOOK
        hasOneOf(PAPER) -> BookFormat.PAPER
        else -> null
    }
}

private val POSITION = Regex("(.+) \\(#([0-9]{1,9})\\)")

/** The column with the positions can be missing or have fewer shelves. The exclusive shelf is the status, so it isn't in the list. */
private fun GoodreadsRow.otherShelves(): List<SourceShelf> {
    val positions = names(shelvesWithPositions).associate { text ->
        POSITION.matchEntire(text)?.destructured?.let { (name, position) -> name to position.toInt() } ?: (text to null)
    }
    return (names(shelves) + positions.keys).distinct().filter { it != exclusiveShelf }.map { SourceShelf(it, positions[it]) }
}

private fun GoodreadsRow.details() = BookDetails(
    title = title,
    authors = (listOf(author.trim()) + names(additionalAuthors)).filter { it.isNotEmpty() }.distinct(),
    publisher = publisher.ifEmpty { null },
    pages = pages.toIntOrNull()?.takeIf { it > 0 },
    year = yearPublished.toIntOrNull(),
    originalYear = originalYear.toIntOrNull(),
    binding = binding.ifEmpty { null },
)

private fun names(text: String): List<String> = text.split(',').map { it.trim() }.filter { it.isNotEmpty() }
