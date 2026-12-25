@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.library

import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.ProblemView
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.library.UndoState
import io.github.mr3zee.artlibrary.client.library.UndoViewModel

@JsExport
@JsName("createUndoViewModel")
fun createJsUndoViewModel(gateway: JsGateway): JsUndoViewModel = JsUndoViewModel(UndoViewModel(gateway.session.undo))

/** See `UndoStore` in `shared/client` for the rules of the actions. */
@JsExport
@JsName("UndoViewModel")
class JsUndoViewModel internal constructor(private val model: UndoViewModel) :
    JsViewModel<UndoView>(model.toViewSource(::UndoView)) {
    fun takeBack(itemIds: Array<String>) {
        model.takeBack(itemIds.toList())
    }

    fun dismissProblem() {
        model.dismissProblem()
    }
}

@JsExport
class UndoView internal constructor(state: UndoState) {
    val problem: ProblemView? = state.problem?.let(::ProblemView)
}
