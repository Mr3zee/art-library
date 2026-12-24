package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.client.ViewModel
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * The bookcase and the cart of a room that the user can't change, for example the room of a friend. It has the state of [BookcaseViewModel], so
 * the same components draw it. No function changes a place, a label, or an order.
 *
 * While the room loads, it shows only complete boards. The last board of the growing row is absent, because its last book can lean or stand,
 * and the next page decides it. So a book never changes its place when a page arrives (P-037).
 */
class ReadOnlyBookcaseViewModel(
    private val source: RoomSource,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val shape: BookcaseShape = BookcaseShape(),
) : ViewModel<BookcaseState>(BookcaseState(shape = shape), dispatcher) {
    private val rows = BookcaseRows(shape)
    private var library: Library? = null

    override fun onFirstSubscribe() {
        scope.launch { source.state.collect { show(state.value.held) } }
    }

    /** Takes a book into the hand. Its place stays free, and it can only return there. */
    fun pickUp(itemId: String) {
        val library = library ?: return
        if (state.value.held != null || state.value.row(itemId) == null) return
        val face = rows.faces[itemId] ?: return
        val place = library.item(itemId)?.place ?: return
        val origin = ItemTarget(place, library.itemIds(place).orEmpty().indexOf(itemId))
        show(HeldBook(face, origin, target = origin))
    }

    fun putBack() {
        if (state.value.held != null) show(held = null)
    }

    private fun show(held: HeldBook?) {
        val stored = source.state.value
        val library = stored.library
        if (library == null) {
            rows.clear()
            rows.updateFaces(null)
            this.library = null
            mutableState.value = BookcaseState(loading = stored.loading, shape = shape)
            return
        }
        if (library !== this.library) {
            this.library = library
            rows.updateFaces(library)
            rows.update(library)
        }
        mutableState.value = BookcaseState(
            loading = stored.loading,
            shelves = rows.shelves.mapNotNull { it.completeBoards(stored.growing) },
            cart = rows.cart.completeBoards(stored.growing) ?: rows.cart.copy(books = emptyList(), boards = 1),
            shape = shape,
            hasCart = stored.hasCart,
            held = held?.let(rows::refreshed),
        )
    }

    private fun BookcaseState.row(itemId: String): BookRow? =
        (shelves + cart).find { row -> row.books.any { it.face.itemId == itemId } }

    /** Returns `null` when no board of the growing row is complete. */
    private fun BookRow.completeBoards(growing: ItemPlace?): BookRow? = when {
        place != growing -> this
        boards == 1 -> null
        else -> copy(books = books.filter { it.slot.board < boards - 1 }, boards = boards - 1)
    }
}
