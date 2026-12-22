@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js

import io.github.mr3zee.artlibrary.client.ViewModel
import kotlinx.coroutines.launch

/**
 * A view model for TypeScript. The functions fit `useSyncExternalStore` of React.
 *
 * Each feature has a subclass that adds the actions, and a function that creates it.
 *
 * @param View an exported class with the state in types that TypeScript can use
 */
@JsExport
@JsName("ViewModel")
abstract class JsViewModel<out View> internal constructor(private val source: ViewSource<View>) {
    /** Calls [onChange] after each change of the state. Returns the function that ends the subscription. */
    fun subscribe(onChange: () -> Unit): () -> Unit {
        val job = source.model.scope.launch { source.model.state.collect { onChange() } }
        return { job.cancel() }
    }

    /** Returns the same object until the state changes. */
    fun getSnapshot(): View = source.snapshot()

    /** Cancels all work of the view model. */
    fun close() {
        source.model.close()
    }
}

internal class ViewSource<out View>(val model: ViewModel<*>, val snapshot: () -> View)

/** Converts each state only once, because React compares the snapshots by identity. */
internal fun <State, View> ViewModel<State>.toViewSource(toView: (State) -> View): ViewSource<View> {
    var lastState = state.value
    var lastView = toView(lastState)
    return ViewSource(this) {
        val current = state.value
        if (current !== lastState) {
            lastState = current
            lastView = toView(current)
        }
        lastView
    }
}
