package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.ItemTray
import io.github.mr3zee.artlibrary.api.library.Library

/** The tray of each item of the wishlist, or `null` when nothing tells the numbers: then the items fill the trays without a gap (P-235). */
internal val Library.trays: Map<String, Int>?
    get() = if (cartTrays.size == cart.size) cart.zip(cartTrays).toMap() else null

/**
 * The trays after an item comes to its place. The server has the same rules.
 *
 * @param trays the trays before, also the one of the item when it was on the wishlist
 * @param order the wishlist with the item at its new place
 * @return the tray of each item of [order], or `null` when [tray] doesn't fit the wishlist
 */
internal fun traysAfter(trays: Map<String, Int>, order: List<String>, itemId: String, tray: ItemTray?): List<Int>? {
    val others = trays - itemId
    if (tray == null) {
        val index = order.indexOf(itemId)
        val beside = order.getOrNull(index - 1) ?: order.getOrNull(index + 1)
        val own = beside?.let(others::getValue) ?: 0
        return order.map { others[it] ?: own }
    }
    val opened = tray.opened
    val shifted = others.mapValues { (_, number) -> if (opened != null && number >= opened) number + 1 else number }
    val onTray = order.filter { shifted[it] == tray.number }
    val last = maxOf(shifted.values.maxOrNull() ?: -1, trays[itemId] ?: -1)
    if (onTray.takeLast(tray.crossingItemIds.size) != tray.crossingItemIds || tray.number > last + 1) return null
    val next = shifted + tray.crossingItemIds.associateWith { tray.number + 1 } + (itemId to tray.number)
    return order.map(next::getValue).takeIf { it == it.sorted() }
}

/**
 * Finds the tray for a thing that comes to the wishlist. All things stay on their trays. Only when the tray is full, its last things cross to the next one.
 *
 * @param before the tray of each item, in the order of the wishlist
 * @param thing it comes to the wishlist, or it is there already and moves
 */
internal class WishlistTrays(before: Map<String, Int>, private val thing: BookFace, private val trayMm: Double, private val faceOf: (String) -> BookFace?) {
    private val trays = before - thing.itemId
    private val ids = trays.keys.toList()

    /** The last tray, also when only this thing was on it. The wheel always has a first tray. */
    val last: Int = before.values.maxOrNull() ?: 0
    private val newest: Int = if (before.isEmpty()) 0 else last + 1

    /** The number of things on the trays before this one. */
    fun startOf(tray: Int): Int = trays.values.count { it < tray }

    fun sizeOf(tray: Int): Int = trays.values.count { it == tray }

    /** The thing goes to the end of the last tray, or to a new one. */
    fun targetAtEnd(): ItemTarget = targetAt(last, ids.size)

    /** @param index the place in the wishlist without the thing. The first tray with this place gets the thing. */
    fun targetAt(index: Int): ItemTarget = targetAt((0..last).first { index <= startOf(it) + sizeOf(it) || it == last }, index)

    /**
     * @param wanted the wheel shows empty trays after the last one too. The thing goes to the first of them.
     * @param index the place in the wishlist without the thing. It is on the tray, or at one of its ends.
     */
    fun targetAt(wanted: Int, index: Int): ItemTarget {
        val tray = wanted.coerceAtMost(newest)
        val onTray = facesOn(tray)
        val before = onTray.take(index - startOf(tray))
        val after = onTray.drop(before.size)
        // As few things as possible cross.
        for (count in 0..after.size) {
            if (!fits(before + thing + after.dropLast(count))) continue
            val crossing = after.takeLast(count)
            return target(index, ItemTray(tray, openedFor(crossing, tray + 1), crossing.map { it.itemId }))
        }
        // The things before the place need the whole tray, so the thing is the one that crosses.
        return target(startOf(tray + 1), ItemTray(tray + 1, openedFor(listOf(thing), tray + 1)))
    }

    private fun target(index: Int, tray: ItemTray) = ItemTarget(ItemPlace.Cart, index, tray = tray)

    /** The number of a new tray for these things, or `null` when this tray has space for them. So only the things of one tray ever cross. */
    private fun openedFor(crossing: List<BookFace>, tray: Int): Int? =
        tray.takeUnless { crossing.isEmpty() || sizeOf(tray) == 0 || fits(crossing + facesOn(tray)) }

    private fun facesOn(tray: Int): List<BookFace> = ids.filter { trays[it] == tray }.mapNotNull(faceOf)

    private fun fits(things: List<BookFace>): Boolean =
        arrangeOnBoards(things.mapIndexed { index, face -> face.onTray(index) }, trayMm).lastOrNull().let { it == null || it.board == 0 }
}

/** The thing is in the hand in front of its tray. Nothing crosses to another tray before the reader puts it down. */
internal val ItemTarget.inHand: ItemTarget
    get() {
        val tray = tray ?: return this
        return copy(tray = ItemTray(if (tray.opened == tray.number) tray.number - 1 else tray.number))
    }

/** On the wishlist, all items stand, and a series has one case (P-158). */
internal fun BookFace.onTray(index: Int, canLean: Boolean = this.canLean): BoardItem =
    with(folded) { BoardItem(itemId, look.thicknessMm, this@onTray.look.heightMm, canLean, this@onTray.look.variation, ItemPosition.STANDING, widthMm(ItemPosition.STANDING), null, index, caseNumber) }

/**
 * Adds the tray to a target on the wishlist that has only the position in the list: for a new thing, and for one that comes back from the crate.
 * A target on a shelf stays as it is.
 */
internal fun Library.withTray(target: ItemTarget, thing: BookFace, shape: BookcaseShape): ItemTarget {
    val trays = trays
    if (target.place != ItemPlace.Cart || target.tray != null || trays == null) return target
    val wheel = WishlistTrays(trays, thing, shape.cartBoardMm) { bookFace(it, shape) }
    return if (target.index < cart.size) wheel.targetAt(target.index) else wheel.targetAtEnd()
}

/**
 * The tray of each thing when all of them go behind the last thing of the wishlist (P-240). They fill the last tray and then new ones, so no other thing
 * changes its tray. Empty when nothing tells the numbers of the trays now.
 */
internal fun Library.traysBehind(things: List<BookFace>, shape: BookcaseShape): List<Int> {
    val trays = trays ?: return emptyList()
    val last = trays.values.maxOrNull() ?: 0
    val lastTray = trays.filterValues { it == last }.keys.mapNotNull { bookFace(it, shape) }
    fun boardsOf(faces: List<BookFace>) = arrangeOnBoards(faces.mapIndexed { index, face -> face.onTray(index) }, shape.cartBoardMm).map { it.board }
    val boards = boardsOf(lastTray + things).drop(lastTray.size)
    // A tray can have more than its width since a thing on it got its real size. Then all new things go to new trays.
    return if (boardsOf(lastTray).any { it > 0 }) boardsOf(things).map { last + 1 + it } else boards.map { last + it }
}

/** The trays when the items of the wishlist fill them without a gap. The demo starts with them. */
internal fun Library.packedTrays(shape: BookcaseShape): List<Int> =
    arrangeOnBoards(cart.mapIndexed { index, id -> checkNotNull(bookFace(id, shape)).onTray(index) }, shape.cartBoardMm).map { it.board }
