@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.admin

import io.github.mr3zee.artlibrary.client.admin.ReaderAction
import io.github.mr3zee.artlibrary.client.admin.ReaderStep
import io.github.mr3zee.artlibrary.client.admin.ReaderStrip
import io.github.mr3zee.artlibrary.client.admin.ReadersState
import io.github.mr3zee.artlibrary.client.admin.ReadersViewModel
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.friends.toMillis
import io.github.mr3zee.artlibrary.client.js.toViewSource

@JsExport
@JsName("createReadersViewModel")
fun createJsReadersViewModel(gateway: JsGateway): JsReadersViewModel = JsReadersViewModel(ReadersViewModel(gateway.session.administration))

/** The ledger. See `ReadersViewModel` in `shared/client` for the rules of the actions. */
@JsExport
@JsName("ReadersViewModel")
class JsReadersViewModel internal constructor(private val model: ReadersViewModel) :
    JsViewModel<ReadersView>(model.toViewSource(::ReadersView)) {
    fun refresh() = model.refresh()

    /** @param action `TURN_OFF`, `TURN_ON`, `DELETE`, `ALLOW_OTHER_LIBRARIES`, or `PAUSE_OTHER_LIBRARIES` */
    fun act(readerId: String, action: String) = model.act(readerId, ReaderAction.valueOf(action))

    fun confirm() = model.confirm()

    fun goBack() = model.goBack()

    fun markSeen() = model.markSeen()
}

/** See `ReadersState` in `shared/client`. */
@JsExport
class ReadersView internal constructor(state: ReadersState) {
    val strips: Array<ReaderStripView> = state.strips.map(::ReaderStripView).toTypedArray()
    val isLoading: Boolean = state.isLoading
    val problem: AdministrationProblemView? = state.problem?.let(::AdministrationProblemView)
    val unfinishedDeletions: Int = state.unfinishedDeletions
    val step: StepView<ReaderStepView> = state.step.toView(::ReaderStepView)
}

@JsExport
class ReaderStepView internal constructor(step: ReaderStep) {
    val readerId: String = step.readerId
    val action: String = step.action.name
}

/**
 * See `ReaderStrip` in `shared/client`.
 *
 * @property state `ACTIVE`, `OFF`, or `UNKNOWN`
 * @property hasOtherLibraries `null` without the tick box
 * @property actions the values for `act` that are possible now
 */
@JsExport
class ReaderStripView internal constructor(strip: ReaderStrip) {
    val id: String = strip.id
    val userName: String = strip.userName
    val displayName: String = strip.displayName
    val createdAtMillis: Double = strip.createdAt.toMillis()
    val state: String = strip.state.name
    val isOwn: Boolean = strip.isOwn
    val isNew: Boolean = strip.isNew
    val linkExpiresAtMillis: Double? = strip.linkExpiresAt?.toMillis()
    val hasOtherLibraries: Boolean? = strip.hasOtherLibraries
    val actions: Array<String> = strip.actions.map { it.name }.toTypedArray()
    val canGetLink: Boolean = strip.canGetLink
}
