package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.client.ViewModel
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** @property book the book that the user pulled out, or `null` */
data class OpenBookState(val book: BookFace? = null)

/**
 * The book that the user pulled out of the shelf to read its library card.
 *
 * @param shape the bookcase that the book comes from. The book has the same size in the hand and on its board.
 */
class OpenBookViewModel(
    private val store: LibraryStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val shape: BookcaseShape = BookcaseShape(),
) : ViewModel<OpenBookState>(OpenBookState(), dispatcher) {
    override fun onFirstSubscribe() {
        scope.launch {
            // The book closes when another device deletes it.
            store.state.collect { state.value.book?.let { show(it.itemId) } }
        }
    }

    fun pullOut(itemId: String) {
        show(itemId)
    }

    fun putBack() {
        mutableState.value = OpenBookState()
    }

    private fun show(itemId: String) {
        mutableState.value = OpenBookState(store.state.value.library?.bookFace(itemId, shape))
    }
}
