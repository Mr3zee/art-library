package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.friends.SharingSettings
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.friends.WingSharing
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.library.Loading
import io.github.mr3zee.artlibrary.client.toProblem
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * @property settings the last answer of the server, or `null`
 * @property wanted the switches that the user chose and the server doesn't have yet, or `null`
 * @property wantedWings the rooms that the user opened or closed for friends and that the server doesn't have yet
 * @property owner increases when the reader changes
 */
data class StoredSharing(
    val settings: SharingSettings? = null,
    val wanted: SharingSwitches? = null,
    val wantedWings: Map<Wing, Boolean> = emptyMap(),
    val loading: Loading = Loading.NotStarted,
    val owner: Int = 0,
) {
    val switches: SharingSwitches? get() = wanted ?: settings?.switches
    val wings: List<WingSharing> get() = settings?.wings.orEmpty().map { it.copy(isShared = wantedWings[it.wing] ?: it.isShared) }
}

/** What the friends of the reader see. All code runs on the main thread, as in a view model. */
class SharingStore(private val api: SharingApi) {
    private val mutableState = MutableStateFlow(StoredSharing())
    val state: StateFlow<StoredSharing> = mutableState.asStateFlow()
    private val turn = Mutex()
    private var isUsed = false

    suspend fun load() {
        isUsed = true
        turn.withLock { if (state.value.loading != Loading.Done) reload() }
    }

    suspend fun refresh() {
        isUsed = true
        turn.withLock { reload() }
    }

    /**
     * Shows the switches at once and sends them. When the user changes them again before the answer, only the last ones go out next. After a failure, the
     * state has the switches of the server again.
     */
    internal suspend fun setSwitches(switches: SharingSwitches): GatewayException? {
        val owner = state.value.owner
        mutableState.value = state.value.copy(wanted = switches)
        return inTurn(owner) {
            val wanted = state.value.wanted ?: return@inTurn null
            val error = send(owner) { setSwitches(wanted) }
            if (owner == state.value.owner && (error != null || state.value.wanted == wanted)) {
                mutableState.value = state.value.copy(wanted = null)
            }
            error
        }
    }

    /** Opens a room for friends, or closes it. It works as [setSwitches]. */
    internal suspend fun setWingShared(wing: Wing, isShared: Boolean): GatewayException? {
        val owner = state.value.owner
        mutableState.value = state.value.run { copy(wantedWings = wantedWings + (wing to isShared)) }
        return inTurn(owner) {
            val wanted = state.value.wantedWings[wing] ?: return@inTurn null
            val error = send(owner) { setWingShared(wing, wanted) }
            if (owner == state.value.owner && (error != null || state.value.wantedWings[wing] == wanted)) {
                mutableState.value = state.value.run { copy(wantedWings = wantedWings - wing) }
            }
            error
        }
    }

    internal suspend fun removeFriendsLetter(): GatewayException? {
        val owner = state.value.owner
        return inTurn(owner) { send(owner) { removeFriendsLetter() } }
    }

    internal fun clear() {
        mutableState.value = StoredSharing(owner = state.value.owner + 1)
    }

    internal suspend fun loadIfUsed() {
        if (isUsed) load()
    }

    /** A change also ends without its caller. */
    private suspend fun inTurn(owner: Int, work: suspend () -> GatewayException?): GatewayException? = turn.withLock {
        withContext(NonCancellable) { if (owner == state.value.owner) work() else null }
    }

    private suspend fun send(owner: Int, call: suspend SharingApi.() -> SharingSettings): GatewayException? = try {
        val settings = api.call()
        if (owner == state.value.owner) mutableState.value = state.value.copy(settings = settings, loading = Loading.Done)
        null
    } catch (e: GatewayException) {
        if (e.isResultUnknown && owner == state.value.owner) reload()
        e
    }

    private suspend fun reload() {
        val owner = state.value.owner
        mutableState.value = state.value.copy(loading = Loading.Running)
        var loading: Loading = Loading.NotStarted
        try {
            val settings = api.getSharing()
            if (owner == state.value.owner) mutableState.value = state.value.copy(settings = settings)
            loading = Loading.Done
        } catch (e: GatewayException) {
            loading = Loading.Failed(e.toProblem().message)
        } finally {
            if (owner == state.value.owner) mutableState.value = state.value.copy(loading = loading)
        }
    }
}
