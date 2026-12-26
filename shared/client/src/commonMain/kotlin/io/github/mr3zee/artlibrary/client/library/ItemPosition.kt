package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.client.items.SeriesCase
import kotlin.math.min

/** How an item is on a shelf (P-140, P-158). */
enum class ItemPosition {
    STANDING,
    LYING,

    /** The front cover is to the reader, and nothing is behind the item. */
    FACE_OUT;

    /** The position after one more turn. */
    val next: ItemPosition get() = entries[(ordinal + 1) % entries.size]
}

/** A travel case never lies, and only a short one can show its front (MF22). [cases] is empty for everything that isn't a series. */
internal fun ItemPosition.isPossibleFor(cases: List<SeriesCase>): Boolean = when (this) {
    ItemPosition.STANDING -> true
    ItemPosition.LYING -> cases.isEmpty()
    ItemPosition.FACE_OUT -> cases.isEmpty() || cases.sumOf { it.cans.size } <= MOST_CANS_FACE_OUT
}

/** The position after one more turn that this item can have. It is [now] when there is no other one. */
internal fun BookFace.positionAfter(now: ItemPosition): ItemPosition = generateSequence(now.next) { it.next }.first { it == now || it.isPossibleFor(cases) }

/** The largest number of items in one stack. */
const val MOST_IN_STACK = 8

/** The space between two boards that stays free over a stack. The items above go up by this length while one comes out from below them. */
const val STACK_AIR_MM = 6

/** A film can that shows its lid stands on a wire stand, which is wider than the can. */
const val CAN_STAND_MM = 190

/** The deepest book on a board. A very wide book touches the back of the bookcase. */
private const val DEEPEST_BOOK_MM = 183

/** How deep the item goes into the shelf when it stands. The front cover of a very wide book is a little wider. */
val BookFace.depthMm: Int get() = if (isCan) look.widthMm else min(look.widthMm, DEEPEST_BOOK_MM)

/** The length of the board that the item takes. The room draws the items with the same numbers. */
fun BookFace.widthMm(position: ItemPosition): Int = when (position) {
    ItemPosition.STANDING -> look.thicknessMm
    ItemPosition.LYING -> look.heightMm
    // A case stands on its own side.
    ItemPosition.FACE_OUT -> if (isCan && cases.isEmpty()) CAN_STAND_MM else depthMm
}
