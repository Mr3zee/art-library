package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.client.Attempt
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.canPass
import io.github.mr3zee.artlibrary.client.toMessage
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.validateShelfName
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch

/**
 * @property labels in the order of the bookcase
 * @property draft the label that the user types on, or `null`
 * @property problem the reason why the last action failed, until the next action
 * @property canTryAgain [ShelvesViewModel.tryAgain] can do the failed action again
 */
data class ShelvesState(
    val labels: List<ShelfLabel> = emptyList(),
    val draft: LabelDraft? = null,
    val problem: Problem? = null,
    val canTryAgain: Boolean = false,
)

/**
 * @property needsTarget the shelf has books, so a removal needs another shelf for them
 * @property needsRingSpace the shelf has books, and the ring has no space for its label. The user must throw an old label away first.
 * @property keepReason the reason why the user can't remove the shelf, or `null`
 */
data class ShelfLabel(
    val shelfId: String,
    val name: String,
    val bookCount: Int,
    val needsTarget: Boolean,
    val needsRingSpace: Boolean,
    val keepReason: Message?,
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
    val problem: Message? = null,
    val isSaving: Boolean = false,
)

/**
 * The brass labels of the bookcase: the names, the order, and the number of the shelves. The label that the user types on
 * and the work that saves it are in [Drafts], so they don't depend on this view model.
 */
class ShelvesViewModel(
    private val store: LibraryStore,
    private val drafts: Drafts,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<ShelvesState>(ShelvesState(), dispatcher) {
    private val own = drafts.ofRoom(store)

    override fun onFirstSubscribe() {
        scope.launch { store.state.collect { show() } }
        scope.launch { drafts.changes.collect { show() } }
    }

    /** Computes the state from the library and the drafts. Without a library, the draft stays for the next sign-in. */
    private fun show(problem: Problem? = own.shelvesProblem) {
        own.shelvesProblem = problem
        store.state.value.current?.let(::settle)
        val library = library()
        // Another device can remove the shelf while the user types.
        val shelfId = own.label?.shelfId
        if (library != null && shelfId != null && library.indexOfShelf(shelfId) < 0) {
            own.label = null
            own.shelvesProblem = Problem(ProblemKind.NOT_FOUND, ClientMessages.problemChangedElsewhere())
        }
        mutableState.value = ShelvesState(
            labels = library?.shelves.orEmpty().map { shelf ->
                ShelfLabel(
                    shelfId = shelf.id,
                    name = shelf.name,
                    bookCount = shelf.itemIds.size,
                    needsTarget = shelf.itemIds.isNotEmpty(),
                    needsRingSpace = library?.needsRingSpace(shelf) == true,
                    keepReason = if (library?.shelves?.size == 1) ClientMessages.shelfLast() else null,
                )
            },
            draft = own.label,
            problem = own.shelvesProblem,
            canTryAgain = own.shelvesRetry != null,
        )
    }

    /** Ends a new label with an unknown result when the loaded library has its shelf. */
    private fun settle(library: Library) {
        val draft = own.label?.takeIf { !it.isSaving } ?: return
        val attempt = own.labelAttempt ?: return
        val shelfId = library.findShelf(attempt) ?: return
        own.labelAttempt = null
        own.label = if (draft.text.trim() == attempt.request) null
        // The user changed the text after the first try, so it is a new name for this shelf.
        else draft.copy(shelfId = shelfId, index = library.indexOfShelf(shelfId), problem = null)
        if (own.shelvesProblem?.kind == ProblemKind.UNCONFIRMED) own.shelvesProblem = null
    }

    /** Starts to type on the label of a shelf. */
    fun editLabel(shelfId: String) {
        val library = library() ?: return refuse(ClientMessages.problemSignedOut())
        val index = library.indexOfShelf(shelfId)
        if (index < 0) return refuse(ClientMessages.problemChangedElsewhere())
        startLabel(LabelDraft(shelfId, index, library.shelves[index].name))
    }

    /**
     * Starts a new shelf with an empty label. The shelf exists after [commitLabel].
     *
     * @param index the position in the bookcase, from 0. A position after the end means the end.
     */
    fun addShelf(index: Int = Int.MAX_VALUE) {
        val library = library() ?: return refuse(ClientMessages.problemSignedOut())
        startLabel(LabelDraft(shelfId = null, index.coerceIn(0, library.shelves.size), text = ""))
    }

    private fun startLabel(draft: LabelDraft) {
        if (own.label?.isSaving == true) return refuse(ClientMessages.itemStillSaving())
        own.label = draft
        own.labelAttempt = null
        show(problem = null)
    }

    fun typeLabel(text: String) {
        val draft = own.label ?: return refuse(ClientMessages.shelfNoLabel())
        if (draft.isSaving) return refuse(ClientMessages.itemStillSaving())
        val isTooLong = text.trim().length > LibraryLimits.SHELF_NAME_MAX_LENGTH
        val problem = if (isTooLong) (validateShelfName(text) as? Validation.Invalid)?.toMessage() else null
        own.label = draft.copy(text = text, problem = problem)
        show()
    }

    /**
     * Saves the label, for example on Enter or when the label loses the focus. An invalid name stays in the draft with a
     * problem. Without a draft and while the label is saved, there is nothing to do, so the UI can call it two times.
     */
    fun commitLabel() {
        val draft = own.label?.takeIf { !it.isSaving } ?: return
        val name = when (val result = validateShelfName(draft.text)) {
            is Validation.Valid -> result.value
            is Validation.Invalid -> {
                own.label = draft.copy(problem = result.toMessage())
                show()
                return
            }
        }
        val library = library() ?: return refuse(ClientMessages.problemSignedOut())
        if (draft.shelfId != null && library.shelves.any { it.id == draft.shelfId && it.name == name }) {
            cancelLabel()
            return
        }
        own.label = draft.copy(problem = null, isSaving = true)
        show(problem = null)
        drafts.scope.launch {
            val problem = saveLabel(draft, name)
            if (problem == null) {
                own.label = null
                own.labelAttempt = null
            } else own.label = own.label?.copy(problem = problem.message, isSaving = false)
            show(problem)
            drafts.touch()
        }
    }

    private suspend fun saveLabel(draft: LabelDraft, name: String): Problem? {
        val oldAttempt = own.labelAttempt
        if (oldAttempt != null) {
            store.load()
            // Another reader can have signed in, and this work belongs to the last one.
            currentCoroutineContext().ensureActive()
            val library = store.state.value.current ?: return Problem(ProblemKind.UNCONFIRMED, ClientMessages.problemUnconfirmed())
            val savedId = library.findShelf(oldAttempt)
            own.labelAttempt = null
            if (savedId != null) return if (oldAttempt.request == name) null else rename(savedId, name)
        }
        if (draft.shelfId != null) return rename(draft.shelfId, name)

        var attempt = Attempt(name, oldIds = emptySet())
        val problem = store.save(
            // The shelf has no ID until the server answers, so no book can land on it before.
            preview = { it },
            send = { current ->
                attempt = Attempt(name, current.shelves.map { it.id }.toSet())
                createShelf(name, draft.index).change
            },
            isSaved = { it.findShelf(attempt) != null },
        )
        if (problem?.kind == ProblemKind.UNCONFIRMED) own.labelAttempt = attempt
        return problem
    }

    private suspend fun rename(shelfId: String, name: String): Problem? {
        own.label = own.label?.copy(shelfId = shelfId)
        return store.save(
            preview = { it.withShelfName(shelfId, name) },
            send = { renameShelf(shelfId, name) },
            isSaved = { current -> current.shelves.any { it.id == shelfId && it.name == name } },
        )
    }

    /** Forgets the text that the user typed, for example on Escape. */
    fun cancelLabel() {
        val draft = own.label ?: return
        if (draft.isSaving) return refuse(ClientMessages.itemStillSaving())
        own.label = null
        own.labelAttempt = null
        show()
    }

    /** @param index the position in the bookcase without the moved shelf, from 0. A position after the end means the end. */
    fun moveShelf(shelfId: String, index: Int) {
        val library = library() ?: return refuse(ClientMessages.problemSignedOut())
        val from = library.indexOfShelf(shelfId)
        if (from < 0) return refuse(ClientMessages.problemChangedElsewhere())
        val target = index.coerceIn(0, library.shelves.size - 1)
        if (from == target) return
        show(problem = null)
        change(
            preview = { it.withMovedShelf(shelfId, target) },
            send = { moveShelf(shelfId, target) },
            isSaved = { it.indexOfShelf(shelfId) == target.coerceAtMost(it.shelves.size - 1) },
        )
    }

    /**
     * Removes a shelf. The label of a shelf with books goes to the ring, see [KeptThingsViewModel]. Without space on the ring, it does nothing.
     *
     * @param moveBooksTo the shelf that gets the books, required when [ShelfLabel.needsTarget] is true
     */
    fun removeShelf(shelfId: String, moveBooksTo: String? = null) {
        val library = library() ?: return refuse(ClientMessages.problemSignedOut())
        val shelf = library.shelves.find { it.id == shelfId } ?: return refuse(ClientMessages.problemChangedElsewhere())
        val target = library.shelves.find { it.id == moveBooksTo && it.id != shelfId }?.id
        if (library.shelves.size == 1) return refuse(ClientMessages.shelfLast())
        if (shelf.itemIds.isNotEmpty() && target == null) return refuse(ClientMessages.shelfChooseOther())
        if (library.needsRingSpace(shelf)) return
        val draft = own.label
        if (draft?.shelfId == shelfId) {
            if (draft.isSaving) return refuse(ClientMessages.itemStillSaving())
            own.label = null
        }
        show(problem = null)
        change(
            preview = { it.withoutShelf(shelfId, target) },
            send = { current -> deleteShelf(shelfId, target, current.oldShelves.map { it.id }) },
            isSaved = { it.indexOfShelf(shelfId) < 0 },
        )
    }

    private fun change(
        preview: (Library) -> Library,
        send: suspend LibraryApi.(Library) -> LibraryChange,
        isSaved: (Library) -> Boolean,
        isRetry: Boolean = false,
    ) {
        drafts.scope.launch {
            val problem = if (isRetry) store.saveAgain(preview, send, isSaved) else store.save(preview, send, isSaved)
            if (problem == null) return@launch
            own.shelvesProblem = problem
            if (problem.canPass) own.shelvesRetry = { change(preview, send, isSaved, isRetry = true) }
            show()
            drafts.touch()
        }
    }

    /** Does the failed action again. Without [ShelvesState.canTryAgain], it does nothing. */
    fun tryAgain() {
        val retry = own.shelvesRetry ?: return
        show(problem = null)
        retry()
    }

    fun dismissProblem() {
        show(problem = null)
    }

    private fun library(): Library? = store.state.value.library

    /** Shows the reason why an action isn't possible. */
    private fun refuse(reason: Message) {
        val kind = if (reason == ClientMessages.problemChangedElsewhere()) ProblemKind.NOT_FOUND else ProblemKind.REJECTED
        show(Problem(kind, reason))
    }
}

private fun Library.findShelf(attempt: Attempt<String>): String? =
    shelves.find { it.id !in attempt.oldIds && it.name == attempt.request }?.id

private fun Library.needsRingSpace(shelf: Shelf) = shelf.itemIds.isNotEmpty() && oldShelves.size >= LibraryLimits.MAX_OLD_SHELVES

private fun Library.indexOfShelf(shelfId: String): Int = shelves.indexOfFirst { it.id == shelfId }
