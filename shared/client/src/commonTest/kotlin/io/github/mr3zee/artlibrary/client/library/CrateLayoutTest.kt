package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.domain.BookLook
import kotlinx.coroutines.test.runTest
import kotlin.math.roundToInt
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class CrateLayoutTest {
    private val shape = CrateShape()

    private fun book(id: String, thicknessMm: Int, heightMm: Int = 205): BookFace {
        val look = BookLook.of(thicknessMm, pageCount = null, heightMm = 205, dominantColors = emptyList(), seed = id).copy(heightMm = heightMm)
        return BookFace(id, edition = null, look = look, ribbon = null, format = null, reads = emptyList())
    }

    private fun books(vararg thicknesses: Int) = thicknesses.mapIndexed { index, mm -> book("$index", mm) }

    /** The first book that doesn't fit ends the count. */
    private fun CrateShape.count(next: () -> BookFace): Int {
        val books = mutableListOf<BookFace>()
        while (true) {
            val book = next()
            if (!arrange(books).fits(book)) return books.size
            books += book
        }
    }

    @Test
    fun theOldestBookStandsAtTheRightWall() {
        val layout = shape.arrange(books(20, 30))
        assertEquals(listOf("0" to 1459, "1" to 1156), layout.slots.map { it.itemId to (it.offsetMm * 10).roundToInt() })
        assertEquals(114.3, layout.freeMm, 1e-9)
        assertFalse(layout.isFull)
        // The others slide together, so the free space is in one piece.
        assertEquals(1359, (shape.arrange(books(20, 30).drop(1)).slots.single().offsetMm * 10).roundToInt())
        assertEquals(164.9, shape.arrange(emptyList()).freeMm, 1e-9)
    }

    /** P-124: the wide crate has space for about 7 typical books. */
    @Test
    fun holdsAboutSevenTypicalBooks() {
        val random = Random(1)
        val counts = List(2_000) { shape.count { random.nextLong().toString().let { book(it, BookLook.of(null, null, null, emptyList(), it).thicknessMm) } } }
        val average = counts.average()
        assertTrue(average in 6.5..8.0, "$average")
        assertTrue(counts.count { it in 6..9 } > 1_900, "${counts.groupingBy { it }.eachCount()}")
    }

    @Test
    fun hasALimitForEachThickness() {
        fun count(thicknessMm: Int) = shape.count { book("x", thicknessMm) }
        assertEquals(listOf(26, 11, 7, 5, 2), listOf(6, 14, 22, 30, 80).map(::count))
    }

    @Test
    fun isFullWithoutSpaceForTheThinnestBook() {
        // 164.9 - 158 - 0.6 = 6.3
        val space = shape.arrange(books(79, 79))
        assertEquals(6.3, space.freeMm, 1e-9)
        assertFalse(space.isFull)
        assertTrue(space.fits(book("x", 6)))
        assertFalse(space.fits(book("x", 7)))
        val full = shape.arrange(books(79, 80))
        assertEquals(5.3, full.freeMm, 1e-9)
        assertTrue(full.isFull)
        assertFalse(full.fits(book("x", 6)))
    }

    @Test
    fun aBookCanFillTheLastMillimeter() {
        val narrow = CrateShape(innerMm = 45.7)
        assertTrue(narrow.arrange(books(10, 10)).fits(book("2", 20)))
        val layout = narrow.arrange(books(10, 10, 20))
        assertEquals(listOf(10, 10, 20), layout.slots.map { it.thicknessMm })
        assertEquals(1.0, layout.slots.last().offsetMm, 1e-6)
        assertEquals(0.0, layout.freeMm)
    }

    /** From this height, a book meets the lever of the bookcase on its way to the left end. */
    @Test
    fun aVeryTallBookNeedsSpaceAtTheLeft() {
        assertTrue(shape.arrange(emptyList()).fits(book("x", 80, 262)))
        // The place of the next book ends at 165.9 - 30.3 - 30.3 = 105.3.
        val layout = shape.arrange(books(30, 30, 25))
        assertTrue(layout.fits(book("x", 63, 243)))
        assertFalse(layout.fits(book("x", 64, 243)))
        assertTrue(layout.fits(book("x", 79, 242)))
        assertFalse(layout.fits(book("x", 80, 242)))
    }

    /** A wide book stands between the posts of the corners, also when it is alone. */
    @Test
    fun aWideBookStandsBetweenThePosts() {
        fun wide(id: String, thicknessMm: Int, widthMm: Int) = book(id, thicknessMm).let { it.copy(look = it.look.copy(widthMm = widthMm)) }
        assertEquals(165.9 - 10 - 20, shape.arrange(listOf(wide("0", 20, 169))).slots.single().offsetMm, 1e-9)
        assertEquals(165.9 - 20, shape.arrange(listOf(wide("0", 20, 168))).slots.single().offsetMm, 1e-9)
        val layout = shape.arrange(books(75))
        assertTrue(layout.fits(wide("x", 80, 169)))
        assertFalse(shape.arrange(books(76)).fits(wide("x", 80, 169)))
        assertTrue(shape.arrange(books(76)).fits(wide("x", 80, 168)))
    }

    /** A new lookup can change the size of the books that are in the crate. */
    @Test
    fun booksWithoutSpaceArePressedTogether() {
        val layout = shape.arrange(books(80, 80, 10))
        assertTrue(layout.isFull)
        assertFalse(layout.fits(book("x", 6)))
        assertTrue(layout.slots.sumOf { it.thicknessMm } in 155..163, "${layout.slots}")
        assertTrue(layout.slots.last().offsetMm >= 1.0)
        // No two books are in each other.
        for ((newer, older) in layout.slots.drop(1).zip(layout.slots)) assertTrue(newer.offsetMm + newer.thicknessMm < older.offsetMm)
        assertFalse(shape.arrange(books(80, 10)).isFull)
        val many = shape.arrange(List(80) { book("$it", 80) })
        assertTrue(many.slots.last().offsetMm >= 1.0 && many.slots.all { it.thicknessMm >= 1 })
    }

    @Test
    fun theDemoCrateIsFull() = runTest {
        for (books in listOf(0, 2_000)) {
            val library = InMemoryGateway(generatedBooks = books, cratedBooks = Int.MAX_VALUE).library.getLibrary()
            assertTrue(shape.arrange(library.crate.map { library.bookFace(it.item, BookcaseShape()) }).isFull, "$books")
            assertEquals(5, InMemoryGateway(generatedBooks = books, cratedBooks = 5).library.getLibrary().crate.size)
        }
    }
}
