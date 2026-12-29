@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.admin

import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.client.admin.LibraryCard
import io.github.mr3zee.artlibrary.client.admin.NewReadersState
import io.github.mr3zee.artlibrary.client.admin.NewReadersViewModel
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.toViewSource

@JsExport
@JsName("createNewReadersViewModel")
fun createJsNewReadersViewModel(gateway: JsGateway): JsNewReadersViewModel =
    JsNewReadersViewModel(NewReadersViewModel(gateway.session.administration))

/** The sign "New readers". See `NewReadersViewModel` in `shared/client` for the rules of the actions. */
@JsExport
@JsName("NewReadersViewModel")
class JsNewReadersViewModel internal constructor(private val model: NewReadersViewModel) :
    JsViewModel<NewReadersView>(model.toViewSource(::NewReadersView)) {
    fun refresh() = model.refresh()

    /** @param mode `OPEN`, `INVITE`, or `CLOSED` */
    fun offer(mode: String) = model.offer(RegistrationMode.valueOf(mode))

    fun confirm() = model.confirm()

    fun goBack() = model.goBack()
}

/**
 * See `NewReadersState` in `shared/client`.
 *
 * @property mode `OPEN`, `INVITE`, or `CLOSED`, or `null` before the first answer
 * @property step its steps are modes
 */
@JsExport
class NewReadersView internal constructor(state: NewReadersState) {
    val mode: String? = state.mode?.name
    val step: StepView<String> = state.step.toView { it.name }
    val accountsEachDay: Int = state.accountsEachDay
    val card: LibraryCardView? = state.card?.let(::LibraryCardView)
    val isLoading: Boolean = state.isLoading
    val problem: AdministrationProblemView? = state.problem?.let(::AdministrationProblemView)
}

/** See `LibraryCard` in `shared/client`. @property proxy `NO_PROBLEM`, `NOT_TRUSTED`, `CLIENT_NOT_NAMED`, `UNKNOWN`, or `null` */
@JsExport
class LibraryCardView internal constructor(card: LibraryCard) {
    val name: String = card.name
    val domain: String? = card.domain
    val ownAddress: String? = card.ownAddress
    val endpoint: String? = card.endpoint
    val endpointsVersion: Double? = card.endpointsVersion?.toDouble()
    val proxy: String? = card.proxy?.name
}
