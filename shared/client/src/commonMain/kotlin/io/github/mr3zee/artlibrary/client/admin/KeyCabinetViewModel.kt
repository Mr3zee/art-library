package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.federation.FederationSettings
import io.github.mr3zee.artlibrary.api.federation.InstanceKey
import io.github.mr3zee.artlibrary.api.federation.ProxyState
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers

enum class KeyAction {
    /** The administrator has a copy of the key file. */
    CONFIRM_COPY,

    /** Makes a new key. The old one is worthless after it. */
    REPLACE,

    /** The administrator knows that the published document has the new key. */
    FINISH_REPLACEMENT,
}

/** @property keyId the key that the administrator saw at the first motion. The server refuses the action for another key. */
data class KeyStep(val action: KeyAction, val keyId: String)

/** The most important thing on the keeper's side, for the tag at the brass key. The first cause in this order wins. */
enum class KeeperTag { KEY_REFUSED, NO_KEY_COPY, PROXY_PROBLEM, NOTHING }

/**
 * @property key `null` before the first answer and without a domain
 * @property isRefused all known instances refuse the key
 * @property problem the last load failed. With a [key], it can be out of date.
 */
data class KeyCabinetState(
    val key: InstanceKey? = null,
    val isRefused: Boolean = false,
    val tag: KeeperTag = KeeperTag.NOTHING,
    val isLoading: Boolean = false,
    val problem: AdministrationProblem? = null,
    val step: StepState<KeyStep> = StepState(),
)

/** The key cabinet: the key of the instance, its copy, and its replacement. It never has a private key, because no answer of the server has one. */
class KeyCabinetViewModel(
    store: AdministrationStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : AdministrationViewModel<KeyCabinetState>(KeyCabinetState(), store, dispatcher) {
    override val parts = listOf(store.settings)
    private val steps = TwoSteps(scope, onChange = ::show, run = ::send)

    /** The first motion. It keeps the ID of the key, so the second motion is never about another key. */
    fun offer(action: KeyAction) {
        store.settings.value?.key?.let { stepOf(action, it) }?.let(steps::offer)
    }

    /** The second motion. */
    fun confirm() = steps.confirm()

    /** The way back from the first motion. It also puts the problem away. */
    fun goBack() = steps.goBack()

    /** Returns `null` when the action isn't possible for [key]. */
    private fun stepOf(action: KeyAction, key: InstanceKey): KeyStep? = when (action) {
        KeyAction.CONFIRM_COPY -> KeyStep(action, key.id).takeIf { !key.backupConfirmed }
        KeyAction.REPLACE -> KeyStep(action, key.id).takeIf { !key.rotationWaits }
        KeyAction.FINISH_REPLACEMENT -> key.nextKeyId?.let { KeyStep(action, it) }.takeIf { key.rotationWaits }
    }

    private suspend fun send(step: KeyStep): AdministrationProblem? = store.settings.change {
        when (step.action) {
            KeyAction.CONFIRM_COPY -> federation.confirmKeyBackup(step.keyId)
            KeyAction.REPLACE -> federation.rotateKey(step.keyId)
            KeyAction.FINISH_REPLACEMENT -> federation.finishKeyRotation(step.keyId)
        }
    }

    override fun show() {
        val answer = store.settings.state.value
        val settings = answer.value
        val key = settings?.key
        steps.keepOfferIf { step -> key != null && stepOf(step.action, key) == step }
        mutableState.value = KeyCabinetState(
            key, settings?.ownKeyRejected == true, tagOf(settings), answer.isLoading, answer.problem, steps.state,
        )
    }

    private fun tagOf(settings: FederationSettings?): KeeperTag = when {
        settings == null -> KeeperTag.NOTHING
        settings.ownKeyRejected -> KeeperTag.KEY_REFUSED
        settings.key?.backupConfirmed == false -> KeeperTag.NO_KEY_COPY
        settings.proxy == ProxyState.NOT_TRUSTED || settings.proxy == ProxyState.CLIENT_NOT_NAMED -> KeeperTag.PROXY_PROBLEM
        else -> KeeperTag.NOTHING
    }

    override fun forgetOwnState() = steps.forget()
}
