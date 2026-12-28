package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.friends.Friends
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.library.Loading
import io.github.mr3zee.artlibrary.client.toProblem
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlin.time.Duration

/**
 * @property friends the last answer of the server, or `null` before the first load and without a session
 * @property owner increases when the reader changes. A view model then forgets its own texts too.
 */
data class StoredFriends(val friends: Friends? = null, val loading: Loading = Loading.NotStarted, val owner: Int = 0)

/**
 * The friends, the requests, the letters, and the invite links that all view models of one client share. Each answer has the complete state, so the
 * calls run one at a time and the last answer wins.
 *
 * All code runs on the main thread, as in a view model.
 */
class FriendsStore(private val api: FriendsApi) {
    private val mutableState = MutableStateFlow(StoredFriends())
    val state: StateFlow<StoredFriends> = mutableState.asStateFlow()

    private val turn = Mutex()

    /** A world object needs the friends, so the next reader needs them too. */
    private var isUsed = false

    /** The number of loads that started. */
    private var loads = 0

    /** Loads the friends, unless the last load had a success. */
    suspend fun load() {
        isUsed = true
        turn.withLock { if (state.value.loading != Loading.Done) reload() }
    }

    /** Asks the server for the current state. Several calls at the same time make one request. */
    suspend fun refresh() {
        isUsed = true
        val before = loads
        turn.withLock { if (loads == before) reload() }
    }

    /**
     * Sends a change after all changes before it. After an unknown result and after a conflict, it loads the friends again. The change also ends
     * without its caller, for example when a view model closes.
     *
     * @param atLeast nobody sees the result before this time ends
     * @return the reason why it failed, or `null`
     */
    internal suspend fun change(atLeast: Duration = Duration.ZERO, send: suspend FriendsApi.() -> Friends): GatewayException? {
        val owner = state.value.owner
        return turn.withLock {
            withContext(NonCancellable) {
                if (owner != state.value.owner) return@withContext signedOut()
                try {
                    val friends = lasting(atLeast) { api.send() }
                    if (owner == state.value.owner) mutableState.value = state.value.copy(friends = friends, loading = Loading.Done)
                    null
                } catch (e: GatewayException) {
                    if (owner == state.value.owner && (e.isResultUnknown || e.status == 404 || e.status == 409)) reload()
                    e
                }
            }
        }
    }

    /** Forgets everything when the session ends. */
    internal fun clear() {
        mutableState.value = StoredFriends(owner = state.value.owner + 1)
    }

    /** Loads the friends of the next reader when a world object shows them. */
    internal suspend fun loadIfUsed() {
        if (isUsed) load()
    }

    private suspend fun reload() {
        loads++
        val owner = state.value.owner
        mutableState.value = state.value.copy(loading = Loading.Running)
        try {
            val friends = api.getFriends()
            if (owner == state.value.owner) mutableState.value = StoredFriends(friends, Loading.Done, owner)
        } catch (e: GatewayException) {
            if (owner == state.value.owner) mutableState.value = state.value.copy(loading = Loading.Failed(e.toProblem().message))
        } catch (e: CancellationException) {
            // A view model can close during the load.
            if (owner == state.value.owner) mutableState.value = state.value.copy(loading = Loading.NotStarted)
            throw e
        }
    }

    private fun signedOut() =
        GatewayException("Nobody is signed in.", 401, isSent = false, reason = ClientMessages.problemSignedOut())
}

/** Runs [block], and returns or fails after at least [time]. */
internal suspend fun <T> lasting(time: Duration, block: suspend () -> T): T = coroutineScope {
    val timer = launch { delay(time) }
    val result = try {
        Result.success(block())
    } catch (e: GatewayException) {
        Result.failure(e)
    }
    timer.join()
    result.getOrThrow()
}
