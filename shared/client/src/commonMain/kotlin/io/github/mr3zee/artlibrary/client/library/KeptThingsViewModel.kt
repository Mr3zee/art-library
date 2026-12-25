package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.canPass
import io.github.mr3zee.artlibrary.client.toProblem
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** What [KeptThingsViewModel] needs to know about one kind of things. */
enum class KeptKind(
    internal val limit: Int,
    internal val changedCode: ApiErrorCode,
    internal val things: (Library) -> List<KeptThing>,
) {
    /** The labels of removed shelves on the ring. */
    OLD_SHELVES(LibraryLimits.MAX_OLD_SHELVES, ApiErrorCode.OLD_SHELVES_CHANGED, { library ->
        library.oldShelves.map { KeptThing(it.id, it.name, color = null, it.itemIds.size, isSaved = !isUnsaved(it.id)) }
    }),

    /** The cut ribbons of own statuses. */
    CUT_STATUSES(LibraryLimits.MAX_CUT_STATUSES, ApiErrorCode.CUT_STATUSES_CHANGED, { library ->
        library.cutStatuses.map { KeptThing(it.id, it.name, it.color, it.itemIds.size, isSaved = !isUnsaved(it.id)) }
    }),
}

/**
 * The things that the user removed: how they come back with [bringBack], and how they go away for good.
 *
 * To throw a thing away, the user does two steps: [loosen], then [tearOff]. When the things change between the two steps, the first one ends. An
 * unknown result is never sent again.
 */
class KeptThingsViewModel(
    private val store: LibraryStore,
    private val kind: KeptKind,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<KeptThingsState>(KeptThingsState(), dispatcher) {
    private var account: String? = null
    private var tears = 0

    /** The last thing that didn't come back, and its place. */
    private var lastReturn: Pair<String, Int?>? = null

    override fun onFirstSubscribe() {
        scope.launch { store.state.collect { show() } }
    }

    /**
     * Brings a thing back with its books: a shelf, or a status.
     *
     * @param index the position of a shelf in the bookcase, or `null` for its old place. A status always goes to its old place.
     */
    fun bringBack(id: String, index: Int? = null) {
        bringBack(id, index, isRetry = false)
    }

    private fun bringBack(id: String, index: Int?, isRetry: Boolean) {
        if (!isReady(id)) return
        lastReturn = id to index
        mutableState.value = state.value.copy(looseId = null, notice = null)
        val isShelf = kind == KeptKind.OLD_SHELVES
        send(
            isRetry = isRetry,
            preview = { if (isShelf) it.withRestoredShelf(id, index) else it },
            isDone = { library -> if (isShelf) library.shelves.any { it.id == id } else library.customStatuses.any { it.id == id } },
        ) { known ->
            if (isShelf) restoreShelf(id, index, known) else restoreCustomStatus(id, known)
        }
    }

    /** The first step. The room shows what will be lost, until the second step or [fasten]. */
    fun loosen(id: String) {
        if (isReady(id)) mutableState.value = state.value.copy(looseId = id, notice = null)
    }

    /** The thing stays. After the second step, it is too late. */
    fun fasten() {
        mutableState.value = state.value.copy(looseId = null)
    }

    /** The second step. Without the first step for exactly this thing, it does nothing. */
    fun tearOff(id: String) {
        if (state.value.looseId != id || !isReady(id)) return
        mutableState.value = state.value.copy(looseId = null, tearingId = id, notice = null)
        send(preview = { it }, isDone = { library -> kind.things(library).none { it.id == id } }) { known ->
            if (kind == KeptKind.OLD_SHELVES) deleteOldShelf(id, known) else deleteCutStatus(id, known)
        }
    }

    /** Brings the thing of [KeptNotice.NotSaved] back. The two steps of [tearOff] never run again by one call. */
    fun tryAgain() {
        val (id, index) = lastReturn ?: return
        if ((state.value.notice as? KeptNotice.NotSaved)?.canTryAgain != true) return
        dismissNotice()
        bringBack(id, index, isRetry = true)
    }

    fun dismissNotice() {
        mutableState.value = state.value.copy(notice = null)
    }

    /** Only one thing goes away at a time, and a thing without its ID can't do anything yet. */
    private fun isReady(id: String): Boolean = state.value.tearingId == null && state.value.things.any { it.id == id && it.isSaved }

    /** @param isRetry the server can have saved the first try, so a rejected call can also mean that the thing is there */
    private fun send(
        isRetry: Boolean = false,
        preview: (Library) -> Library,
        isDone: (Library) -> Boolean,
        call: suspend LibraryApi.(known: List<String>) -> LibraryChange,
    ) {
        val account = store.state.value.library?.accountId
        val tearingId = state.value.tearingId
        scope.launch {
            val result = store.change(preview) { library -> call(kind.things(library).map { it.id }) }
            val stored = store.state.value
            // The session of the user ended.
            if (stored.library == null || stored.library.accountId != account) return@launch
            val isSaved = result is ChangeResult.Saved || (isRetry || result is ChangeResult.Unknown) && stored.current?.let(isDone) == true
            val shown = state.value.copy(notice = if (isSaved) state.value.notice else result.toNotice(isReturn = tearingId == null))
            mutableState.value = when {
                tearingId == null -> shown
                isSaved -> shown.copy(tearingId = null, lastTorn = TornThing(tearingId, ++tears))
                else -> shown.copy(tearingId = null)
            }
            show()
        }
    }

    private fun ChangeResult.toNotice(isReturn: Boolean): KeptNotice? = when ((this as? ChangeResult.Rejected)?.code) {
        kind.changedCode -> KeptNotice.ChangedElsewhere
        ApiErrorCode.CUSTOM_STATUS_LIMIT -> KeptNotice.NoSpaceForReturn
        else -> toProblem()?.let { KeptNotice.NotSaved(it, canTryAgain = isReturn && it.canPass) }
    }

    /** The library changed. While the server deletes a thing, the state keeps it, so the room can tear it after the answer. */
    private fun show() {
        val library = store.state.value.library
        if (library == null || account != null && library.accountId != account) {
            // The next reader must not see the things of the last one.
            mutableState.value = KeptThingsState()
        }
        account = library?.accountId
        if (library == null || state.value.tearingId != null) return
        val things = kind.things(library)
        val state = state.value
        val isLooseGone = state.looseId != null && things.none { it.id == state.looseId }
        mutableState.value = state.copy(
            things = things,
            isFull = things.size >= kind.limit,
            looseId = state.looseId.takeUnless { isLooseGone },
            notice = if (isLooseGone) KeptNotice.ChangedElsewhere else state.notice,
        )
    }
}
