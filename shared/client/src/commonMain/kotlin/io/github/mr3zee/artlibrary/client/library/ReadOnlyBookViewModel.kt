package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.client.ViewModel
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** @property book the book that the user pulled out, or `null` */
data class ReadOnlyBookState(val book: BookFace? = null)

/**
 * An open book that the user can only read, for example a book of a friend. The state has no private notes and no draft, and no function
 * changes the book.
 */
class ReadOnlyBookViewModel(
    private val source: RoomSource,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val shape: BookcaseShape = BookcaseShape(),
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
        val book = itemId?.let { source.state.value.library?.bookFace(it, shape) }
        if (book == null) itemId = null
        if (book != state.value.book) mutableState.value = ReadOnlyBookState(book)
    }
}
