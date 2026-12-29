package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.federation.ProxyState
import io.github.mr3zee.artlibrary.domain.AccountLimits
import io.github.mr3zee.artlibrary.domain.FriendAddress
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers

/**
 * The card of the library. The first line comes from the instance, and the other ones from `federation`.
 *
 * @property domain the end of each address, or `null` without a domain
 * @property ownAddress the complete address of the administrator, or `null` without a domain
 * @property endpoint `host:port` for other instances, or `null` without a domain
 * @property endpointsVersion the number of the [endpoint]. It only rises.
 * @property proxy `null` while `federation` doesn't answer
 */
data class LibraryCard(
    val name: String,
    val domain: String? = null,
    val ownAddress: String? = null,
    val endpoint: String? = null,
    val endpointsVersion: Long? = null,
    val proxy: ProxyState? = null,
)

/**
 * @property mode `null` before the first answer
 * @property accountsEachDay so many accounts can one source make on one day, for the words before [RegistrationMode.OPEN] (P-065)
 * @property problem the last load failed. With a [mode], it can be out of date.
 */
data class NewReadersState(
    val mode: RegistrationMode? = null,
    val step: StepState<RegistrationMode> = StepState(),
    val accountsEachDay: Int = AccountLimits.REGISTRATIONS_EACH_DAY,
    val card: LibraryCard? = null,
    val isLoading: Boolean = false,
    val problem: AdministrationProblem? = null,
)

/** The sign "New readers", and the card of the library behind it. It works also when `federation` doesn't answer. */
class NewReadersViewModel(
    store: AdministrationStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : AdministrationViewModel<NewReadersState>(NewReadersState(), store, dispatcher) {
    override val parts = listOf(store.instance, store.settings)
    private val steps = TwoSteps<RegistrationMode>(scope, onChange = ::show) { mode -> store.instance.change { accounts.setRegistrationMode(mode) } }

    /** The first motion: the sign turns halfway and shows the words of the next face. */
    fun offer(mode: RegistrationMode) {
        if (canTurnTo(mode)) steps.offer(mode)
    }

    /** The second motion. */
    fun confirm() = steps.confirm()

    /** The way back from the first motion. It also puts the problem away. */
    fun goBack() = steps.goBack()

    private fun canTurnTo(mode: RegistrationMode): Boolean = store.instance.value.let { it != null && it.registrationMode != mode }

    override fun show() {
        val answer = store.instance.state.value
        val settings = store.settings.value
        val card = answer.value?.let { LibraryCard(it.name, settings?.domain, ownAddress(settings?.domain), settings?.endpoint, settings?.endpointsVersion, settings?.proxy) }
        steps.keepOfferIf(::canTurnTo)
        mutableState.value = NewReadersState(
            mode = answer.value?.registrationMode, step = steps.state, card = card, isLoading = answer.isLoading, problem = answer.problem,
        )
    }

    override fun forgetOwnState() = steps.forget()

    private fun ownAddress(domain: String?): String? {
        val userName = store.administratorName ?: return null
        return domain?.let { FriendAddress(userName, it).toString() }
    }
}
