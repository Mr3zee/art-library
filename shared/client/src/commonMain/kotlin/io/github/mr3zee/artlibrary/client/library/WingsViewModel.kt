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
 * @property opened in the order of the rooms. `null` until the server answers.
 * @property openable the wings that the reader can open. `null` until the server answers.
 * @property isBusy a change runs, so another one does nothing
 * @property problem why the last change failed, or `null`
 */
data class WingsState(
    val opened: List<Wing>? = null,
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
    override fun onFirstSubscribe() {
        scope.launch {
            store.state.collect { mutableState.value = state.value.copy(opened = it.wings?.opened, openable = it.wings?.openable, loading = it.loading) }
        }
        scope.launch { store.load() }
    }

    /** Asks the server again. */
    fun reload() {
        scope.launch { store.refresh() }
    }

    /** Opens a wing as the last room. */
    fun open(wing: Wing) = change { store.open(wing) }

    /** @param wings each opened wing exactly once */
    fun reorder(wings: List<Wing>) = change { store.reorder(wings) }

    private fun change(call: suspend () -> GatewayException?) {
        if (state.value.isBusy) return
        mutableState.value = state.value.copy(isBusy = true, problem = null)
        scope.launch {
            val problem = call()?.toProblem()
            mutableState.value = state.value.copy(isBusy = false, problem = problem)
        }
    }
}
