package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.Library

/** The rows of one bookcase and its cart. It computes only the rows that changed. */
internal class BookcaseRows(private val shape: BookcaseShape) {
    private var rows: Map<ItemPlace, ComputedRow> = emptyMap()
    var faces = BookFaces(shape)
        private set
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
        val shelfRows = library.shelves.map { row(oldRows, ItemPlace.OnShelf(it.id), it.name, it.itemIds, held, minBoards, it.handOrder.isNotEmpty()) }
        val cartRow = row(oldRows, ItemPlace.Cart, name = "", library.cart, held, minBoards)
        rows = (shelfRows + cartRow).associateBy { it.row.place }
        shelves = shelfRows.map { it.row }
        cart = cartRow.row
    }

    fun locate(item: PlacedItem): BookLocation? {
        for (row in rows.values) {
            val index = row.ids.indexOf(item.itemId)
            val book = row.row.books.getOrNull(index) ?: continue
            return BookLocation(item.itemId, row.row.place, book.slot.board, index, item.number)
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
    ): ComputedRow {
        val heldHere = held?.face?.itemId?.takeIf { held.target?.place == place }
        val key = listOf(name, widthOf(place), minBoards[place], heldHere, hasHandOrder)
        val old = oldRows[place]
        if (old != null && old.key == key && old.ids == ids && (old.faces === faces || ids.all { old.faces[it] === faces[it] })) {
            return if (old.faces === faces) old else ComputedRow(old.row, ids, faces, key)
        }
        val slots = arrange(place, ids, heldHere)
        val boards = maxOf((slots.lastOrNull()?.board ?: 0) + 1, minBoards[place] ?: 1)
        val books = slots.map { PlacedBook(checkNotNull(faces[it.itemId]), it) }
        return ComputedRow(BookRow(place, name, books, boards, hasHandOrder), ids, faces, key)
    }

    private fun widthOf(place: ItemPlace): Double = if (place == ItemPlace.Cart) shape.cartBoardMm else shape.boardMm

    fun arrange(place: ItemPlace, ids: List<String>, heldId: String? = null): List<BookSlot> {
        val books = ids.mapNotNull { faces[it] }.map {
            StandingBook(it.itemId, it.look.thicknessMm, it.look.heightMm, canLean = it.canLean && it.itemId != heldId, it.look.variation)
        }
        return arrangeOnBoards(books, widthOf(place))
    }

    /** The position for a book whose center is at this place of a board. */
    fun indexAt(slots: List<BookSlot>, board: Int, offsetMm: Double): Int {
        val onBoard = slots.filter { it.board == board }
        if (onBoard.isEmpty()) return slots.size
        val before = onBoard.count { it.offsetMm + (faces[it.itemId]?.look?.thicknessMm ?: 0) / 2.0 < offsetMm }
        return onBoard.first().index + before
    }
}
