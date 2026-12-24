package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.domain.BookLook

/**
 * The space for books in the crate, in millimeters. As [BookcaseShape], it doesn't depend on a screen, so each device has the same answer to
 * "does it fit?".
 *
 * @property innerMm the free width between the side walls. The crate object must have at least this space for the books.
 * @property tallBookMm from this height, a book meets the lever of the bookcase on its way to the left end
 * @property tallBookStartMm the smallest distance from the left wall to such a book
 */
data class CrateShape(
    val innerMm: Double = 153.0,
    val tallBookMm: Int = 243,
    val tallBookStartMm: Double = 40.0,
) {
    /**
     * Puts the books side by side from the right wall to the left, so the free space is one piece at the left end.
     *
     * @param books the oldest one first, as in the crate of the library
     */
    fun arrange(books: List<BookFace>): CrateLayout {
        var free = innerMm
        val slots = books.map { book ->
            if (book.look.fitsIn(free)) {
                val offset = free - book.look.thicknessMm
                free = offset - BETWEEN_BOOKS_MM
                CrateSlot(book.itemId, offset, isOnTop = false)
            } else {
                CrateSlot(book.itemId, offsetMm = 0.0, isOnTop = true)
            }
        }
        return CrateLayout(this, slots, free.coerceAtLeast(0.0))
    }

    internal fun BookLook.fitsIn(freeMm: Double): Boolean {
        val start = if (heightMm >= tallBookMm) tallBookStartMm else 0.0
        return freeMm - thicknessMm >= start - ROUNDING_MM
    }

    private companion object {
        const val BETWEEN_BOOKS_MM = 0.3

        /** Much less than a visible distance. The sum of the widths isn't exact in binary. */
        const val ROUNDING_MM = 1e-6
    }
}

/**
 * @property offsetMm the distance from the left wall to the left edge of the book. 0 for a book on top.
 * @property isOnTop the book has no space between the walls, for example because a new lookup made another book thicker. It lies across the
 * heads of the others until one of them leaves.
 */
data class CrateSlot(val itemId: String, val offsetMm: Double, val isOnTop: Boolean)

/** @property freeMm the space at the left end */
class CrateLayout internal constructor(private val shape: CrateShape, val slots: List<CrateSlot>, val freeMm: Double) {
    /** Not even the thinnest book fits. */
    val isFull: Boolean = slots.any { it.isOnTop } || freeMm < BookLook.THICKNESS_MM.first

    /** Tells whether one more book fits at the left end. */
    fun fits(book: BookFace): Boolean = !isFull && with(shape) { book.look.fitsIn(freeMm) }
}
