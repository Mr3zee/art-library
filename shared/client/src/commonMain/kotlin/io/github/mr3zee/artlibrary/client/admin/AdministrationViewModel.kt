package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.client.ViewModel
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.launch

/**
 * One object of the administration. Its state comes from the last answers in [store] and from the few things that only this object knows, for
 * example the first motion. [forget] removes both, and [AdministrationStore] calls it before the next reader comes.
 */
abstract class AdministrationViewModel<State> internal constructor(
    emptyState: State,
    internal val store: AdministrationStore,
    dispatcher: CoroutineDispatcher,
) : ViewModel<State>(emptyState, dispatcher) {
    /** The answers that this object shows. */
    internal abstract val parts: List<AdministrationStore.Part<*>>

    /** Calculates the state again. Without data, the result is the empty state. */
    internal abstract fun show()

    /** Removes what only this object knows. */
    internal abstract fun forgetOwnState()

    override fun onFirstSubscribe() {
        store.add(this)
        for (part in parts) scope.launch { part.state.collect { show() } }
        load()
    }

    internal fun load() {
        for (part in parts) scope.launch { part.load() }
    }

    /** Asks the server again, for example when the reader opens the object. */
    fun refresh() {
        for (part in parts) scope.launch { part.refresh() }
    }

    internal fun forget() {
        forgetOwnState()
        show()
    }

    /** A closed object keeps nothing of its own, for example no password link. */
    override fun close() {
        super.close()
        store.remove(this)
        forget()
    }
}
