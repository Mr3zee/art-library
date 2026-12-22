package io.github.mr3zee.artlibrary.client

import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The state and the actions of one world object.
 *
 * All code of a view model runs on the main thread, so it needs no locks.
 *
 * @param State an immutable type
 */
abstract class ViewModel<State>(
    initialState: State,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : AutoCloseable {
    internal val scope = CoroutineScope(SupervisorJob() + dispatcher)
    internal val mutableState = MutableStateFlow(initialState)

    val state: StateFlow<State> = mutableState.asStateFlow()

    /** Cancels all work. The UI calls it when it removes the object. */
    override fun close() {
        scope.cancel()
    }
}
