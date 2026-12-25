package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.domain.BookLook

/**
 * The space for books in the crate, in millimeters. As [BookcaseShape], it doesn't depend on a screen, so each device has the same answer to
 * "does it fit?". The crate object of the room has at least this space, and a test of the room compares the two.
 *
 * The books stand side by side and lean a little to the right wall.
 *
 * @property innerMm the free width between the side walls
 * @property leanMm the space that the first book needs at the right wall, because its foot is further to the left than its head
 * @property sideMm the free space at the left wall
 * @property betweenPostsMm a book that is wider than this stands between the posts of the corners, and not in front of them
 * @property postMm the space that a post takes from such a book at each side
 * @property tallBookMm from this height, a book meets the lever of the bookcase on its way to the left end
 * @property tallBookStartMm the smallest distance from the left wall to such a book
 */
data class CrateShape(
    val innerMm: Double = 170.0,
    val leanMm: Double = 4.1,
    val sideMm: Double = 1.0,
    val betweenPostsMm: Int = 168,
    val postMm: Double = 10.0,
    val tallBookMm: Int = 243,
    val tallBookStartMm: Double = 17.0,
) {
    /**
     * Puts the books side by side from the right wall to the left, so the free space is one piece at the left end.
     *
     * A new lookup can make a book thicker that is in the crate already. When the books don't fit any more, all of them are pressed
     * together: each one gets thinner in the same proportion.
     *
     * @param books the oldest one first, as in the crate of the library
     */
    fun arrange(books: List<BookFace>): CrateLayout {
        val looks = books.map { it.look }
        // The last step has a thickness of 1 mm for each book, and it is the result even when it doesn't fit.
        val percent = (100 downTo 1).firstOrNull { place(looks, it).isPossible } ?: 1
        val row = place(looks, percent)
        val slots = books.mapIndexed { index, book -> CrateSlot(book.itemId, row.offsets[index], book.look.thicknessMm.pressed(percent)) }
        return CrateLayout(this, looks, slots, freeMm = (row.endMm - sideMm).coerceAtLeast(0.0), isPressed = percent < 100)
    }

    internal fun hasSpaceFor(looks: List<BookLook>): Boolean = place(looks, percent = 100).isPossible

    /** @property endMm the right end of the free space */
    private class Row(val offsets: List<Double>, val endMm: Double, val isPossible: Boolean)

    private fun place(looks: List<BookLook>, percent: Int): Row {
        val right = innerMm - leanMm
        var end = right
        var isPossible = true
        val offsets = looks.map { look ->
            val isWide = look.widthMm > betweenPostsMm
            val offset = minOf(end, if (isWide) right - postMm else right) - look.thicknessMm.pressed(percent)
            val start = maxOf(if (isWide) postMm else sideMm, if (look.heightMm >= tallBookMm) tallBookStartMm else 0.0)
            if (offset < start - ROUNDING_MM) isPossible = false
            end = offset - BETWEEN_BOOKS_MM
            offset
        }
        return Row(offsets, end, isPossible)
    }

    private fun Int.pressed(percent: Int): Int = (this * percent / 100).coerceAtLeast(1)

    private companion object {
        const val BETWEEN_BOOKS_MM = 0.3

        /** Much less than a visible distance. The sum of the widths isn't exact in binary. */
        const val ROUNDING_MM = 1e-6
    }
}

/**
 * @property offsetMm the distance from the left wall to the left edge of the foot of the book
 * @property thicknessMm less than the thickness of the book when the books are pressed together, see [CrateShape.arrange]
 */
data class CrateSlot(val itemId: String, val offsetMm: Double, val thicknessMm: Int)

/** @property freeMm the space at the left end for a book that is low and not wide */
class CrateLayout internal constructor(
    private val shape: CrateShape,
    private val looks: List<BookLook>,
    val slots: List<CrateSlot>,
    val freeMm: Double,
    isPressed: Boolean,
) {
    /** Not even the thinnest book fits. */
    val isFull: Boolean = isPressed || freeMm < BookLook.THICKNESS_MM.first

    /** Tells whether one more book fits at the left end. */
    fun fits(book: BookFace): Boolean = !isFull && shape.hasSpaceFor(looks + book.look)
}
