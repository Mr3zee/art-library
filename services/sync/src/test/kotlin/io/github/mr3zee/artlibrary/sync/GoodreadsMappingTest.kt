package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.sync.file.FileLimits
import io.github.mr3zee.artlibrary.sync.file.GoodreadsFile
import io.github.mr3zee.artlibrary.sync.file.GoodreadsRow
import io.github.mr3zee.artlibrary.sync.file.readGoodreadsFile
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** One test for each rule of the tables under "Mapping" in `docs/import-sync.md`. The books and the reviews are invented. */
class GoodreadsMappingTest {
    private val row = GoodreadsRow(
        number = 2, bookId = "1", title = "A", author = "B C", additionalAuthors = "", isbn10 = "", isbn13 = "", rating = "0", publisher = "",
        binding = "", pages = "", yearPublished = "", originalYear = "", dateRead = "", shelves = "", shelvesWithPositions = "", exclusiveShelf = "read",
        review = "", spoiler = "", privateNotes = "", readCount = "", ownedCopies = "0",
    )

    // Shelves and statuses.

    @Test
    fun aBookToReadGoesToTheCart() {
        val facts = row.copy(exclusiveShelf = "to-read").toFacts()
        assertEquals(listOf<Any?>(SuggestedPlace.CART, null, null), listOf(facts.place, facts.status, facts.statusGroup))
    }

    @Test
    fun anOwnedBookToReadGoesToAShelf() {
        val facts = row.copy(exclusiveShelf = "to-read", ownedCopies = "1").toFacts()
        assertEquals(SuggestedPlace.SHELF to BuiltInStatus.NOT_STARTED, facts.place to facts.status)
    }

    @Test
    fun eachKnownShelfIsAStatus() {
        val statuses = mapOf(
            "currently-reading" to BuiltInStatus.IN_PROGRESS, "read" to BuiltInStatus.FINISHED, "did-not-finish" to BuiltInStatus.DROPPED,
            "DNF" to BuiltInStatus.DROPPED, "abandoned" to BuiltInStatus.DROPPED, "paused" to BuiltInStatus.POSTPONED, "On Hold" to BuiltInStatus.POSTPONED,
            "on_hold" to BuiltInStatus.POSTPONED,
        )
        for ((shelf, status) in statuses) {
            val facts = row.copy(exclusiveShelf = shelf).toFacts()
            assertEquals(listOf<Any?>(SuggestedPlace.SHELF, status, null), listOf(facts.place, facts.status, facts.statusGroup), shelf)
        }
    }

    @Test
    fun theUserSelectsTheStatusForAnotherShelf() {
        val facts = row.copy(exclusiveShelf = "Someday").toFacts()
        assertEquals(listOf<Any?>(SuggestedPlace.SHELF, null, "Someday"), listOf(facts.place, facts.status, facts.statusGroup))
    }

    @Test
    fun keepsTheOtherShelvesInTheirOrder() {
        val facts = row.copy(shelves = "poetry, read, art", shelvesWithPositions = "art (#2), read (#9), poetry (#1), new").toFacts()
        assertEquals(listOf(SourceShelf("poetry", 1), SourceShelf("art", 2), SourceShelf("new", null)), facts.shelves)
    }

    @Test
    fun theFormatComesFromTheBinding() {
        val formats = mapOf(
            "Paperback" to BookFormat.PAPER, "Mass Market Paperback" to BookFormat.PAPER, "Hardcover" to BookFormat.PAPER, "Kindle Edition" to BookFormat.EBOOK,
            "ebook" to BookFormat.EBOOK, "Audible Audio" to BookFormat.AUDIOBOOK, "Audio CD" to BookFormat.AUDIOBOOK, "Unknown Binding" to null, "" to null,
        )
        for ((binding, format) in formats) assertEquals(format, row.copy(binding = binding).toFacts().format, binding)
    }

    // Ratings. `StarsTest` has the table.

    @Test
    fun marksARatingOutsideTheScale() {
        val facts = row.copy(rating = "7").toFacts()
        assertNull(facts.reads.single().rating)
        assertEquals(setOf(FactMark.WRONG_RATING), facts.marks)
        assertEquals("7", facts.original.stars)
    }

    // Reads and dates.

    @Test
    fun aReadHasThePrecisionOfItsDate() {
        for ((text, date) in mapOf("2020/10/25" to "2020-10-25", "2020/3" to "2020-03", "2015" to "2015")) {
            val facts = row.copy(dateRead = text).toFacts()
            assertEquals(date to text, facts.reads.single().let { it.date.toString() to it.id })
            assertEquals(emptySet(), facts.marks)
        }
    }

    @Test
    fun aReadBookWithoutADateHasAReadWithoutADate() {
        val facts = row.toFacts()
        assertEquals(listOf(ImportedRead("", null, null, null)), facts.reads)
        assertEquals(emptySet(), facts.marks)
    }

    @Test
    fun anUnreadableDateIsAReadWithoutADate() {
        for (text in listOf("2020/02/30", "last summer", "10/25/2020")) {
            val facts = row.copy(exclusiveShelf = "dnf", dateRead = text).toFacts()
            assertEquals(ImportedRead(text, null, null, null), facts.reads.single())
            assertEquals(setOf(FactMark.WRONG_DATE), facts.marks)
        }
    }

    @Test
    fun marksJanuary1() = assertEquals(setOf(FactMark.JANUARY_1), row.copy(dateRead = "2015/01/01").toFacts().marks)

    @Test
    fun inventsNoReads() {
        val facts = row.copy(dateRead = "2020/10/25", readCount = "3").toFacts()
        assertEquals(listOf(1, 3), listOf(facts.reads.size, facts.readCount))
        assertEquals(setOf(FactMark.MORE_READS), facts.marks)
        assertEquals(emptySet(), row.copy(readCount = "1").toFacts().marks)
    }

    // Reviews and private data.

    @Test
    fun theRatingAndTheReviewOfAReadBookBelongToTheRead() {
        for (shelf in listOf("read", "dnf", "currently-reading")) {
            val facts = row.copy(exclusiveShelf = shelf, dateRead = "2020/10/25", rating = "4", review = "Good").toFacts()
            assertEquals(listOf("8", "Good"), facts.reads.single().let { listOf(it.rating?.text, it.review) }, shelf)
            assertNull(facts.opinion, shelf)
        }
    }

    @Test
    fun withoutAReadTheyAreTheOpinion() {
        val facts = row.copy(exclusiveShelf = "dnf", rating = "2", review = "No").toFacts()
        assertEquals(emptyList(), facts.reads)
        assertEquals("4" to "No", facts.opinion?.rating?.text to facts.opinion?.review)
        assertEquals(emptySet(), facts.marks)
        assertNull(row.copy(exclusiveShelf = "dnf").toFacts().opinion)
    }

    @Test
    fun onTheCartTheyWaitInTheEntry() {
        val rated = row.copy(exclusiveShelf = "to-read", rating = "5").toFacts()
        assertEquals("10" to setOf(FactMark.WAITS_FOR_A_SHELF), rated.opinion?.rating?.text to rated.marks)
        val again = row.copy(exclusiveShelf = "to-read", dateRead = "2020/10/25", rating = "5").toFacts()
        assertEquals("10" to setOf(FactMark.WAITS_FOR_A_SHELF), again.reads.single().rating?.text to again.marks)
    }

    @Test
    fun aReviewIsTextWithASpoilerLine() {
        assertEquals("one\ntwo", row.copy(review = "<i>one</i><br/>two").toFacts().reads.single().review)
        assertEquals("Spoilers\none", row.copy(review = "one", spoiler = "true").toFacts().reads.single().review)
        assertNull(row.copy(spoiler = "true").toFacts().reads.single().review)
    }

    @Test
    fun cutsNoLongText() {
        val limit = LibraryLimits.REVIEW_MAX_LENGTH
        assertEquals(emptySet(), row.copy(review = "x".repeat(limit), privateNotes = "x".repeat(limit)).toFacts().marks)
        val facts = row.copy(review = "x".repeat(limit + 1), privateNotes = "y".repeat(limit + 1)).toFacts()
        assertEquals(setOf(FactMark.REVIEW_TOO_LONG, FactMark.PRIVATE_NOTES_TOO_LONG), facts.marks)
        assertEquals(limit + 1 to limit + 1, facts.reads.single().review?.length to facts.privateNotes?.length)
    }

    @Test
    fun privateNotesAreNeverAPartOfAReview() {
        val facts = row.copy(review = "public", privateNotes = "<b>secret</b>").toFacts()
        assertEquals("secret", facts.privateNotes)
        assertEquals("public", facts.reads.single().review)
        // Nothing else in the facts knows the notes.
        assertEquals(row.copy(review = "public").toFacts(), facts.copy(privateNotes = null))
        // Without a review, the notes don't become one.
        val alone = row.copy(exclusiveShelf = "dnf", privateNotes = "secret").toFacts()
        assertNull(alone.opinion)
    }

    // The match.

    @Test
    fun prefersTheIsbn13AndCountsAWrongOneAsMissing() {
        fun isbn(isbn13: String, isbn10: String) = row.copy(isbn13 = isbn13, isbn10 = isbn10).toFacts().let { it.isbn?.value to it.marks }
        assertEquals("9780306406157" to emptySet(), isbn("9780306406157", "0000000019"))
        assertEquals("9780306406157" to emptySet(), isbn("", "0306406152"))
        assertEquals("9780306406157" to emptySet(), isbn("9780306406150", "0306406152"))
        assertEquals(null to setOf(FactMark.WRONG_ISBN), isbn("9780306406150", ""))
        assertEquals(null to emptySet(), isbn("", ""))
    }

    @Test
    fun keepsTheFactsForADraft() {
        val file = assertIs<GoodreadsFile.Books>(readGoodreadsFile(testFile("goodreads.csv"), FileLimits()))
        val expected = BookDetails("The Glass Orchard (Orchard, #1)", listOf("Ida Fenn", "Tom Reed", "Ana Vale"), "Plum Press", 312, 2015, 1998, "Paperback")
        assertEquals(expected, file.rows.first().toFacts().details)
        assertTrue(file.rows.map { it.toFacts() }.none { FactMark.WRONG_RATING in it.marks || FactMark.WRONG_DATE in it.marks })
    }

    /** The file has fewer columns than others: no average rating, and nothing about the recommendation, the purchase, and the condition. */
    @Test
    fun takesAFileWithTheShortHeader() {
        val file = assertIs<GoodreadsFile.Books>(readGoodreadsFile(testFile("goodreads-short.csv"), FileLimits()))
        assertEquals(emptyList(), file.skipped)
        val (dropped, read, reading, cart, half) = file.rows.map { it.toFacts() }

        // The name of the shelf stays in the original values.
        assertEquals(SuggestedPlace.SHELF to BuiltInStatus.DROPPED, dropped.place to dropped.status)
        assertEquals("did-not-finish", dropped.original.exclusiveShelf)
        assertEquals(emptyList(), dropped.shelves)
        assertEquals(emptySet(), dropped.marks)

        // Three reads at the source, and one date. The date is before the day of the entry at the source.
        val only = read.reads.single()
        assertEquals(listOf("8", "A review", "2019-03-05"), listOf(only.rating?.text, only.review, only.date.toString()))
        assertEquals(listOf<Any?>("4.0", 3, "A note"), listOf(read.original.stars, read.readCount, read.privateNotes))
        assertEquals(setOf(FactMark.MORE_READS), read.marks)

        // The source counts the read that isn't finished.
        assertEquals(BuiltInStatus.IN_PROGRESS to emptyList(), reading.status to reading.reads)
        assertEquals(1 to setOf(FactMark.MORE_READS), reading.readCount to reading.marks)

        // Both ISBN columns are `=""`.
        assertEquals(SuggestedPlace.CART to null, cart.place to cart.isbn)
        assertEquals(emptySet(), cart.marks)

        assertEquals("7" to emptySet(), half.reads.single().rating?.text to half.marks)
    }
}
