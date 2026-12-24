package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.domain.BookLook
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
        assertEquals(listOf("0" to 1330, "1" to 1027), layout.slots.map { it.itemId to (it.offsetMm * 10).roundToInt() })
        assertEquals(102.4, layout.freeMm, 1e-9)
        assertFalse(layout.isFull)
        // The others slide together, so the free space is in one piece.
        assertEquals(listOf(CrateSlot("1", 123.0, isOnTop = false)), shape.arrange(books(20, 30).drop(1)).slots)
        assertEquals(153.0, shape.arrange(emptyList()).freeMm)
    }

    /** P-124: the wide crate has space for about 7 typical books. The crate before it had 99 mm, for 3 to 5 books. */
    @Test
    fun holdsAboutSevenTypicalBooks() {
        fun counts(shape: CrateShape): List<Int> {
            val random = Random(1)
            return List(2_000) { shape.count { random.nextLong().toString().let { book(it, BookLook.of(null, null, null, emptyList(), it).thicknessMm) } } }
        }
        val wide = counts(shape)
        val average = wide.average()
        assertTrue(average in 6.0..7.5, "$average")
        assertTrue(wide.count { it in 5..8 } > 1_900, "${wide.groupingBy { it }.eachCount()}")
        val old = counts(CrateShape(innerMm = 99.0)).average()
        assertTrue(old in 3.5..4.8, "$old")
    }

    @Test
    fun hasALimitForEachThickness() {
        fun count(thicknessMm: Int) = shape.count { book("x", thicknessMm) }
        assertEquals(listOf(24, 10, 6, 5, 1), listOf(6, 14, 22, 30, 80).map(::count))
    }

    @Test
    fun isFullWithoutSpaceForTheThinnestBook() {
        // 153 - 146 - 0.3 = 6.7
        val space = shape.arrange(books(73, 73 - 1))
        assertEquals(7.4, space.freeMm, 1e-9)
        assertFalse(space.isFull)
        assertTrue(space.fits(book("x", 7)))
        assertFalse(space.fits(book("x", 8)))
        val full = shape.arrange(books(73, 74))
        assertEquals(5.4, full.freeMm, 1e-9)
        assertTrue(full.isFull)
    }

    @Test
    fun aBookCanFillTheLastMillimeter() {
        val layout = CrateShape(innerMm = 40.6).arrange(books(10, 10, 20))
        assertFalse(layout.slots.any { it.isOnTop })
        assertEquals(0.0, layout.slots.last().offsetMm, 1e-6)
        assertEquals(0.0, layout.freeMm)
    }

    /** From this height, a book meets the lever of the bookcase on its way to the left end. */
    @Test
    fun aVeryTallBookNeedsSpaceAtTheLeft() {
        val empty = shape.arrange(emptyList())
        assertTrue(empty.fits(book("x", 80, 262)))
        val layout = shape.arrange(books(30, 30))
        assertEquals(92.4, layout.freeMm, 1e-9)
        assertTrue(layout.fits(book("x", 52, 243)))
        assertFalse(layout.fits(book("x", 53, 243)))
        assertTrue(layout.fits(book("x", 80, 242)))
    }

    /** A new lookup can change the size of a book that is in the crate. */
    @Test
    fun aBookWithoutSpaceLiesOnTop() {
        val layout = shape.arrange(books(80, 80, 10))
        assertEquals(listOf(false, true, false), layout.slots.map { it.isOnTop })
        assertTrue(layout.isFull)
        assertFalse(layout.fits(book("x", 6)))
        assertFalse(shape.arrange(books(80, 10)).isFull)
    }
}
