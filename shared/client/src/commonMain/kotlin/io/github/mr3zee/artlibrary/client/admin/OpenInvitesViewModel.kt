package io.github.mr3zee.artlibrary.client.admin

import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlin.time.Instant

/**
 * One open invite in the ledger. The app never gets its code again.
 *
 * @property createdBy the user name of the administrator who made it, or `null` for an old invite
 */
data class InviteSlip(val id: String, val expiresAt: Instant, val createdBy: String?)

/**
 * @property slips the one that ends first is first. `null` before the first answer.
 * @property step the ID of the slip that the reader pulls
 * @property problem the last load failed. With [slips], they can be out of date.
 */
data class OpenInvitesState(
    val slips: List<InviteSlip>? = null,
    val step: StepState<String> = StepState(),
    val isLoading: Boolean = false,
    val problem: AdministrationProblem? = null,
)

/** The slips behind the last strip of the ledger (P-249). Nobody can open a canceled invite again, so it takes two motions. */
class OpenInvitesViewModel(
    store: AdministrationStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : AdministrationViewModel<OpenInvitesState>(OpenInvitesState(), store, dispatcher) {
    override val parts = listOf(store.invites)
    private val steps = TwoSteps<String>(scope, onChange = ::show) { id -> store.invites.change { accounts.cancelInvite(id) } }

    /** The first motion. It sends nothing. */
    fun offerCancel(inviteId: String) {
        if (isOpen(inviteId)) steps.offer(inviteId)
    }

    /** The second motion. */
    fun confirm() = steps.confirm()

    /** The way back from the first motion. It also puts the problem away. */
    fun goBack() = steps.goBack()

    private fun isOpen(inviteId: String): Boolean = store.invites.value?.invites.orEmpty().any { it.id == inviteId }

    override fun show() {
        val answer = store.invites.state.value
        steps.keepOfferIf(::isOpen)
        mutableState.value = OpenInvitesState(
            slips = answer.value?.invites?.map { InviteSlip(it.id, it.expiresAt, it.createdBy) },
            step = steps.state,
            isLoading = answer.isLoading,
            problem = answer.problem,
        )
    }

    override fun forgetOwnState() = steps.forget()
}
