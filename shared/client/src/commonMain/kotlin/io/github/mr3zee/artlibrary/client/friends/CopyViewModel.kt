package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.library.RoomSource
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * The copies of a friend's books. See [CopyStore] for the rules.
 *
 * @param library the own library. A copy that isn't in it any more leaves the state.
 */
class CopyViewModel(
    private val store: CopyStore,
    private val library: RoomSource,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<CopyState>(CopyState(), dispatcher) {
    override fun onFirstSubscribe() {
        scope.launch { store.state.collect { show() } }
        scope.launch { library.state.collect { show() } }
    }

    /** Copies a book of the friend to the end of the own wishlist. */
    fun copy(visitedItemId: String) {
        store.copy(visitedItemId)
    }

    /** Copies a book of the friend to an own shelf. It is unread there. */
    fun copyToShelf(visitedItemId: String, shelfId: String, index: Int = Int.MAX_VALUE) {
        store.copy(visitedItemId, ItemTarget(ItemPlace.OnShelf(shelfId), index.coerceAtLeast(0)))
    }

    fun takeBack(itemId: String) {
        store.takeBack(itemId)
    }

    fun unpack() {
        store.unpack()
    }

    fun dismissLast() {
        store.dismissLast()
    }

    fun dismissProblem() {
        store.dismissProblem()
    }

    private fun show() {
        val state = store.state.value
        val own = library.state.value.library?.items?.mapTo(mutableSetOf()) { it.id }
        mutableState.value = if (own == null || state.copies.all { it.itemId in own }) state
        else state.copy(copies = state.copies.filter { it.itemId in own })
    }
}
