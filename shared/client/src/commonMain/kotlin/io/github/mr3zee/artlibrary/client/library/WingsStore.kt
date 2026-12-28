package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.Wings
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.toLoadFailure
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** @property wings the last answer of the server, or `null` */
data class StoredWings(val wings: Wings? = null, val loading: Loading = Loading.NotStarted)

/**
 * The wings of the reader: which rooms there are, and their order. It has no libraries, so it can answer before the first library loads.
 *
 * The room that this device showed last isn't here, because the server doesn't store it.
 *
 * All code runs on the main thread, as in a view model.
 *
 * @param onNewWing the reader got one more room, from this device or from another one. The first answer after a sign-in has no new room.
 */
class WingsStore(private val api: WingsApi, private val onNewWing: (Wing) -> Unit = {}) {
    private val mutableState = MutableStateFlow(StoredWings())
    val state: StateFlow<StoredWings> = mutableState.asStateFlow()
    private val turn = Mutex()

    /** Increases when the session ends. An answer for an older session must not reach the next account. */
    private var session = 0

    /** Asks the server, unless the store has the wings. */
    suspend fun load() {
        try {
            loaded()
        } catch (_: GatewayException) {
            // The state has the failure.
        }
    }

    /** Asks the server again, because another device can open a wing. */
    suspend fun refresh() {
        try {
            turn.withLock { fetch { getWings() } }
        } catch (_: GatewayException) {
            // The state has the failure.
        }
    }

    /**
     * Gets the rooms that the reader opened on another device. The reader didn't ask for it here, so the state doesn't show the load, and a failure changes
     * nothing.
     */
    internal suspend fun catchUp() {
        turn.withLock {
            if (state.value.loading != Loading.Done) return
            val session = session
            try {
                val wings = api.getWings()
                if (session == this.session) store(wings, known = state.value.wings)
            } catch (_: GatewayException) {
                // The next look at the app asks again.
            }
        }
    }

    /** As [load], but returns the wings, or throws the failure. Returns `null` when the session ended during the call. */
    internal suspend fun loaded(): Wings? = turn.withLock {
        state.value.wings?.takeIf { state.value.loading == Loading.Done } ?: fetch { getWings() }
    }

    /** Returns the failure, or `null`. */
    internal suspend fun open(wing: Wing): GatewayException? = change { openWing(wing) }

    /** Returns the failure, or `null`. When the wings changed on another device, the store loads them again. */
    internal suspend fun reorder(wings: List<Wing>): GatewayException? = change { reorderWings(wings) }

    internal fun clear() {
        session++
        mutableState.value = StoredWings()
    }

    /** A change also ends without its caller. */
    private suspend fun change(call: suspend WingsApi.() -> Wings): GatewayException? {
        val session = session
        return turn.withLock {
            // The account of the caller is gone.
            if (session != this.session) return null
            withContext(NonCancellable) {
                try {
                    val wings = api.call()
                    if (session == this@WingsStore.session) store(wings, known = state.value.wings)
                    null
                } catch (e: GatewayException) {
                    if (e.isResultUnknown || e.error?.code == ApiErrorCode.WINGS_CHANGED) reload()
                    e
                }
            }
        }
    }

    private fun store(wings: Wings, known: Wings?) {
        mutableState.value = StoredWings(wings, Loading.Done)
        if (known != null) (wings.opened - known.opened.toSet()).forEach(onNewWing)
    }

    private suspend fun reload() {
        try {
            fetch { getWings() }
        } catch (_: GatewayException) {
            // The state has the failure, and the caller has the first one.
        }
    }

    private suspend fun fetch(call: suspend WingsApi.() -> Wings): Wings? {
        val session = session
        val before = state.value
        mutableState.value = before.copy(loading = Loading.Running)
        try {
            val wings = api.call()
            if (session != this.session) return null
            store(wings, before.wings)
            return wings
        } catch (e: GatewayException) {
            if (session == this.session) mutableState.value = before.copy(loading = Loading.Failed(e.toLoadFailure()))
            throw e
        } catch (e: CancellationException) {
            if (session == this.session) mutableState.value = before
            throw e
        }
    }
}
