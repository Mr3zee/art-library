@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.admin

import io.github.mr3zee.artlibrary.client.admin.InviteSlip
import io.github.mr3zee.artlibrary.client.admin.OpenInvitesState
import io.github.mr3zee.artlibrary.client.admin.OpenInvitesViewModel
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.friends.toMillis
import io.github.mr3zee.artlibrary.client.js.toViewSource

@JsExport
@JsName("createOpenInvitesViewModel")
fun createJsOpenInvitesViewModel(gateway: JsGateway): JsOpenInvitesViewModel =
    JsOpenInvitesViewModel(OpenInvitesViewModel(gateway.session.administration))

/** The slips of the open invites in the ledger. See `OpenInvitesViewModel` in `shared/client`. */
@JsExport
@JsName("OpenInvitesViewModel")
class JsOpenInvitesViewModel internal constructor(private val model: OpenInvitesViewModel) :
    JsViewModel<OpenInvitesView>(model.toViewSource(::OpenInvitesView)) {
    fun refresh() = model.refresh()

    fun offerCancel(inviteId: String) = model.offerCancel(inviteId)

    fun confirm() = model.confirm()

    fun goBack() = model.goBack()
}

/**
 * See `OpenInvitesState` in `shared/client`.
 *
 * @property slips `null` before the first answer
 */
@JsExport
class OpenInvitesView internal constructor(state: OpenInvitesState) {
    val slips: Array<InviteSlipView>? = state.slips?.map(::InviteSlipView)?.toTypedArray()
    val isLoading: Boolean = state.isLoading
    val problem: AdministrationProblemView? = state.problem?.let(::AdministrationProblemView)
    val step: StepView<InviteStepView> = state.step.toView(::InviteStepView)
}

@JsExport
class InviteStepView internal constructor(val inviteId: String)

/** See `InviteSlip` in `shared/client`. */
@JsExport
class InviteSlipView internal constructor(slip: InviteSlip) {
    val id: String = slip.id
    val expiresAtMillis: Double = slip.expiresAt.toMillis()
    val createdBy: String? = slip.createdBy
}
