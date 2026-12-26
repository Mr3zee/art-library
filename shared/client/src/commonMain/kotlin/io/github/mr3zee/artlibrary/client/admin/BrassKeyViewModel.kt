package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.federation.FederationSettings
import io.github.mr3zee.artlibrary.api.federation.ProxyState
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers

/** What needs the attention of the administrator. The first cause in this order wins. */
enum class KeeperTag { KEY_REFUSED, NO_KEY_COPY, PROXY_PROBLEM, NOTHING }

/**
 * @property isKeyRefused all known instances refuse the key of this one
 * @property isCopyMissing the administrator didn't confirm a copy of the key
 * @property proxy the state of the reverse proxy in front of the web app
 * @property tag the most important one of the three
 */
data class BrassKeyState(
    val isKeyRefused: Boolean = false,
    val isCopyMissing: Boolean = false,
    val proxy: ProxyState = ProxyState.UNKNOWN,
    val tag: KeeperTag = KeeperTag.NOTHING,
)

/** The brass key that leads to the keeper's side. It only shows, and it changes nothing. */
class BrassKeyViewModel(
    store: AdministrationStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : AdministrationViewModel<BrassKeyState>(BrassKeyState(), store, dispatcher) {
    override val parts = listOf(store.settings)

    override fun show() {
        mutableState.value = store.settings.value?.let(::stateOf) ?: BrassKeyState()
    }

    private fun stateOf(settings: FederationSettings): BrassKeyState {
        val isCopyMissing = settings.key?.backupConfirmed == false
        val tag = when {
            settings.ownKeyRejected -> KeeperTag.KEY_REFUSED
            isCopyMissing -> KeeperTag.NO_KEY_COPY
            settings.proxy == ProxyState.NOT_TRUSTED || settings.proxy == ProxyState.CLIENT_NOT_NAMED -> KeeperTag.PROXY_PROBLEM
            else -> KeeperTag.NOTHING
        }
        return BrassKeyState(settings.ownKeyRejected, isCopyMissing, settings.proxy, tag)
    }

    override fun forgetOwnState() = Unit
}
