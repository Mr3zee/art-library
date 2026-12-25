package io.github.mr3zee.artlibrary.client.library

import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.sin
import kotlin.math.tan

/**
 * An item on the boards of one list.
 *
 * @property widthMm the length of the board that the item takes in its [position]
 * @property stackId lying items beside each other with the same value lie on each other, and the first one is at the bottom
 * @property index the position in the list. All cases of one series have the same one.
 */
internal data class BoardItem(
    val itemId: String,
    val thicknessMm: Int,
    val heightMm: Int,
    val canLean: Boolean = true,
    val variation: Int = 0,
    val position: ItemPosition = ItemPosition.STANDING,
    val widthMm: Int = thicknessMm,
    val stackId: String? = null,
    val index: Int = 0,
    val caseNumber: Int = 0,
)

/**
 * The place of a book on the boards of one list. A long series has one place for each of its cases, all with the same [itemId] and [index].
 *
 * @property index the position in the list
 * @property board the number of the board, from 0 at the top
 * @property offsetMm the distance from the left end of the board to the left edge of the foot of the book
 * @property leanDegrees more than 0 when the book leans to the left against its neighbor
 * @property widthMm the length of the board that the book takes. All items of a stack have the width of the widest one.
 * @property stackId the lowest item of the stack that a lying item is in, also when it lies alone. `null` for the other positions.
 * @property belowMm the height of the items below this one
 * @property caseNumber see [BookFace.caseNumber]
 */
data class BookSlot(
    val itemId: String,
    val index: Int,
    val board: Int,
    val offsetMm: Double,
    val leanDegrees: Double,
    val widthMm: Int,
    val position: ItemPosition = ItemPosition.STANDING,
    val stackId: String? = null,
    val belowMm: Int = 0,
    val caseNumber: Int = 0,
)

/** What takes one place on a board: one item, or a stack. Nothing is behind it. */
private class Block(val items: List<BoardItem>) {
    val first = items.first()
    val widthMm = items.maxOf { it.widthMm }
    val isStanding = first.position == ItemPosition.STANDING

    /** A person doesn't push all books together with the same force. */
    val gapMm = BOOK_GAP_MM + first.variation % GAP_VARIANTS * GAP_STEP_MM
}

/** A stack that is too high for the space between two boards, or that has too many items, continues beside itself. */
private fun blocksOf(items: List<BoardItem>, tallestStackMm: Int): List<Block> {
    val blocks = mutableListOf<Block>()
    var start = 0
    while (start < items.size) {
        val first = items[start]
        var end = start + 1
        if (first.position == ItemPosition.LYING) {
            var height = first.thicknessMm
            while (end < items.size && end - start < MOST_IN_STACK) {
                val next = items[end]
                if (next.position != ItemPosition.LYING || next.stackId != first.stackId || height + next.thicknessMm > tallestStackMm) break
                height += next.thicknessMm
                end++
            }
        }
        blocks += Block(items.subList(start, end))
        start = end
    }
    return blocks
}

/**
 * Puts the books on boards from left to right. A book or a stack that doesn't fit starts a new board.
 *
 * @param tallestStackMm the height that a stack can have between two boards
 */
internal fun arrangeOnBoards(items: List<BoardItem>, boardMm: Double, tallestStackMm: Int = Int.MAX_VALUE): List<BookSlot> {
    val slots = mutableListOf<BookSlot>()
    var board = 0
    var end = 0.0
    var previous: Block? = null
    val blocks = blocksOf(items, tallestStackMm)
    blocks.forEachIndexed { number, block ->
        if (previous != null && end + block.widthMm > boardMm) {
            board++
            end = 0.0
            previous = null
        }
        val nextStartsBoard = blocks.getOrNull(number + 1)?.let { end + block.widthMm + it.widthMm > boardMm } != false
        val neighbor = previous?.takeIf { it.isStanding && block.isStanding && nextStartsBoard && block.first.canLean }?.first
        val lean = neighbor?.let { leanOf(block.first, it, boardMm - end) }
        val stackId = block.first.itemId.takeIf { block.first.position == ItemPosition.LYING }
        var belowMm = 0
        for (item in block.items) {
            slots += BookSlot(
                item.itemId, item.index, board, end + (lean?.footMm ?: 0.0), lean?.degrees ?: 0.0, block.widthMm, item.position, stackId, belowMm, item.caseNumber,
            )
            belowMm += item.thicknessMm
        }
        end += block.widthMm + block.gapMm
        previous = block
    }
    return slots
}

/** The length by which the books are too long for one board, or 0. */
internal fun missingOnBoard(items: List<BoardItem>, boardMm: Double, tallestStackMm: Int): Int {
    val blocks = blocksOf(items, tallestStackMm)
    val length = blocks.sumOf { it.widthMm + it.gapMm } - (blocks.lastOrNull()?.gapMm ?: 0.0)
    return ceil(length - boardMm).toInt().coerceAtLeast(0)
}

private class Lean(val degrees: Double, val footMm: Double)

/** The last book of a board leans when it is thin and the board has enough free space. */
private fun leanOf(book: BoardItem, neighbor: BoardItem, freeMm: Double): Lean? {
    if (book.thicknessMm > MAX_LEANING_THICKNESS_MM) return null
    val degrees = MIN_LEAN_DEGREES + book.heightMm % LEAN_VARIANTS
    val angle = degrees * PI / 180
    // The top corner touches a tall neighbor. The side touches the top corner of a short one.
    val footMm = minOf(book.heightMm * sin(angle), neighbor.heightMm * tan(angle))
    return Lean(degrees, footMm).takeIf { footMm + book.thicknessMm + MIN_SPACE_AFTER_LEAN_MM <= freeMm }
}

private const val BOOK_GAP_MM = 0.4
private const val GAP_VARIANTS = 5
private const val GAP_STEP_MM = 0.25
private const val MAX_LEANING_THICKNESS_MM = 32
private const val MIN_LEAN_DEGREES = 4.0
private const val LEAN_VARIANTS = 4
private const val MIN_SPACE_AFTER_LEAN_MM = 12
