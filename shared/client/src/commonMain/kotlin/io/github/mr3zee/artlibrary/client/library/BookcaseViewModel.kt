package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.client.Messages
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.domain.ShelfSort
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * The bookcase, the cart, and the feather duster.
 *
 * The user moves a book in three steps: [pickUp], then [carryOver] or [carry], then [drop] or [putBack].
 */
class BookcaseViewModel(
    private val store: LibraryStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<BookcaseState>(BookcaseState(), dispatcher) {
    private var library: Library? = null
    private var faces = BookFaces()
    private var rows: Map<ItemPlace, ComputedRow> = emptyMap()
    private var boardMm = DEFAULT_BOARD_MM
    private var cartBoardMm = DEFAULT_BOARD_MM

    /** The boards don't disappear while the user holds a book. Otherwise the shelves move under the hand. */
    private var minBoards: Map<ItemPlace, Int> = emptyMap()

    override fun onFirstSubscribe() {
        scope.launch { store.state.collect { update { it } } }
        scope.launch { store.load() }
    }

    /** Loads the library again, for example after a failure or to get the changes from another device. */
    fun reload() {
        update { it.copy(notice = null) }
        scope.launch { store.refresh() }
    }

    /** Sets the inner width of a board of the bookcase and of the cart. The books move to fit. */
    fun resize(boardMm: Double, cartBoardMm: Double) {
        if (boardMm == this.boardMm && cartBoardMm == this.cartBoardMm) return
        this.boardMm = boardMm
        this.cartBoardMm = cartBoardMm
        update { it }
    }

    fun pickUp(itemId: String) {
        val library = library ?: return
        val face = faces[itemId] ?: return
        if (state.value.held != null) return
        val place = library.item(itemId)?.place ?: return
        val origin = ItemTarget(place, library.itemIds(place).orEmpty().indexOf(itemId))
        update { it.copy(held = HeldBook(face, origin, target = origin), duster = Duster.OnHook, notice = null) }
    }

    /**
     * Moves the held book over a board.
     *
     * @param offsetMm the distance from the left end of the board to the center of the book
     */
    fun carryOver(place: ItemPlace, board: Int, offsetMm: Double) {
        val held = state.value.held ?: return
        // Without the held book. Otherwise the gap for the book moves the books that decide its place.
        val slots = library?.itemIds(place)?.minus(held.face.itemId)?.let { arrange(place, it) } ?: return
        aim(ItemTarget(place, slots.indexAt(board, offsetMm)))
    }

    /** The held book isn't over a board. When the user drops it, it goes back. */
    fun carryAway() {
        val held = state.value.held ?: return
        if (held.target == null && !held.isRefused) return
        update { it.copy(held = held.copy(target = null, isRefused = false)) }
    }

    /** Moves the held book one step: to the next position, or to the nearest position on the next board. */
    fun carry(direction: CarryDirection) {
        val held = state.value.held ?: return
        val from = when {
            held.isRefused -> ItemTarget(ItemPlace.Cart, index = 0)
            else -> held.target ?: held.origin
        }
        when (direction) {
            CarryDirection.LEFT -> aim(from.copy(index = (from.index - 1).coerceAtLeast(0)))
            CarryDirection.RIGHT -> {
                val size = library?.itemIds(from.place).orEmpty().minus(held.face.itemId).size
                aim(from.copy(index = (from.index + 1).coerceAtMost(size)))
            }

            CarryDirection.UP -> carryToBoard(from, step = -1)
            CarryDirection.DOWN -> carryToBoard(from, step = 1)
        }
    }

    private fun carryToBoard(from: ItemTarget, step: Int) {
        val state = state.value
        val held = state.held ?: return
        val slot = state.row(from.place)?.books?.getOrNull(from.index)?.slot
        val current = from.place to (slot?.board ?: 0)
        // The boards that have a book without the held one. An empty row has one board to land on.
        val boards = (state.shelves + state.cart).flatMap { row ->
            val used = arrange(row.place, library?.itemIds(row.place).orEmpty() - held.face.itemId).map { row.place to it.board }
            (used.ifEmpty { listOf(row.place to 0) } + listOfNotNull(current.takeIf { it.first == row.place }))
                .distinct().sortedBy { it.second }
        }
        val center = (slot?.offsetMm ?: 0.0) + held.face.look.thicknessMm / 2.0
        var next = boards.indexOf(current) + step
        while (next in boards.indices) {
            val (place, board) = boards[next]
            carryOver(place, board, center)
            if (this.state.value.held != held) return
            next += step
        }
    }

    private fun aim(target: ItemTarget) {
        val held = state.value.held ?: return
        val isRefused = target.place == ItemPlace.Cart && held.face.reads.isNotEmpty()
        val next = held.copy(target = target.takeUnless { isRefused }, isRefused = isRefused)
        if (next != held) update { it.copy(held = next) }
    }

    /** Puts the held book into its new place. An illegal place and the old place have the effect of [putBack]. */
    fun drop() {
        val held = state.value.held ?: return
        val target = held.target
        val notice = if (held.isRefused) Notice.CartRefused(held.face.title) else null
        if (target == null || target == held.origin) {
            release(notice)
            return
        }
        val itemId = held.face.itemId
        // The preview starts before the hand opens. Otherwise the book is at its old place for a moment.
        change({ it.withMovedItem(itemId, target) }) { moveItem(itemId, target) }
        store.markPlaced(itemId)
        release(notice)
    }

    /** Puts the held book back to the place where the user took it. */
    fun putBack() {
        if (state.value.held != null) release(notice = null)
    }

    private fun release(notice: Notice?) {
        // The change of the book can be complete already and have its own notice.
        update { it.copy(held = null, notice = notice ?: it.notice) }
    }

    fun takeDuster() {
        if (library == null || state.value.held != null) return
        update { it.copy(duster = Duster.InHand, notice = null) }
    }

    /** Holds the duster over a shelf to select a sort order. */
    fun aimDuster(shelfId: String) {
        if (state.value.duster == Duster.OnHook || state.value.shelves.none { it.place.isShelf(shelfId) }) return
        update { it.copy(duster = Duster.OverShelf(shelfId)) }
    }

    fun hangDuster() {
        update { it.copy(duster = Duster.OnHook) }
    }

    /** Sorts the shelf under the duster and hangs the duster on its hook. */
    fun tidyUp(sort: ShelfSort) {
        val shelfId = (state.value.duster as? Duster.OverShelf)?.shelfId ?: return
        val place = ItemPlace.OnShelf(shelfId)
        update { it.copy(duster = Duster.OnHook, lastTidyUp = TidyUp(shelfId, sort, (it.lastTidyUp?.number ?: 0) + 1)) }
        val current = library?.itemIds(place) ?: return
        if (library?.order(place, sort) == current) return
        change({ it.withItemIds(place, it.order(place, sort)) }) { reorderShelf(shelfId, it.order(place, sort)) }
    }

    fun dismissNotice() {
        update { it.copy(notice = null) }
    }

    private fun change(
        preview: (Library) -> Library,
        send: suspend LibraryApi.(Library) -> LibraryChange,
    ) {
        scope.launch {
            val text = when (val result = store.change(preview, send)) {
                is ChangeResult.Saved -> return@launch
                is ChangeResult.Unknown -> result.message
                is ChangeResult.Rejected -> when (result.code) {
                    ApiErrorCode.ITEM_HAS_READS, ApiErrorCode.SHELF_CHANGED, ApiErrorCode.NOT_FOUND ->
                        Messages.CHANGED_ELSEWHERE

                    else -> result.message
                }
            }
            update { it.copy(notice = Notice.NotSaved(text)) }
        }
    }

    private fun Library.order(place: ItemPlace, sort: ShelfSort): List<String> {
        val faces = faces.update(this)
        return sort.order(itemIds(place).orEmpty().mapNotNull { faces[it]?.toShelfBook() })
    }

    /** Drops the held book when another device deleted it. */
    private fun HeldBook.refreshed(): HeldBook? = faces[face.itemId]?.let { copy(face = it) }

    /** Changes the state, takes the current library from the store, and computes the changed rows again. */
    private fun update(change: (BookcaseState) -> BookcaseState) {
        val stored = store.state.value
        if (stored.library !== library) {
            library = stored.library
            faces = faces.update(stored.library)
        }
        val next = change(state.value).let { it.copy(loading = stored.loading, held = it.held?.refreshed()) }
        val held = next.held
        val library = library?.let { library ->
            when {
                held == null -> library
                held.target == null -> library.withoutItem(held.face.itemId)
                else -> library.withMovedItem(held.face.itemId, held.target)
            }
        }
        if (library == null) {
            // Before the first load, and after the session ends.
            rows = emptyMap()
            mutableState.value = BookcaseState(loading = next.loading)
            return
        }
        if (held == null) minBoards = emptyMap()
        val oldRows = rows
        val shelves = library.shelves.map { row(oldRows, ItemPlace.OnShelf(it.id), it.name, it.itemIds, held) }
        val cart = row(oldRows, ItemPlace.Cart, name = "", library.cart, held)
        rows = (shelves + cart).associateBy { it.row.place }
        if (held != null) minBoards = rows.mapValues { it.value.row.boards }
        mutableState.value = next.copy(
            shelves = shelves.map { it.row },
            cart = cart.row,
            tallestMm = faces.tallestMm,
            lastPlaced = stored.lastPlaced?.let(::locate),
        )
    }

    private fun locate(item: PlacedItem): BookLocation? {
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
    ): ComputedRow {
        val heldHere = held?.face?.itemId?.takeIf { held.target?.place == place }
        val key = listOf(name, widthOf(place), minBoards[place], heldHere)
        val old = oldRows[place]
        if (old != null && old.key == key && old.ids == ids && (old.faces === faces || ids.all { old.faces[it] === faces[it] })) {
            return if (old.faces === faces) old else ComputedRow(old.row, ids, faces, key)
        }
        val slots = arrange(place, ids, heldHere)
        val boards = maxOf((slots.lastOrNull()?.board ?: 0) + 1, minBoards[place] ?: 1)
        val books = slots.map { PlacedBook(checkNotNull(faces[it.itemId]), it) }
        return ComputedRow(BookRow(place, name, books, boards), ids, faces, key)
    }

    private fun widthOf(place: ItemPlace): Double = if (place == ItemPlace.Cart) cartBoardMm else boardMm

    private fun arrange(place: ItemPlace, ids: List<String>, heldId: String? = null): List<BookSlot> {
        val books = ids.mapNotNull { faces[it] }.map {
            StandingBook(it.itemId, it.look.thicknessMm, it.look.heightMm, canLean = it.itemId != heldId, it.look.variation)
        }
        return arrangeOnBoards(books, widthOf(place))
    }

    private fun List<BookSlot>.indexAt(board: Int, offsetMm: Double): Int {
        val onBoard = filter { it.board == board }
        if (onBoard.isEmpty()) return size
        val before = onBoard.count { it.offsetMm + (faces[it.itemId]?.look?.thicknessMm ?: 0) / 2.0 < offsetMm }
        return onBoard.first().index + before
    }

    private companion object {
        /** Until the first [resize]. */
        const val DEFAULT_BOARD_MM = 600.0
    }
}

private fun ItemPlace.isShelf(shelfId: String) = this is ItemPlace.OnShelf && this.shelfId == shelfId

