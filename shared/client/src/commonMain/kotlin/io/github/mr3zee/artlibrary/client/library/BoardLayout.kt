package io.github.mr3zee.artlibrary.client.library

import kotlin.math.PI
import kotlin.math.sin
import kotlin.math.tan

internal class StandingBook(val itemId: String, val thicknessMm: Int, val heightMm: Int, val canLean: Boolean = true, val variation: Int = 0)

/**
 * The place of a book on the boards of one list.
 *
 * @property index the position in the list
 * @property board the number of the board, from 0 at the top
 * @property offsetMm the distance from the left end of the board to the left edge of the foot of the book
 * @property leanDegrees more than 0 when the book leans to the left against its neighbor
 */
data class BookSlot(
    val itemId: String,
    val index: Int,
    val board: Int,
    val offsetMm: Double,
    val leanDegrees: Double,
)

/** Puts the books on boards from left to right. A book that doesn't fit starts a new board. */
internal fun arrangeOnBoards(books: List<StandingBook>, boardMm: Double): List<BookSlot> {
    val slots = mutableListOf<BookSlot>()
    var board = 0
    var end = 0.0
    var previous: StandingBook? = null
    books.forEachIndexed { index, book ->
        if (previous != null && end + book.thicknessMm > boardMm) {
            board++
            end = 0.0
            previous = null
        }
        val nextStartsBoard = books.getOrNull(index + 1)?.let { end + book.thicknessMm + it.thicknessMm > boardMm } != false
        val lean = previous?.takeIf { nextStartsBoard && book.canLean }?.let { leanOf(book, it, boardMm - end) }
        slots += BookSlot(book.itemId, index, board, end + (lean?.footMm ?: 0.0), lean?.degrees ?: 0.0)
        end += book.thicknessMm + BOOK_GAP_MM + book.variation % GAP_VARIANTS * GAP_STEP_MM
        previous = book
    }
    return slots
}

private class Lean(val degrees: Double, val footMm: Double)

/** The last book of a board leans when it is thin and the board has enough free space. */
private fun leanOf(book: StandingBook, neighbor: StandingBook, freeMm: Double): Lean? {
    if (book.thicknessMm > MAX_LEANING_THICKNESS_MM) return null
    val degrees = MIN_LEAN_DEGREES + book.heightMm % LEAN_VARIANTS
    val angle = degrees * PI / 180
    // The top corner touches a tall neighbor. The side touches the top corner of a short one.
    val footMm = minOf(book.heightMm * sin(angle), neighbor.heightMm * tan(angle))
    return Lean(degrees, footMm).takeIf { footMm + book.thicknessMm + MIN_SPACE_AFTER_LEAN_MM <= freeMm }
}

/** A person doesn't push all books together with the same force. */
private const val BOOK_GAP_MM = 0.4
private const val GAP_VARIANTS = 5
private const val GAP_STEP_MM = 0.25
private const val MAX_LEANING_THICKNESS_MM = 32
private const val MIN_LEAN_DEGREES = 4.0
private const val LEAN_VARIANTS = 4
private const val MIN_SPACE_AFTER_LEAN_MM = 12
