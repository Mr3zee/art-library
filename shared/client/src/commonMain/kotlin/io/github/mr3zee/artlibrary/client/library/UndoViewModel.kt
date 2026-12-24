package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.client.ViewModel
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** The slip of paper that stays for a moment after the user removes something. See [UndoStore] for the rules. */
class UndoViewModel(
    private val store: UndoStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<UndoState>(store.state.value, dispatcher) {
    override fun onFirstSubscribe() {
        scope.launch { store.state.collect { mutableState.value = it } }
    }

    /** Removes a book from its shelf or from the cart, with its reads. */
    fun removeBook(itemId: String) {
        store.removeBook(itemId)
    }

    /** Takes books back that the user added a moment ago: one book, or all books of a list. */
    fun takeBack(itemIds: List<String>) {
        store.takeBack(itemIds)
    }

    /** The slip lies still in front of the user, so its time starts. See [UndoStore.slipRested]. */
    fun slipRested(number: Int) {
        store.slipRested(number)
    }

    fun undo() {
        store.undo()
    }

    fun finish() {
        store.finish()
    }

    fun dismissProblem() {
        store.dismissProblem()
    }
}
