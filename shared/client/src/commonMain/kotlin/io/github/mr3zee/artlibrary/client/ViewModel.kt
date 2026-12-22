package io.github.mr3zee.artlibrary.client

import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * The state and the actions of one world object.
 *
 * All code of a view model runs on the main thread, so it needs no locks.
 *
 * A constructor must not start work, because React can create a view model and never use it. Work starts
 * in an action or in [onFirstSubscribe].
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

    private var hasSubscriber = false

    /** Loads the first data of the object. The UI is on the screen when this function runs. */
    internal open fun onFirstSubscribe() {}

    /** Calls [onChange] for the current state and after each change, until the returned job is cancelled. */
    internal fun subscribe(onChange: () -> Unit): Job {
        val job = scope.launch { state.collect { onChange() } }
        if (!hasSubscriber) {
            hasSubscriber = true
            onFirstSubscribe()
        }
        return job
    }

    /** Cancels all work. The UI calls it when it removes the object. */
    override fun close() {
        scope.cancel()
    }
}
