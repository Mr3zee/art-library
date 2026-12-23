@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.library

import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.ProblemView
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.library.UndoSlip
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
    fun removeBook(itemId: String) {
        model.removeBook(itemId)
    }

    fun takeBack(itemIds: Array<String>) {
        model.takeBack(itemIds.toList())
    }

    fun slipRested(number: Int) {
        model.slipRested(number)
    }

    fun undo() {
        model.undo()
    }

    fun finish() {
        model.finish()
    }

    fun dismissProblem() {
        model.dismissProblem()
    }
}

@JsExport
class UndoView internal constructor(state: UndoState) {
    val slip: UndoSlipView? = state.slip?.let(::UndoSlipView)
    val problem: ProblemView? = state.problem?.let(::ProblemView)
}

/**
 * @property removed `READ`, `BOOK`, `SHELF`, or `STATUS`
 * @property startedAtMillis the time of the removal, as `Date.now()` gives it
 * @property restedAtMillis the time when the slip came to rest, or `null` while it is on its way
 * @property windowMillis the time from [restedAtMillis] to the end of the slip
 * @property number is different for each removal
 */
@JsExport
class UndoSlipView internal constructor(slip: UndoSlip) {
    val removed: String = slip.removed.name
    val text: String = slip.text
    val startedAtMillis: Double = slip.startedAt.toEpochMilliseconds().toDouble()
    val restedAtMillis: Double? = slip.restedAt?.toEpochMilliseconds()?.toDouble()
    val windowMillis: Int = slip.window.inWholeMilliseconds.toInt()
    val number: Int = slip.number
}
