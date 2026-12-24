package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Messages
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.toProblem
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.selects.select
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant

/**
 * @property slip the last removal or replacement while the user can undo it, or `null`
 * @property problem the reason why the last removal or the last undo failed. A removed object is back, unless the library didn't load.
 */
data class UndoState(val slip: UndoSlip? = null, val problem: Problem? = null)

/**
 * @property removed what the undo brings back
 * @property number is different for each slip
 * @property startedAt the time of the change
 * @property restedAt the time when the slip came to rest in front of the user, or `null` while it is on its way
 * @property window the time from [restedAt] to the end of the slip
 */
data class UndoSlip(
    val removed: RemovedKind,
    val text: String,
    val startedAt: Instant,
    val window: Duration,
    val number: Int,
    val restedAt: Instant? = null,
)

enum class RemovedKind { READ, OPINION, NOTES, BOOK, SHELF, STATUS }

/**
 * Removes objects of the library in a way that the user can undo.
 *
 * The object disappears at once, but the server gets the removal only at the end of the [window]. The window starts when
 * the slip lies still and the user can press it, see [slipRested]: on a slow computer, its way takes some seconds. A slip
 * that never comes to rest, for example under the note about a problem, has [restLimit] for its way. The server has no call
 * that restores an object: a new item would lose its ID, its date, and the order of its reads. The window also ends when
 * the user removes another object or changes the library, because the positions in a later change don't count the removed
 * object. When the page closes in the window, the object stays in the library.
 *
 * A new text that replaces an older one is different: the server gets it at once, so it isn't lost when the page closes. See [offer].
 *
 * It lives as long as the [LibraryStore], so a removal doesn't depend on the view model that started it.
 */
class UndoStore(
    private val library: LibraryStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val window: Duration = 8.seconds,
    private val clock: Clock = Clock.System,
    private val restLimit: Duration = 20.seconds,
) {
    private val scope = CoroutineScope(SupervisorJob() + dispatcher)
    private val mutableState = MutableStateFlow(UndoState())
    val state: StateFlow<UndoState> = mutableState.asStateFlow()

    /** @property isFinal true: the time to undo is over. False: the user undid the change. */
    private class Undoable(val isFinal: CompletableDeferred<Boolean>, val undo: () -> Unit) {
        /** The slip lies still, see [slipRested]. */
        val isResting = CompletableDeferred<Unit>()
    }

    private var last: Undoable? = null
    private var reader = 0
    private var number = 0

    fun removeBook(itemId: String) {
        if (library.state.value.library?.item(itemId) == null) {
            mutableState.value = state.value.copy(problem = Problem(ProblemKind.NOT_FOUND, Messages.CHANGED_ELSEWHERE))
            return
        }
        remove(RemovedKind.BOOK, Messages.REMOVED_BOOK, { it.withoutItem(itemId) }, { it.item(itemId) == null }) {
            removeItem(itemId)
        }
    }

    /**
     * @param isRemoved looks for the object after a failure. Another device can have removed it.
     * @param onUndo runs after the undo brought the object back
     */
    internal fun remove(
        kind: RemovedKind,
        text: String,
        preview: (Library) -> Library,
        isRemoved: (Library) -> Boolean,
        onUndo: () -> Unit = {},
        send: suspend LibraryApi.(Library) -> LibraryChange,
    ) {
        finish()
        val change = library.hold(preview, send)
        val undoable = Undoable(change.isFinal) { if (library.undo(change)) onUndo() }
        show(undoable, kind, text)
        val reader = reader
        scope.launch {
            if (!isFinal(undoable)) return@launch
            val problem = library.sendHeld(change).toProblem() ?: return@launch
            val current = library.state.value.current
            if (reader != this@UndoStore.reader || current != null && isRemoved(current)) return@launch
            val shown = if (problem.kind == ProblemKind.SIGNED_OUT) Problem(ProblemKind.REJECTED, Messages.REMOVAL_LOST) else problem
            mutableState.value = state.value.copy(problem = shown)
        }
    }

    /**
     * Offers an undo for a change that the server has already. The window also ends with the next change of the library, so an undo never
     * replaces a newer text.
     *
     * @param undo sends the old value, and returns `null` when the library has it. After a failure, the user can try again.
     */
    internal fun offer(kind: RemovedKind, text: String, undo: suspend () -> Problem?) {
        finish()
        val isFinal = library.untilNextChange()
        val undoable = Undoable(isFinal) { isFinal.complete(false) }
        show(undoable, kind, text)
        val reader = reader
        scope.launch {
            if (isFinal(undoable)) return@launch
            val problem = undo() ?: return@launch
            if (reader != this@UndoStore.reader) return@launch
            if (problem.kind != ProblemKind.NOT_FOUND) offer(kind, text, undo)
            mutableState.value = state.value.copy(problem = problem)
        }
    }

    private fun show(undoable: Undoable, kind: RemovedKind, text: String) {
        last = undoable
        mutableState.value = UndoState(UndoSlip(kind, text, clock.now(), window, ++number))
    }

    /** Waits for the end of the window or for the decision of the user, and takes the slip away. */
    private suspend fun isFinal(undoable: Undoable): Boolean {
        withTimeoutOrNull(restLimit) {
            select {
                undoable.isResting.onAwait {}
                undoable.isFinal.onAwait {}
            }
        }
        withTimeoutOrNull(window) { undoable.isFinal.await() }
        // At the end of the window, the user can be faster than this code.
        undoable.isFinal.complete(true)
        val isFinal = undoable.isFinal.await()
        if (last === undoable) {
            last = null
            mutableState.value = state.value.copy(slip = null)
        }
        return isFinal
    }

    /**
     * Takes books back that the user added a moment ago. All of them disappear together, and the server gets their removals
     * at once, one after the other.
     */
    fun takeBack(itemIds: List<String>) {
        if (itemIds.isEmpty()) return
        val reader = reader
        val isGone = { library: Library -> itemIds.none { library.item(it) != null } }
        scope.launch {
            val problem = library.save(
                preview = { itemIds.fold(it, Library::withoutItem) },
                send = { removeAll(itemIds) },
                isSaved = isGone,
            ) ?: return@launch
            // A part of the books can be gone.
            if (itemIds.size > 1) library.refresh()
            if (library.state.value.library?.let(isGone) != true && reader == this@UndoStore.reader) {
                mutableState.value = state.value.copy(problem = problem)
            }
        }
    }

    private suspend fun LibraryApi.removeAll(itemIds: List<String>): LibraryChange {
        var last: LibraryChange? = null
        var missing: GatewayException? = null
        for (itemId in itemIds) {
            try {
                last = removeItem(itemId)
            } catch (e: GatewayException) {
                // Another device removed this book.
                if (e.status != 404) throw e
                missing = e
            }
        }
        return last ?: throw checkNotNull(missing)
    }

    /**
     * The slip lies still, and the user can press it. Its [window] starts now.
     *
     * @param number the number of the slip. A report for an older one does nothing.
     */
    fun slipRested(number: Int) {
        val slip = state.value.slip
        if (slip?.number != number || slip.restedAt != null) return
        mutableState.value = state.value.copy(slip = slip.copy(restedAt = clock.now()))
        last?.isResting?.complete(Unit)
    }

    /** Brings the last removed object or the last replaced text back. */
    fun undo() {
        last?.undo?.invoke()
    }

    /** Ends the time to undo. A removal goes to the server now. */
    fun finish() {
        last?.isFinal?.complete(true)
    }

    /** The next reader must not see the removals of the last one. */
    internal fun forget() {
        reader++
        last = null
        mutableState.value = UndoState()
    }

    fun dismissProblem() {
        mutableState.value = state.value.copy(problem = null)
    }
}
