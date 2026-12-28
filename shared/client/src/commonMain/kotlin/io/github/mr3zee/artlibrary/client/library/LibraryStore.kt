package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.library.ApplyResult
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.with
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.toLoadFailure
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * @property library the last library from the server with the changes that aren't saved yet, or `null`
 * before the first load
 * @property lastPlaced the last book that the user put on a shelf or on the cart, or `null`
 * @property growing the place that gets more books while the room of a friend loads. Always `null` for the own library.
 * @property hasCart false: a friend doesn't show the wishlist
 * @property number is different for each [library] of one store. View models that show the same number show the same library.
 */
data class StoredLibrary(
    val library: Library? = null,
    val loading: Loading = Loading.NotStarted,
    val lastPlaced: PlacedItem? = null,
    val growing: ItemPlace? = null,
    val hasCart: Boolean = true,
    val number: Int = 0,
) {
    /** The library when it is up to date, or `null` after a failure and before the first load. */
    internal val current: Library? get() = library?.takeIf { loading == Loading.Done }
}

/**
 * The books that a room shows: the own library, or the one of a friend. It has no action, so a view model that gets only a [RoomSource]
 * can't change anything.
 */
interface RoomSource {
    val state: StateFlow<StoredLibrary>
}

enum class WingAccess {
    OPEN,

    /** The wing had no library until now, so an answer from before is an error. */
    OPENED_NOW,

    /** The reader doesn't have this wing. The store then stays empty, and this isn't a failure. */
    CLOSED,
}

/** @property number is different for each time */
data class PlacedItem(val itemId: String, val number: Int)

sealed interface Loading {
    data object NotStarted : Loading
    data object Running : Loading
    data object Done : Loading

    /** The library in the store can be out of date. The next change loads it again first. */
    data class Failed(val message: Message) : Loading
}

sealed interface ChangeResult {
    /** The server saved the change, and the store has it. */
    data class Saved(val change: LibraryChange) : ChangeResult

    /** The server or the store rejected the change, and nothing changed. */
    data class Rejected(val code: ApiErrorCode?, val message: Message) : ChangeResult

    /** The server can have saved the change. The store loaded the library again, or it tried to. */
    data object Unknown : ChangeResult
}

/**
 * One wing of the library, which all view models of one client share. Each wing has its own store, because the server gives each one its own revision,
 * tag, and changes: a change of one wing must not wait for another one. It follows the rules of [LibraryApi]: it sends the
 * changes one at a time, and it loads the library again after a gap in the revisions and after an unknown
 * result.
 *
 * All code runs on the main thread, as in a view model.
 *
 * @param access tells if the reader has this wing. Its [GatewayException] is a failure of the load.
 * @param isExpected the reader almost certainly has this wing, so the load doesn't wait for [access]. For a wing that the reader doesn't have,
 *   the server answers 404, and a browser writes an error into its console.
 */
class LibraryStore(
    private val api: LibraryApi,
    private val isExpected: () -> Boolean = { false },
    private val access: suspend () -> WingAccess = { WingAccess.OPEN },
) : RoomSource {
    private class Pending(val preview: (Library) -> Library)

    private val mutableState = MutableStateFlow(StoredLibrary())
    override val state: StateFlow<StoredLibrary> = mutableState.asStateFlow()

    private val turn = Mutex()
    private val pending = mutableListOf<Pending>()

    /** Increases when the session ends. An answer for an older session must not reach the next account. */
    private var session = 0
    private var saved: Library? = null
        set(value) {
            // Without its tag, the next load is complete. With the old tag, a server that lost a change could answer that this library is
            // the current one.
            if (value != field) tag = null
            field = value
        }

    /** The tag of exactly [saved], or `null` after a change of it. */
    private var tag: String? = null
    private var isOutdated = true
    private var placedNumber = 0

    /** A view model asked for this library, so the next account needs it too. */
    internal var isUsed = false
        private set

    /** Loads the library, unless the store has the current one. */
    suspend fun load() {
        isUsed = true
        turn.withLock {
            if (isOutdated) reload()
            publish()
        }
    }

    /** Loads the library again to get the changes from other devices. */
    suspend fun refresh() {
        isUsed = true
        turn.withLock {
            isOutdated = true
            reload()
            publish()
        }
    }

    /**
     * Gets the changes from other devices while the room is open. The user didn't ask for it, so the state doesn't show the load. After
     * a failure, the library stays, and the next change loads it again first.
     */
    internal suspend fun catchUp() {
        turn.withLock {
            val loading = state.value.loading
            if (loading != Loading.Done && loading !is Loading.Failed) return
            val session = session
            try {
                if (!fetch()) return
            } catch (_: GatewayException) {
                if (session == this.session) isOutdated = true
                return
            }
            mutableState.value = state.value.copy(loading = Loading.Done)
            publish()
        }
    }

    /**
     * Shows the result of [preview] at once and sends the change after all changes before it. When the
     * change fails, the preview disappears. When the change has its turn, it also ends without its caller, for example
     * when a view model closes.
     *
     * @param preview must accept a library without the changed objects, because another device can delete them
     * @param send gets the library without the previews of later changes
     */
    suspend fun change(
        preview: (Library) -> Library,
        send: suspend LibraryApi.(Library) -> LibraryChange,
    ): ChangeResult {
        val entry = Pending(preview)
        val session = session
        pending += entry
        publish()
        try {
            return turn.withLock {
                withContext(NonCancellable) {
                    sendInTurn(session, send)
                }
            }
        } finally {
            pending -= entry
            publish()
        }
    }

    /** Tells the room where the user put a book. */
    internal fun markPlaced(itemId: String): PlacedItem =
        PlacedItem(itemId, ++placedNumber).also { mutableState.value = state.value.copy(lastPlaced = it) }

    /** The catalog has new data for some editions, for example a cover. The other editions are ignored. */
    internal suspend fun replaceEditions(editions: List<BookEdition>) {
        if (editions.isEmpty()) return
        val session = session
        val byId = editions.associateBy { it.id }
        turn.withLock {
            if (session != this.session) return
            saved = saved?.let { library -> library.copy(editions = library.editions.map { byId[it.id] ?: it }) }
            publish()
        }
    }

    /** The user corrected a record by hand. The other rooms don't have it. */
    internal suspend fun replaceRecord(record: MediaRecord) {
        val session = session
        turn.withLock {
            if (session != this.session) return
            saved = saved?.let { library -> library.copy(records = library.records.map { if (it.id == record.id) record else it }) }
            publish()
        }
    }

    /** Waits for the changes that are on their way. */
    internal suspend fun finishChanges() {
        turn.withLock {}
    }

    /** Forgets the library when the session ends. The changes that aren't sent yet are lost. */
    internal fun clear() {
        session++
        saved = null
        isOutdated = true
        pending.clear()
        mutableState.value = StoredLibrary(number = state.value.number + 1)
    }

    private suspend fun sendInTurn(
        session: Int,
        send: suspend LibraryApi.(Library) -> LibraryChange,
    ): ChangeResult {
        if (session != this.session) return signedOut()
        if (isOutdated) reload()?.let { return ChangeResult.Rejected(code = null, it) }
        val current = saved
        return if (session != this.session || current == null) signedOut() else sendNext(current, send)
    }

    private fun signedOut() = ChangeResult.Rejected(ApiErrorCode.UNAUTHENTICATED, ClientMessages.problemSignedOut())

    private suspend fun sendNext(current: Library, send: suspend LibraryApi.(Library) -> LibraryChange): ChangeResult {
        val session = session
        val change = try {
            api.send(current)
        } catch (e: GatewayException) {
            if (!e.isSent) return ChangeResult.Rejected(code = null, e.refusal)
            // The store checks a change against its library first. So a conflict comes from another device.
            if (e.isResultUnknown || e.status == 404 || e.status == 409) {
                isOutdated = true
                reload()
            }
            return if (e.isResultUnknown) ChangeResult.Unknown else ChangeResult.Rejected(e.error?.code, e.refusal)
        }
        if (session != this.session) return ChangeResult.Saved(change)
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
     * Returns the reason of the failure, or `null` after a successful load. The caller publishes the library, because
     * a change publishes it together with the end of its preview.
     */
    private suspend fun reload(): Message? {
        val session = session
        mutableState.value = state.value.copy(loading = Loading.Running)
        try {
            if (!fetch()) {
                // Without this wing, there is nothing to wait for.
                if (session == this.session) mutableState.value = state.value.copy(loading = Loading.NotStarted)
                return ClientMessages.problemSignedOut()
            }
            mutableState.value = state.value.copy(loading = Loading.Done)
            return null
        } catch (e: GatewayException) {
            val failure = e.toLoadFailure()
            if (session == this.session) mutableState.value = state.value.copy(loading = Loading.Failed(failure))
            return failure
        } catch (e: CancellationException) {
            if (session == this.session) mutableState.value = state.value.copy(loading = Loading.NotStarted)
            throw e
        }
    }

    /**
     * Makes [saved] the current library of the server. Returns false without a change when the session ended during the load, or when the reader
     * doesn't have this wing.
     */
    private suspend fun fetch(): Boolean {
        val session = session
        val (access, early) = coroutineScope {
            val early = if (isExpected()) async(start = CoroutineStart.UNDISPATCHED) { runCatching { api.loadLibrary(tag) } } else null
            val access = access()
            if (access != WingAccess.OPEN) early?.cancel()
            access to early
        }
        if (session != this.session || access == WingAccess.CLOSED) return false
        val loaded = if (access == WingAccess.OPEN && early != null) early.await().getOrThrow() else api.loadLibrary(tag)
        if (session != this.session) return false
        if (loaded != null) {
            saved = loaded.library
            tag = loaded.tag
        }
        isOutdated = false
        return true
    }

    private fun publish() {
        val library = saved?.let { pending.fold(it) { library, change -> change.preview(library) } }
        val old = state.value
        if (library != old.library) mutableState.value = old.copy(library = library, number = old.number + 1)
    }
}
