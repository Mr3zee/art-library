@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.library

import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.js.ProblemView
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.library.Loading
import io.github.mr3zee.artlibrary.client.library.WingsState
import io.github.mr3zee.artlibrary.client.library.WingsViewModel
import io.github.mr3zee.artlibrary.domain.Wing

@JsExport
@JsName("createWingsViewModel")
fun createJsWingsViewModel(gateway: JsGateway): JsWingsViewModel = JsWingsViewModel(WingsViewModel(gateway.session.wings))

/** The rooms of the reader. A wing is `BOOKS`, `VIDEO`, or `GAMES`. */
@JsExport
@JsName("WingsViewModel")
class JsWingsViewModel internal constructor(private val model: WingsViewModel) :
    JsViewModel<WingsView>(model.toViewSource(::WingsView)) {
    fun reload() {
        model.reload()
    }

    /** Opens a wing as the last room. */
    fun open(wing: String) {
        model.open(Wing.valueOf(wing))
    }

    /** Shows the new order at once. @param wings each opened wing exactly once */
    fun reorder(wings: Array<String>) {
        model.reorder(wings.map(Wing::valueOf))
    }

    /** Does the failed change again. Without [WingsView.canTryAgain], it does nothing. */
    fun tryAgain() {
        model.tryAgain()
    }

    fun dismissProblem() {
        model.dismissProblem()
    }
}

/**
 * @property opened in the order of the rooms, as the server has it. `null` until the server answers.
 * @property order `opened` in the order that the reader made last, also before the server has it. After a refusal, it is `opened` again.
 * @property openable the wings that the reader can open. `null` until the server answers.
 * @property failure why the last load failed, or `null`
 * @property canTryAgain `tryAgain` can do the failed change again
 * @property isBusy a change runs. Until its end, `open` does nothing, and only the last new order waits.
 */
@JsExport
class WingsView internal constructor(state: WingsState) {
    val opened: Array<String>? = state.opened?.map { it.name }?.toTypedArray()
    val order: Array<String>? = state.order?.map { it.name }?.toTypedArray()
    val openable: Array<String>? = state.openable?.map { it.name }?.toTypedArray()
    val isLoading: Boolean = state.loading == Loading.Running
    val failure: MessageView? = (state.loading as? Loading.Failed)?.message?.let(::MessageView)
    val isBusy: Boolean = state.isBusy
    val problem: ProblemView? = state.problem?.let(::ProblemView)
    val canTryAgain: Boolean = state.canTryAgain
}
