package io.github.mr3zee.artlibrary.sync.file

import io.github.mr3zee.artlibrary.sync.testFile
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue

/** The files here are invented: no real person wrote a review in them. */
class GoodreadsFileTest {
    private val header = "Book Id,Title,ISBN,ISBN13,Exclusive Shelf,My Review"

    private fun books(text: String): GoodreadsFile.Books = assertIs(readGoodreadsFile(text.toByteArray(), FileLimits()))

    private fun problemOf(file: ByteArray): FileProblem = assertIs<GoodreadsFile.Refused>(readGoodreadsFile(file, FileLimits())).problem

    @Test
    fun readsAnExport() {
        val file = assertIs<GoodreadsFile.Books>(readGoodreadsFile(testFile("goodreads.csv"), FileLimits()))
        assertEquals(emptyList(), file.skipped)
        assertFalse(file.isEncodingGuess)
        assertEquals(listOf("101", "102", "103"), file.rows.map { it.bookId })
        val expected = GoodreadsRow(
            number = 2, bookId = "101", title = "The Glass Orchard (Orchard, #1)", author = "Ida Fenn", additionalAuthors = "Tom Reed, Ana Vale",
            isbn10 = "0000000019", isbn13 = "9780000000019", rating = "4", publisher = "Plum Press", binding = "Paperback", pages = "312",
            yearPublished = "2015", originalYear = "1998", dateRead = "2020/10/25", shelves = "favorites, poetry",
            shelvesWithPositions = "favorites (#3), poetry (#1)", exclusiveShelf = "read",
            review = "A <b>fine</b> book.<br/><br/>I said \"yes\", twice.", spoiler = "", privateNotes = "Bought in the <i>old</i> shop.",
            readCount = "1", ownedCopies = "1",
        )
        assertEquals(expected, file.rows[0])
        assertEquals("Zwölf Brücken", file.rows[1].title)
        assertEquals("" to "9780000000026", file.rows[1].isbn10 to file.rows[1].isbn13)
    }

    @Test
    fun removesOnlyTheExactFormulaFromAnIsbn() {
        val rows = books("$header\n1,=\"A\",=\"012\",\"=\"\"978\"\"\",read,=1+1\n2,B,=HYPERLINK(1),+5,read,").rows
        assertEquals("012" to "978", rows[0].isbn10 to rows[0].isbn13)
        assertEquals("=\"A\"" to "=1+1", rows[0].title to rows[0].review)
        assertEquals("=HYPERLINK(1)" to "+5", rows[1].isbn10 to rows[1].isbn13)
    }

    @Test
    fun readsColumnsByNameInEachOrder() {
        val row = books("Exclusive Shelf,New Column,title,BOOK ID\nread,x,A,7").rows.single()
        assertEquals(listOf("7", "A", "read", ""), listOf(row.bookId, row.title, row.exclusiveShelf, row.review))
    }

    @Test
    fun keepsLineBreaksInsideAFieldAndTakesEachLineEnd() {
        val rows = books("$header\r\n1,A,,,read,\"one\r\ntwo\"\r\n\r\n2,B,,,read,\r3,C,,,read,x").rows
        assertEquals(listOf("one\r\ntwo", "", "x"), rows.map { it.review })
        // The empty line has a number too, as in a spreadsheet.
        assertEquals(listOf(2, 4, 5), rows.map { it.number })
    }

    @Test
    fun skipsABadRowAndSaysWhy() {
        val long = "x".repeat(FileLimits.MAX_FIELD_LENGTH + 1)
        val file = books("$header\n1,A,,,read,\n2,B,,,read\n3,C,,,read,,\n,D,,,read,\n4,E,,,read,$long\n5,F,,,read,\n6,G,,,read,\"open\n7,H,,,read,")
        assertEquals(listOf("1", "5"), file.rows.map { it.bookId })
        val expected = listOf(
            3 to RowProblem.WRONG_COLUMN_COUNT, 4 to RowProblem.WRONG_COLUMN_COUNT, 5 to RowProblem.NO_ID, 6 to RowProblem.FIELD_TOO_LONG,
            8 to RowProblem.OPEN_QUOTE,
        )
        assertEquals(expected, file.skipped.map { it.number to it.problem })
    }

    @Test
    fun aFieldCanHaveTheMaximumLength() {
        val longest = "x".repeat(FileLimits.MAX_FIELD_LENGTH)
        assertEquals(longest, books("$header\n1,A,,,read,$longest").rows.single().review)
    }

    @Test
    fun oneIdIsOneBook() {
        val file = books("$header\n1,A,,,read,\n1,A,,,read,\n1,A,,,read,other")
        assertEquals(listOf(2), file.rows.map { it.number })
        assertEquals(listOf(SkippedRow(4, RowProblem.ID_TWICE)), file.skipped)
    }

    @Test
    fun readsOtherEncodings() {
        val text = "$header\n1,Brücken,,,read,"
        for (charset in listOf("UTF-8", "UTF-16")) {
            val file = assertIs<GoodreadsFile.Books>(readGoodreadsFile(text.toByteArray(charset(charset)), FileLimits()))
            assertEquals("Brücken" to false, file.rows.single().title to file.isEncodingGuess, charset)
        }
        assertEquals("1", books("\uFEFF$text").rows.single().bookId)
        val old = assertIs<GoodreadsFile.Books>(readGoodreadsFile(text.toByteArray(charset("windows-1252")), FileLimits()))
        assertEquals("Brücken", old.rows.single().title)
        assertTrue(old.isEncodingGuess)
    }

    @Test
    fun refusesWhatIsNoExport() {
        assertEquals(FileProblem.OTHER_FORMAT, problemOf(ByteArray(0)))
        assertEquals(FileProblem.OTHER_FORMAT, problemOf("Title,Authors,Read Status\nA,B,read".toByteArray()))
        assertEquals(FileProblem.OTHER_FORMAT, problemOf("Book Id\tTitle\n1\tA".toByteArray()))
        assertEquals(FileProblem.OTHER_FORMAT, problemOf("\"Book Id,Title,Exclusive Shelf\n1,A,read".toByteArray()))
        assertEquals(FileProblem.NOT_TEXT, problemOf(byteArrayOf(0x50, 0x4B, 3, 4, 0)))
        assertEquals(FileProblem.NOT_TEXT, problemOf(byteArrayOf(0xD0.toByte(), 0xCF.toByte(), 0x11, 0xE0.toByte(), 0)))
    }

    @Test
    fun refusesAFileOverTheLimits() {
        assertEquals(FileProblem.TOO_LARGE, problemOf(ByteArray(FileLimits().maxBytes + 1) { 'x'.code.toByte() }))
        assertEquals(FileProblem.TOO_LARGE, problemOf(("$header," + ",".repeat(1_000_000)).toByteArray()))
        fun rows(count: Int) = header + (1..count).joinToString("") { "\n$it,A,,,read," }
        assertEquals(FileLimits().maxRows, books(rows(FileLimits().maxRows)).rows.size)
        assertEquals(FileProblem.TOO_LARGE, problemOf(rows(FileLimits().maxRows + 1).toByteArray()))
    }

    @Test
    fun theInstanceSetsTheLimits() {
        val text = "$header\n1,A,,,read,\n2,B,,,read,"
        val exact = FileLimits(maxBytes = text.length, maxRows = 2, maxColumns = header.split(',').size)
        fun read(limits: FileLimits) = readGoodreadsFile(text.toByteArray(), limits)
        assertEquals(2, assertIs<GoodreadsFile.Books>(read(exact)).rows.size)
        for (smaller in listOf(exact.copy(maxBytes = exact.maxBytes - 1), exact.copy(maxRows = 1), exact.copy(maxColumns = exact.maxColumns - 1))) {
            assertEquals(FileProblem.TOO_LARGE, assertIs<GoodreadsFile.Refused>(read(smaller)).problem, "$smaller")
        }
    }
}
