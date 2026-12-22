package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.client.Messages
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.toProblem
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

/**
 * @property slip the last removal while the user can undo it, or `null`
 * @property problem the reason why the last removal failed. The removed object is back, unless the library didn't load.
 */
data class UndoState(val slip: UndoSlip? = null, val problem: Problem? = null)

/**
 * @property number is different for each removal
 * @property window the time from the removal to the end of the slip
 */
data class UndoSlip(val removed: RemovedKind, val text: String, val window: Duration, val number: Int)

enum class RemovedKind { READ, BOOK, SHELF, STATUS }

/**
 * Removes objects of the library in a way that the user can undo.
 *
 * The object disappears at once, but the server gets the removal only at the end of the [window]. The server has no call
 * that restores an object: a new item would lose its ID, its date, and the order of its reads. The window also ends when
 * the user removes another object or changes the library, because the positions in a later change don't count the removed
 * object. When the page closes in the window, the object stays in the library.
 *
 * It lives as long as the [LibraryStore], so a removal doesn't depend on the view model that started it.
 */
class UndoStore(
    private val library: LibraryStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val window: Duration = 8.seconds,
) {
    private val scope = CoroutineScope(SupervisorJob() + dispatcher)
    private val mutableState = MutableStateFlow(UndoState())
    val state: StateFlow<UndoState> = mutableState.asStateFlow()

    private var last: LibraryStore.HeldChange? = null
    private var number = 0

    fun removeBook(itemId: String) {
        if (library.state.value.library?.item(itemId) == null) return
        remove(RemovedKind.BOOK, Messages.REMOVED_BOOK, { it.withoutItem(itemId) }, { it.item(itemId) == null }) {
            removeItem(itemId)
        }
    }

    /** @param isRemoved looks for the object after a failure. Another device can have removed it. */
    internal fun remove(
        kind: RemovedKind,
        text: String,
        preview: (Library) -> Library,
        isRemoved: (Library) -> Boolean,
        send: suspend LibraryApi.(Library) -> LibraryChange,
    ) {
        finish()
        val change = library.hold(preview, send)
        last = change
        mutableState.value = UndoState(UndoSlip(kind, text, window, ++number))
        scope.launch {
            val isFinal = withTimeoutOrNull(window) { change.isFinal.await() } ?: true
            if (last === change) {
                last = null
                mutableState.value = state.value.copy(slip = null)
            }
            if (!isFinal) return@launch
            val problem = library.sendHeld(change).toProblem() ?: return@launch
            val current = library.state.value.takeIf { it.loading == Loading.Done }?.library
            if (current != null && isRemoved(current)) return@launch
            // The reader card shows the end of the session.
            if (problem.kind != ProblemKind.SIGNED_OUT) mutableState.value = state.value.copy(problem = problem)
        }
    }

    /** Brings the last removed object back. */
    fun undo() {
        last?.let(library::undo)
    }

    /** Ends the time to undo and sends the removal now. */
    fun finish() {
        last?.isFinal?.complete(true)
    }

    fun dismissProblem() {
        mutableState.value = state.value.copy(problem = null)
    }
}
