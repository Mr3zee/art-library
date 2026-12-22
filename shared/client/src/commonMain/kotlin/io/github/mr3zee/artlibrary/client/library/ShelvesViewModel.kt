package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.Messages
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.validateShelfName
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * @property labels in the order of the bookcase
 * @property draft the label that the user types on, or `null`
 */
data class ShelvesState(
    val labels: List<ShelfLabel> = emptyList(),
    val draft: LabelDraft? = null,
    val problem: Problem? = null,
)

/**
 * @property needsTarget the shelf has books, so a removal needs another shelf for them
 * @property keepReason the reason why the user can't remove the shelf, or `null`
 */
data class ShelfLabel(
    val shelfId: String,
    val name: String,
    val bookCount: Int,
    val needsTarget: Boolean,
    val keepReason: String?,
)

/**
 * @property shelfId `null` for a new shelf
 * @property index the position of a new shelf, or the current position of an old one
 * @property problem a name that is too long, or the reason why the name wasn't saved
 */
data class LabelDraft(
    val shelfId: String?,
    val index: Int,
    val text: String,
    val problem: String? = null,
    val isSaving: Boolean = false,
)

/** The brass labels of the bookcase: the names, the order, and the number of the shelves. */
class ShelvesViewModel(
    private val store: LibraryStore,
    private val undo: UndoStore,
    private val drafts: Drafts = Drafts(),
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<ShelvesState>(ShelvesState(), dispatcher) {
    private var draftOwner = drafts.owner

    override fun onFirstSubscribe() {
        scope.launch {
            store.state.collect { stored ->
                if (draftOwner != drafts.owner) {
                    draftOwner = drafts.owner
                    update { ShelvesState(it.labels) }
                }
                stored.library?.let(::follow) ?: showNothing()
            }
        }
    }

    private fun follow(library: Library) {
        update { state ->
            state.copy(
                labels = library.shelves.map { shelf ->
                    ShelfLabel(
                        shelfId = shelf.id,
                        name = shelf.name,
                        bookCount = shelf.itemIds.size,
                        needsTarget = shelf.itemIds.isNotEmpty(),
                        keepReason = if (library.shelves.size == 1) Messages.LAST_SHELF else null,
                    )
                },
                // Another device can remove the shelf while the user types.
                draft = state.draft?.takeIf { it.shelfId == null || library.indexOfShelf(it.shelfId) >= 0 },
            )
        }
    }

    /** Keeps the draft, because the session can end while the user types. */
    private fun showNothing() {
        update { it.copy(labels = emptyList()) }
    }

    /** Starts to type on the label of a shelf. */
    fun editLabel(shelfId: String) {
        val library = library() ?: return
        val index = library.indexOfShelf(shelfId)
        if (index < 0 || state.value.draft?.isSaving == true) return
        update { ShelvesState(it.labels, LabelDraft(shelfId, index, library.shelves[index].name)) }
    }

    /**
     * Starts a new shelf with an empty label. The shelf exists after [commitLabel].
     *
     * @param index the position in the bookcase, from 0. A position after the end means the end.
     */
    fun addShelf(index: Int = Int.MAX_VALUE) {
        val library = library() ?: return
        if (index < 0 || state.value.draft?.isSaving == true) return
        update { ShelvesState(it.labels, LabelDraft(shelfId = null, index.coerceAtMost(library.shelves.size), text = "")) }
    }

    fun typeLabel(text: String) {
        val draft = editableDraft() ?: return
        val isTooLong = text.trim().length > LibraryLimits.SHELF_NAME_MAX_LENGTH
        val problem = if (isTooLong) (validateShelfName(text) as? Validation.Invalid)?.message else null
        update { it.copy(draft = draft.copy(text = text, problem = problem)) }
    }

    /**
     * Saves the label, for example on Enter or when the label loses the focus. An invalid name stays in the draft with a
     * problem. Without a draft, the function does nothing, so the UI can call it two times.
     */
    fun commitLabel() {
        val draft = editableDraft() ?: return
        val name = when (val result = validateShelfName(draft.text)) {
            is Validation.Valid -> result.value
            is Validation.Invalid -> {
                update { it.copy(draft = draft.copy(problem = result.message)) }
                return
            }
        }
        val library = library() ?: return
        val shelfId = draft.shelfId
        if (shelfId != null && library.shelves.any { it.id == shelfId && it.name == name }) {
            cancelLabel()
            return
        }
        update { it.copy(draft = draft.copy(problem = null, isSaving = true), problem = null) }
        scope.launch {
            var oldIds = emptySet<String>()
            val problem = if (shelfId == null) store.save(
                // The shelf has no ID until the server answers, so no book can land on it before.
                preview = { it },
                send = { current ->
                    oldIds = current.shelves.map { it.id }.toSet()
                    createShelf(name, draft.index).change
                },
                isSaved = { current -> current.shelves.any { it.id !in oldIds && it.name == name } },
            ) else store.save(
                preview = { it.withShelfName(shelfId, name) },
                send = { renameShelf(shelfId, name) },
                isSaved = { current -> current.shelves.any { it.id == shelfId && it.name == name } },
            )
            update { state ->
                when {
                    problem == null -> state.copy(draft = null)
                    // The shelf doesn't exist any more, so there is no label for the text.
                    state.draft == null -> state.copy(problem = problem)
                    else -> state.copy(draft = draft.copy(problem = problem.text), problem = problem)
                }
            }
        }
    }

    /** Forgets the text that the user typed, for example on Escape. */
    fun cancelLabel() {
        if (editableDraft() != null) update { it.copy(draft = null) }
    }

    /** @param index the position in the bookcase without the moved shelf, from 0 */
    fun moveShelf(shelfId: String, index: Int) {
        val library = library() ?: return
        val from = library.indexOfShelf(shelfId)
        if (from < 0 || index < 0 || from == index.coerceAtMost(library.shelves.size - 1)) return
        change({ it.withMovedShelf(shelfId, index) }) { moveShelf(shelfId, index) }
    }

    /**
     * Removes a shelf. The user can undo it with [UndoStore].
     *
     * @param moveBooksTo the shelf that gets the books, required when [ShelfLabel.needsTarget] is true
     */
    fun removeShelf(shelfId: String, moveBooksTo: String? = null) {
        val library = library() ?: return
        val shelf = library.shelves.find { it.id == shelfId } ?: return
        val target = library.shelves.find { it.id == moveBooksTo && it.id != shelfId }?.id
        val refusal = when {
            library.shelves.size == 1 -> Messages.LAST_SHELF
            shelf.itemIds.isNotEmpty() && target == null -> Messages.CHOOSE_SHELF_FOR_BOOKS
            else -> null
        }
        if (refusal != null) {
            update { it.copy(problem = Problem(ProblemKind.REJECTED, refusal)) }
            return
        }
        update { it.copy(problem = null) }
        undo.remove(
            RemovedKind.SHELF, Messages.REMOVED_SHELF, { it.withoutShelf(shelfId, target) }, { it.indexOfShelf(shelfId) < 0 },
        ) { deleteShelf(shelfId, target) }
    }

    fun dismissProblem() {
        update { it.copy(problem = null) }
    }

    private fun change(preview: (Library) -> Library, send: suspend LibraryApi.(Library) -> LibraryChange) {
        update { it.copy(problem = null) }
        scope.launch { store.save(preview, send)?.let { problem -> update { it.copy(problem = problem) } } }
    }

    private fun library(): Library? = store.state.value.library

    private fun editableDraft(): LabelDraft? = state.value.draft?.takeIf { !it.isSaving }

    private fun update(change: (ShelvesState) -> ShelvesState) {
        mutableState.value = change(state.value)
    }
}

private fun Library.indexOfShelf(shelfId: String): Int = shelves.indexOfFirst { it.id == shelfId }
