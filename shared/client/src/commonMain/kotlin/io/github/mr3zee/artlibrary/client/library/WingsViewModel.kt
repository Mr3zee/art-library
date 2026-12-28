package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.canPass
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
 * @property canTryAgain [WingsViewModel.tryAgain] can do the failed change again
 */
data class WingsState(
    val opened: List<Wing>? = null,
    val order: List<Wing>? = null,
    val openable: List<Wing>? = null,
    val loading: Loading = Loading.NotStarted,
    val isBusy: Boolean = false,
    val problem: Problem? = null,
    val canTryAgain: Boolean = false,
)

/** The rooms of the reader. */
class WingsViewModel(
    private val store: WingsStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<WingsState>(WingsState(), dispatcher) {
    /** The last order of the reader that the server doesn't have yet. */
    private var wanted: List<Wing>? = null
    private var retry: (() -> Unit)? = null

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
    fun open(wing: Wing) {
        change({ open(wing) }) {
            // The answer got lost, but the server has the room.
            store.open(wing)?.takeUnless { it.isResultUnknown && wing in store.state.value.wings?.opened.orEmpty() }
        }
    }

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
        change({ reorder(wings) }) { null }
    }

    /** Does the failed change again. Without [WingsState.canTryAgain], it does nothing. */
    fun tryAgain() {
        val retry = retry ?: return
        dismissProblem()
        retry()
    }

    fun dismissProblem() {
        retry = null
        mutableState.value = state.value.copy(problem = null, canTryAgain = false)
    }

    /** After the call, the order that waits goes to the server. */
    private fun change(again: () -> Unit, call: suspend () -> GatewayException?) {
        if (state.value.isBusy) return
        dismissProblem()
        mutableState.value = state.value.copy(isBusy = true)
        scope.launch {
            val problem = (call() ?: sendOrder())?.toProblem()
            wanted = null
            retry = again.takeIf { problem?.kind?.canPass == true }
            mutableState.value = state.value.copy(isBusy = false, order = state.value.opened, problem = problem, canTryAgain = retry != null)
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
