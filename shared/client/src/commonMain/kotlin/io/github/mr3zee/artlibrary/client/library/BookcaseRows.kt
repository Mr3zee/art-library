package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.Library

/** The rows of one bookcase and its cart. It computes only the rows that changed. */
internal class BookcaseRows(private val shape: BookcaseShape) {
    private var rows: Map<ItemPlace, ComputedRow> = emptyMap()
    var faces = BookFaces(shape)
        private set

    /** The book in the hand with the position that it gets at its target. */
    private var heldFace: BookFace? = null
    var shelves: List<BookRow> = emptyList()
        private set
    var cart: BookRow = BookcaseState().cart
        private set

    /** @param cratedId a book of the crate that the user holds. It needs a face too, because it can land on a board. */
    fun updateFaces(library: Library?, cratedId: String? = null) {
        val crated = cratedId?.let { library?.cratedBook(it) }
        faces = faces.update(if (crated == null) library else library?.copy(items = library.items + crated.item))
    }

    /** Returns `null` when the held book isn't in the library any more, for example because another device deleted it. */
    fun refreshed(held: HeldBook): HeldBook? = faces[held.face.itemId]?.let { held.copy(face = it) }

    fun clear() {
        rows = emptyMap()
        shelves = emptyList()
        cart = BookcaseState().cart
    }

    /**
     * @param library with the held book at the place where it would land
     * @param minBoards the smallest number of boards of a row
     */
    fun update(library: Library, held: HeldBook? = null, minBoards: Map<ItemPlace, Int> = emptyMap()) {
        val oldRows = rows
        heldFace = held?.let { faceAtTarget(library, it.face.itemId) }
        val shelfRows = library.shelves.map { row(oldRows, ItemPlace.OnShelf(it.id), it.name, it.itemIds, held, minBoards, it.handOrder.isNotEmpty()) }
        val cartRow = row(oldRows, ItemPlace.Cart, name = "", library.cart, held, minBoards, trays = library.trays)
        rows = (shelfRows + cartRow).associateBy { it.row.place }
        shelves = shelfRows.map { it.row }
        cart = cartRow.row
    }

    private fun faceAtTarget(library: Library, itemId: String): BookFace? {
        val item = library.item(itemId) ?: return null
        val face = faces[itemId]?.let { if (it.position == item.position && it.stackId == item.stackId) it else it.copy(position = item.position, stackId = item.stackId) }
        // The same object, so the room draws nothing again.
        return heldFace.takeIf { it == face } ?: face
    }

    private fun faceOf(itemId: String): BookFace? = heldFace?.takeIf { it.itemId == itemId } ?: faces[itemId]

    fun locate(item: PlacedItem): BookLocation? {
        for (row in rows.values) {
            val slot = row.row.books.find { it.slot.itemId == item.itemId }?.slot ?: continue
            return BookLocation(item.itemId, row.row.place, slot.board, slot.index, item.number)
        }
        return null
    }

    /** A row with the values that it was computed from. */
    private class ComputedRow(val row: BookRow, val ids: List<String>, val faces: BookFaces, val key: List<Any?>)

    /** Returns the old row when nothing in it changed. A large library has only one or two changed rows. */
    private fun row(
        oldRows: Map<ItemPlace, ComputedRow>,
        place: ItemPlace,
        name: String,
        ids: List<String>,
        held: HeldBook?,
        minBoards: Map<ItemPlace, Int>,
        hasHandOrder: Boolean = false,
        trays: Map<String, Int>? = null,
    ): ComputedRow {
        val heldHere = held?.face?.itemId?.takeIf { held.target?.place == place }
        val key = listOf(name, widthOf(place), minBoards[place], heldHere?.let(::faceOf), hasHandOrder, trays)
        val old = oldRows[place]
        if (old != null && old.key == key && old.ids == ids && (old.faces === faces || ids.all { old.faces[it] === faces[it] })) {
            return if (old.faces === faces) old else ComputedRow(old.row, ids, faces, key)
        }
        val slots = arrange(place, ids, trays, heldHere)
        val boards = maxOf((slots.lastOrNull()?.board ?: 0) + 1, minBoards[place] ?: 1)
        val books = slots.map { PlacedBook(checkNotNull(faceOf(it.itemId)).at(place, it.caseNumber), it) }
        return ComputedRow(BookRow(place, name, books, boards, hasHandOrder), ids, faces, key)
    }

    private fun widthOf(place: ItemPlace): Double = if (place == ItemPlace.Cart) shape.cartBoardMm else shape.boardMm

    /** @param trays the tray of each item of the wishlist, or `null` when the items fill the boards without a gap */
    fun arrange(place: ItemPlace, ids: List<String>, trays: Map<String, Int>? = null, heldId: String? = null): List<BookSlot> {
        val items = ids.mapNotNull(::faceOf).flatMapIndexed { index, face -> face.onBoard(place, index, canLean = face.canLean && face.itemId != heldId) }
        if (place != ItemPlace.Cart || trays == null) return arrangeOnBoards(items, widthOf(place), tallestStackOf(ids))
        // A thing can get thicker when its card changes, for example with another number of pages. Then the last things of its tray need one more board.
        var further = 0
        return items.groupBy { trays.getValue(it.itemId) }.flatMap { (tray, onTray) ->
            val slots = (onFullTray(onTray, heldId) ?: arrangeOnBoards(onTray, shape.cartBoardMm)).map { it.copy(board = tray + further + it.board) }
            further = slots.last().board - tray
            slots
        }
    }

    /**
     * The held thing is in front of a full tray, so there is no gap for it, and the other things stay. `null` when all things have space.
     * The things of one tray can need two boards, see [arrange]. Then the held thing is on the board of the thing before it.
     */
    private fun onFullTray(onTray: List<BoardItem>, heldId: String?): List<BookSlot>? {
        val held = onTray.find { it.itemId == heldId } ?: return null
        val others = arrangeOnBoards(onTray - held, shape.cartBoardMm)
        val withHeld = arrangeOnBoards(onTray, shape.cartBoardMm)
        val hasSpace = withHeld.last().board == (others.lastOrNull()?.board ?: 0) && withHeld.filter { it.itemId != heldId }.map { it.board } == others.map { it.board }
        if (hasSpace) return null
        val at = onTray.indexOf(held)
        val before = others.getOrNull(at - 1)
        val offset = before?.let { it.offsetMm + it.widthMm } ?: 0.0
        val slot = BookSlot(held.itemId, held.index, before?.board ?: 0, minOf(offset, shape.cartBoardMm - held.widthMm), leanDegrees = 0.0, held.widthMm)
        return others.take(at) + slot + others.drop(at)
    }

    /** The tray that a board of the wishlist shows. Usually it has the same number. */
    fun trayOf(board: Int, slots: List<BookSlot>, trays: Map<String, Int>): Int {
        val before = slots.lastOrNull { it.board <= board } ?: return board
        return trays.getValue(before.itemId) + board - before.board
    }

    /** The face of one case. On the cart, a series has one case, and a long one is folded. */
    private fun BookFace.at(place: ItemPlace, caseNumber: Int): BookFace =
        if (place == ItemPlace.Cart) folded else if (caseNumber == 0) this else furtherCases[caseNumber - 1]

    /** All items of a room are of one kind, so the first one decides. */
    private fun tallestStackOf(ids: List<String>): Int = shape.tallestStackMm(ids.firstNotNullOfOrNull(::faceOf)?.isCan == true)

    private fun BookFace.onBoard(place: ItemPlace, index: Int, canLean: Boolean): List<BoardItem> {
        if (place == ItemPlace.Cart) return listOf(onTray(index, canLean))
        return (listOf(this) + furtherCases).map { BoardItem(itemId, it.look.thicknessMm, look.heightMm, canLean, look.variation, position, it.widthMm(position), stackId, index, it.caseNumber) }
    }

    /** The place for a book whose center is at this point of a board. Over a stack with enough space, the book goes on the stack. */
    fun landingAt(slots: List<BookSlot>, board: Int, offsetMm: Double, held: BookFace): Landing {
        val onBoard = slots.filter { it.board == board }
        if (onBoard.isEmpty()) return Landing(slots.lastOrNull { it.board < board }?.let { it.index + 1 } ?: 0)
        val stack = onBoard.filter { it.stackId != null && offsetMm >= it.offsetMm && offsetMm <= it.offsetMm + it.widthMm }
        if (stack.isNotEmpty() && canLieOn(stack, held)) return Landing(stack.last().index + 1, stack.last().itemId)
        // The cases of one series stay together, so nothing lands between them.
        val before = onBoard.lastOrNull { it.offsetMm + it.widthMm / 2.0 < offsetMm } ?: return onBoard.first().let { Landing(if (it.caseNumber > 0) it.index + 1 else it.index) }
        return Landing(before.index + 1)
    }

    /** All places for a book on one list, from left to right: between two items, and on each stack. */
    fun landings(slots: List<BookSlot>, held: BookFace): List<Landing> {
        val blocks = slots.groupBy { it.stackId ?: it.itemId }.values
        return listOf(Landing(0)) + blocks.flatMap { block ->
            val end = block.last().index + 1
            listOfNotNull(Landing(end, block.last().itemId).takeIf { canLieOn(block, held) }, Landing(end))
        }
    }

    /** @param stack the items of one stack, or one item */
    fun canLieOn(stack: List<BookSlot>, item: BookFace): Boolean {
        val top = stack.last()
        if (top.stackId == null || stack.size >= MOST_IN_STACK || !ItemPosition.LYING.isPossibleFor(item.cases)) return false
        return top.belowMm + (faces[top.itemId]?.look?.thicknessMm ?: 0) + item.look.thicknessMm <= shape.tallestStackMm(item.isCan)
    }
}

/**
 * Where a book can land in a list.
 *
 * @property index in the list without the book
 * @property onItemId the upper item of a stack, when the book goes on it
 * @property tray only for the wishlist: the tray under the hand
 */
internal data class Landing(val index: Int, val onItemId: String? = null, val tray: Int? = null) {
    /** Its number from the left. The place on a stack is before the place beside the stack. */
    val order: Int get() = index * 2 + if (onItemId == null) 1 else 0
}
