package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.valueOrNull
import io.github.mr3zee.artlibrary.sync.file.FileLimits
import io.github.mr3zee.artlibrary.sync.file.GoodreadsFile
import io.github.mr3zee.artlibrary.sync.file.readGoodreadsFile

private fun rating(quarters: Int): Rating = checkNotNull(Rating.ofQuarters(quarters).valueOrNull())

private fun date(year: Int, month: Int? = null, day: Int? = null): PartialDate = checkNotNull(PartialDate.of(year, month, day).valueOrNull())

/** The books of the test file, and two more: one with a value in each property and one with as few values as possible. */
fun factsForTest(): List<BookFacts> {
    val ofFile = (readGoodreadsFile(testFile("goodreads.csv"), FileLimits()) as GoodreadsFile.Books).rows.map { it.toFacts() }
    val full = BookFacts(
        details = BookDetails("Title \"of\"\n{a}, \\ book", listOf("Ä, B", "", "NULL", "C \"D\""), "Publisher", 1, -300, 0, "Binding"),
        isbn = ofFile.first().isbn,
        place = SuggestedPlace.SHELF,
        status = BuiltInStatus.POSTPONED,
        statusGroup = "group",
        format = BookFormat.AUDIOBOOK,
        shelves = listOf(SourceShelf("b", 3), SourceShelf("a", null), SourceShelf("c", 0)),
        reads = listOf(
            ImportedRead("2020/10/25", date(2020, 10, 25), rating(4), "Review 😀\n\nEnd"), ImportedRead("2019/3", date(2019, 3), rating(40), null),
            ImportedRead("2018", date(2018), null, ""), ImportedRead("", null, null, null),
        ),
        opinion = ImportedOpinion(rating(17), "Opinion"),
        privateNotes = "Notes",
        readCount = -1,
        marks = FactMark.entries.toSet(),
        original = OriginalValues("1", "2", "3", "4", "5"),
    )
    val empty = BookFacts(
        details = BookDetails("", emptyList(), null, null, null, null, null),
        isbn = null, place = SuggestedPlace.CART, status = null, statusGroup = null, format = null, shelves = emptyList(), reads = emptyList(), opinion = null,
        privateNotes = null, readCount = null, marks = emptySet(), original = OriginalValues("", "", "", "", ""),
    )
    val opinions = listOf(ImportedOpinion(rating(8), null), ImportedOpinion(null, "Only text")).map { empty.copy(opinion = it) }
    return ofFile + full + empty + opinions
}
