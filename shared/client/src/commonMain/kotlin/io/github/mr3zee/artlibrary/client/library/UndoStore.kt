package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Problem
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/** @property problem the reason why the last try to take books back failed. The books are there again, unless the library didn't load. */
data class UndoState(val problem: Problem? = null)

/**
 * Takes new books back that the user added a moment ago. All other changes have their own way back in the library: the crate ([CrateViewModel]),
 * the crossed-out lines ([OpenBookViewModel]), and the old labels and cut ribbons (`KeptThingsViewModel`).
 *
 * It lives as long as the [LibraryStore], so a try to take books back doesn't depend on the view model that started it.
 */
class UndoStore(
    private val library: LibraryStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) {
    private val scope = CoroutineScope(SupervisorJob() + dispatcher)
    private val mutableState = MutableStateFlow(UndoState())
    val state: StateFlow<UndoState> = mutableState.asStateFlow()

    private var reader = 0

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

    /** The next reader must not see the problem of the last one. */
    internal fun forget() {
        reader++
        mutableState.value = UndoState()
    }

    fun dismissProblem() {
        mutableState.value = state.value.copy(problem = null)
    }
}
