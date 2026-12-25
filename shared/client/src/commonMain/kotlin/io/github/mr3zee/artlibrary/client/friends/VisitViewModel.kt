package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** The way to the room of a friend and back. See [VisitStore] for the rules. The room itself is in `ReadOnlyBookcaseViewModel`. */
class VisitViewModel(
    private val store: VisitStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<VisitState>(store.visit.value, dispatcher) {
    override fun onFirstSubscribe() {
        scope.launch { store.visit.collect { mutableState.value = it } }
    }

    fun start(friendId: String, wing: Wing = Wing.BOOKS) {
        store.start(friendId, wing)
    }

    /** Another room of the same friend. */
    fun goTo(wing: Wing) {
        store.goTo(wing)
    }

    fun tryAgain() {
        store.tryAgain()
    }

    /** Call it when the window gets the focus, and for each wish of the user to see the newest version. */
    fun refresh() {
        store.refresh()
    }

    fun finishClosing() {
        store.finishClosing()
    }

    fun leave() {
        store.leave()
    }

    fun forgetCovers() {
        store.forgetCovers()
    }
}
