package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.toProblem
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * @property opened in the order of the rooms, as the server has it. `null` until the server answers.
 * @property order [opened] in the order that the reader made last. The server perhaps doesn't have it yet. After a refusal, it is [opened] again.
 * @property openable the wings that the reader can open. `null` until the server answers.
 * @property isBusy a change runs. Until its end, [WingsViewModel.open] does nothing, and only the last new order waits.
 * @property problem why the last change failed, or `null`
 */
data class WingsState(
    val opened: List<Wing>? = null,
    val order: List<Wing>? = null,
    val openable: List<Wing>? = null,
    val loading: Loading = Loading.NotStarted,
    val isBusy: Boolean = false,
    val problem: Problem? = null,
)

/** The rooms of the reader. */
class WingsViewModel(
    private val store: WingsStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<WingsState>(WingsState(), dispatcher) {
    /** The last order of the reader that the server doesn't have yet. */
    private var wanted: List<Wing>? = null

    override fun onFirstSubscribe() {
        scope.launch {
            store.state.collect {
                val opened = it.wings?.opened
                // Another device can open a room, and another reader can sign in.
                if (opened?.toSet() != wanted?.toSet()) wanted = null
                mutableState.value = state.value.copy(opened = opened, order = wanted ?: opened, openable = it.wings?.openable, loading = it.loading)
            }
        }
        scope.launch { store.load() }
    }

    /** Asks the server again. */
    fun reload() {
        scope.launch { store.refresh() }
    }

    /** Opens a wing as the last room. */
    fun open(wing: Wing) = change { store.open(wing) }

    /**
     * Shows the new order at once. The reader can move the next room before the server answers, and then the server gets only the last order.
     *
     * @param wings each opened wing exactly once
     */
    fun reorder(wings: List<Wing>) {
        val opened = state.value.opened ?: return
        if (wings.size != opened.size || wings.toSet() != opened.toSet()) return
        wanted = wings
        mutableState.value = state.value.copy(order = wings)
        change { null }
    }

    /** After the call, the order that waits goes to the server. */
    private fun change(call: suspend () -> GatewayException?) {
        if (state.value.isBusy) return
        mutableState.value = state.value.copy(isBusy = true, problem = null)
        scope.launch {
            val failure = call() ?: sendOrder()
            wanted = null
            mutableState.value = state.value.copy(isBusy = false, order = state.value.opened, problem = failure?.toProblem())
        }
    }

    private suspend fun sendOrder(): GatewayException? {
        while (true) {
            val order = wanted?.takeIf { it != state.value.opened } ?: return null
            store.reorder(order)?.let { return it }
            // The session ended during the call, or the server has another order than the one it got.
            if (wanted == order) return null
        }
    }
}
