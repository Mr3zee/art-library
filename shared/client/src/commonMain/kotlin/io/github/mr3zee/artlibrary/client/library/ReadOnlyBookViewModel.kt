package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.client.ViewModel
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** @property book the book that the user pulled out, or `null` */
data class ReadOnlyBookState(val book: BookFace? = null)

/**
 * An open book that the user can only read: a book of a friend, or an own book in the crate. The state has no private notes and no draft, and
 * no function changes the book. [CrateState] has the private notes of the books in the crate.
 *
 * @param booksOf the books that the user can open
 */
class ReadOnlyBookViewModel(
    private val source: RoomSource,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val shape: BookcaseShape = BookcaseShape(),
    private val booksOf: (Library) -> List<LibraryItem> = Library::items,
) : ViewModel<ReadOnlyBookState>(ReadOnlyBookState(), dispatcher) {
    private var itemId: String? = null

    override fun onFirstSubscribe() {
        // The book closes when the owner hides or removes it, and when the visit ends.
        scope.launch { source.state.collect { show() } }
    }

    fun pullOut(itemId: String) {
        this.itemId = itemId
        show()
    }

    fun putBack() {
        itemId = null
        show()
    }

    private fun show() {
        val book = source.state.value.library?.let { library ->
            booksOf(library).find { it.id == itemId }?.let { library.bookFace(it, shape) }
        }
        if (book == null) itemId = null
        if (book != state.value.book) mutableState.value = ReadOnlyBookState(book)
    }

    companion object {
        /** Opens the books in the crate. The book closes when it leaves the crate, on any device. */
        fun ofCrate(
            store: LibraryStore,
            dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
            shape: BookcaseShape = BookcaseShape(),
        ) = ReadOnlyBookViewModel(store, dispatcher, shape) { library -> library.crate.map { it.item } }
    }
}
