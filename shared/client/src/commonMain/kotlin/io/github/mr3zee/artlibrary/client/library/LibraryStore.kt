package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.ApplyResult
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.with
import io.github.mr3zee.artlibrary.client.GatewayException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * @property library the last library from the server with the changes that aren't saved yet, or `null`
 * before the first load
 */
data class StoredLibrary(val library: Library? = null, val loading: Loading = Loading.NotStarted)

sealed interface Loading {
    data object NotStarted : Loading
    data object Running : Loading
    data object Done : Loading

    /** The library in the store can be out of date. The next change loads it again first. */
    data class Failed(val message: String) : Loading
}

sealed interface ChangeResult {
    /** The server saved the change, and the store has it. */
    data class Saved(val change: LibraryChange) : ChangeResult

    /** The server or the store rejected the change, and nothing changed. */
    data class Rejected(val code: ApiErrorCode?, val message: String) : ChangeResult

    /** The server can have saved the change. The store loaded the library again, or it tried to. */
    data class Unknown(val message: String) : ChangeResult
}

/**
 * The library that all view models of one client share. It follows the rules of [LibraryApi]: it sends the
 * changes one at a time, and it loads the library again after a gap in the revisions and after an unknown
 * result.
 *
 * All code runs on the main thread, as in a view model.
 */
class LibraryStore(private val api: LibraryApi) {
    private class Pending(val preview: (Library) -> Library)

    private val mutableState = MutableStateFlow(StoredLibrary())
    val state: StateFlow<StoredLibrary> = mutableState.asStateFlow()

    private val turn = Mutex()
    private val pending = mutableListOf<Pending>()
    private var saved: Library? = null
    private var isOutdated = true

    /** Loads the library, unless the store has the current one. */
    suspend fun load() {
        turn.withLock {
            if (isOutdated) reload()
            publish()
        }
    }

    /** Loads the library again to get the changes from other devices. */
    suspend fun refresh() {
        turn.withLock {
            isOutdated = true
            reload()
            publish()
        }
    }

    /**
     * Shows the result of [preview] at once and sends the change after all changes before it. When the
     * change fails, the preview disappears.
     *
     * @param preview must accept a library without the changed objects, because another device can delete them
     * @param send gets the library without the previews of later changes
     */
    suspend fun change(
        preview: (Library) -> Library,
        send: suspend LibraryApi.(Library) -> LibraryChange,
    ): ChangeResult {
        val entry = Pending(preview)
        pending += entry
        publish()
        try {
            return turn.withLock {
                if (isOutdated) reload()?.let { return@withLock ChangeResult.Rejected(code = null, it) }
                sendNext(checkNotNull(saved), send)
            }
        } finally {
            pending -= entry
            publish()
        }
    }

    private suspend fun sendNext(current: Library, send: suspend LibraryApi.(Library) -> LibraryChange): ChangeResult {
        val change = try {
            api.send(current)
        } catch (e: CancellationException) {
            isOutdated = true
            throw e
        } catch (e: GatewayException) {
            val status = e.status
            // Only a client error means that nothing changed. A 2xx status comes here when the body isn't readable.
            val isUnknown = status == null || status !in 400..499
            // The store checks a change against its library first. So a conflict comes from another device.
            if (isUnknown || status == 404 || status == 409) {
                isOutdated = true
                reload()
            }
            return if (isUnknown) ChangeResult.Unknown(e.message) else ChangeResult.Rejected(e.error?.code, e.message)
        }
        when (val result = current.with(change)) {
            is ApplyResult.Applied -> saved = result.library
            ApplyResult.ReloadNeeded -> {
                isOutdated = true
                reload()
            }
        }
        return ChangeResult.Saved(change)
    }

    /**
     * Returns the error message, or `null` after a successful load. The caller publishes the library, because
     * a change publishes it together with the end of its preview.
     */
    private suspend fun reload(): String? {
        mutableState.value = state.value.copy(loading = Loading.Running)
        try {
            saved = api.getLibrary()
            isOutdated = false
            mutableState.value = state.value.copy(loading = Loading.Done)
            return null
        } catch (e: GatewayException) {
            mutableState.value = state.value.copy(loading = Loading.Failed(e.message))
            return e.message
        } catch (e: CancellationException) {
            mutableState.value = state.value.copy(loading = Loading.NotStarted)
            throw e
        }
    }

    private fun publish() {
        val library = saved?.let { pending.fold(it) { library, change -> change.preview(library) } }
        mutableState.value = state.value.copy(library = library)
    }
}
