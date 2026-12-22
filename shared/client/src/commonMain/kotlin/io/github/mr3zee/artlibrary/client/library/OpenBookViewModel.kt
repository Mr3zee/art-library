package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.Messages
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * @property book the book that the user pulled out, or `null`
 * @property entry the line of the library card that the user writes, or `null`
 * @property shelfOnlyReason the reason why this book can't have a status or a read, or `null`
 * @property problem the reason why the last change failed, until the next action. It can be about a book that is closed.
 */
data class OpenBookState(
    val book: BookFace? = null,
    val entry: ReadDraft? = null,
    val statuses: StatusPicker = StatusPicker(),
    val shelfOnlyReason: String? = null,
    val problem: Problem? = null,
)

/**
 * The book that the user pulled out of the shelf: its library card, its ribbon, and its format.
 *
 * An unfinished line of the card stays when the user puts the book back, and it is there again when the user pulls the
 * book out.
 */
class OpenBookViewModel(
    private val store: LibraryStore,
    private val undo: UndoStore,
    private val drafts: Drafts = Drafts(),
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
) : ViewModel<OpenBookState>(OpenBookState(), dispatcher) {
    private var itemId: String? = null
    private var savingRead: ReadKey? = null
    private var statusInput: StatusInput? = null
    private var draftOwner = drafts.owner

    override fun onFirstSubscribe() {
        // The book closes when another device deletes it.
        scope.launch { store.state.collect { show() } }
    }

    fun pullOut(itemId: String) {
        this.itemId = itemId
        show(problem = null)
    }

    fun putBack() {
        itemId = null
        statusInput = statusInput?.takeIf { it.isSaving }
        show(problem = null)
    }

    fun dismissProblem() {
        show(problem = null)
    }

    /**
     * Starts a new line of the library card, or continues the unfinished one.
     *
     * @param date the text at the start of the date field of a new line, for example the date of today
     */
    fun writeEntry(date: String = "") {
        val item = openItem() ?: return
        if (item.place == ItemPlace.Cart) return
        openEntry(ReadKey(item.id, readId = null)) { ReadInput(date = date) }
    }

    /** Starts to change a line of the library card, or continues the unfinished change. */
    fun editEntry(readId: String) {
        val item = openItem() ?: return
        val read = item.reads.find { it.id == readId && it.id != UNSAVED_READ_ID } ?: return
        openEntry(ReadKey(item.id, readId)) { ReadInput(read) }
    }

    private fun openEntry(key: ReadKey, create: () -> ReadInput) {
        if (savingRead?.itemId == key.itemId) return
        if (key !in drafts.reads) drafts.reads[key] = create()
        drafts.openReads[key.itemId] = key
        show(problem = null)
    }

    fun typeDate(text: String) {
        changeEntry { it.copy(date = text) }
    }

    /** The user left the date field, so the state can show a problem with the date. */
    fun finishDate() {
        changeEntry { it.copy(showsDateProblem = it.date.isNotBlank()) }
    }

    /** @param rating 1 to 10, or `null` to remove the stamp. The function ignores other numbers. */
    fun stampRating(rating: Int?) {
        if (rating == null || Rating.of(rating).valueOrNull() != null) changeEntry { it.copy(rating = rating) }
    }

    fun typeReview(text: String) {
        changeEntry { it.copy(review = text) }
    }

    /** Forgets the line that the user writes. */
    fun cancelEntry() {
        val key = openKey() ?: return
        if (key == savingRead) return
        forget(key)
        show(problem = null)
    }

    /** Saves the line. When a value isn't valid or the server rejects the line, the line stays open. */
    fun saveEntry() {
        val key = openKey() ?: return
        if (savingRead != null) return
        val request = drafts.reads.getValue(key).toRequest()
        if (request == null) {
            changeEntry { it.copy(showsDateProblem = true) }
            return
        }
        if (key.readId != null && openItem()?.reads?.any { it.id == key.readId && it.matches(request) } == true) {
            cancelEntry()
            return
        }
        savingRead = key
        show(problem = null)
        scope.launch {
            var oldReads = emptySet<String>()
            val problem = if (key.readId == null) store.save(
                preview = { it.withNewRead(key.itemId, request) },
                send = { library ->
                    oldReads = library.item(key.itemId)?.reads.orEmpty().map { it.id }.toSet()
                    addRead(key.itemId, request).change
                },
                isSaved = { library ->
                    library.item(key.itemId)?.reads.orEmpty().any { it.id !in oldReads && it.matches(request) }
                },
            ) else store.save(
                preview = { it.withChangedRead(key.readId, request) },
                send = { updateRead(key.readId, request) },
                isSaved = { library ->
                    library.itemWithRead(key.readId)?.reads?.any { it.id == key.readId && it.matches(request) } == true
                },
            )
            savingRead = null
            if (problem == null) forget(key)
            // Also when the book is closed now: the line isn't on the card, and the user must know it.
            show(problem)
        }
    }

    /** Erases a line of the library card. The user can undo it with [UndoStore]. */
    fun removeEntry(readId: String) {
        val item = openItem() ?: return
        val key = ReadKey(item.id, readId)
        if (readId == UNSAVED_READ_ID || key == savingRead || item.reads.none { it.id == readId }) return
        forget(key)
        show(problem = null)
        undo.remove(
            RemovedKind.READ, Messages.REMOVED_READ, { it.withoutRead(readId) }, { it.itemWithRead(readId) == null },
        ) { deleteRead(readId) }
    }

    fun setStatus(status: StatusRef) {
        val item = openItem() ?: return
        if (item.place == ItemPlace.Cart || item.status == status) return
        if (status is StatusRef.Custom && library()?.customStatuses?.none { it.id == status.statusId } != false) return
        change({ it.withStatus(item.id, status) }, { setStatus(item.id, status) }) { it.item(item.id)?.status == status }
    }

    /** @param format `null` removes the format */
    fun setFormat(format: BookFormat?) {
        val item = openItem() ?: return
        if (item.format == format) return
        change({ it.withFormat(item.id, format) }, { setFormat(item.id, format) }) { it.item(item.id)?.format == format }
    }

    /** Starts a new status. After [saveStatus], the open book has it. */
    fun writeStatus() {
        val library = library() ?: return
        if (openItem() == null || library.hasStatusLimit() || statusInput?.isSaving == true) return
        statusInput = StatusInput(statusId = null, name = "", color = library.freeStatusColor())
        show(problem = null)
    }

    /** Starts to change the name or the color of a status of the user. */
    fun editStatus(statusId: String) {
        val status = library()?.customStatuses?.find { it.id == statusId } ?: return
        if (openItem() == null || statusInput?.isSaving == true) return
        statusInput = StatusInput(status.id, status.name, status.color)
        show(problem = null)
    }

    fun typeStatusName(text: String) {
        changeStatus { it.copy(name = text) }
    }

    /** @param color `#rrggbb` */
    fun chooseStatusColor(color: String) {
        changeStatus { it.copy(color = color) }
    }

    fun cancelStatus() {
        if (statusInput?.isSaving == true) return
        statusInput = null
        show(problem = null)
    }

    fun saveStatus() {
        val input = statusInput ?: return
        if (input.isSaving) return
        val request = input.toRequest()
        if (request == null) {
            changeStatus { it.copy(showsProblems = true) }
            return
        }
        val bookId = itemId
        statusInput = input.copy(isSaving = true)
        show(problem = null)
        scope.launch {
            var newId: String? = null
            var oldIds = emptySet<String>()
            val problem = if (input.statusId == null) store.save(
                // The status has no ID until the server answers, so no book can have it before.
                preview = { it },
                send = { library ->
                    oldIds = library.customStatuses.map { it.id }.toSet()
                    createCustomStatus(request).also { newId = it.statusId }.change
                },
                isSaved = { library ->
                    newId = library.customStatuses.find { it.id !in oldIds && it.matches(request) }?.id
                    newId != null
                },
            ) else {
                val status = CustomStatus(input.statusId, request.name, request.color)
                store.save(
                    preview = { it.withCustomStatus(status) },
                    send = { updateCustomStatus(status.id, request) },
                    isSaved = { status in it.customStatuses },
                )
            }
            statusInput = if (problem == null) null else input
            show(problem)
            val created = newId
            if (problem == null && created != null && bookId != null && itemId == bookId) setStatus(StatusRef.Custom(created))
        }
    }

    /**
     * Removes a status of the user. The user can undo it with [UndoStore].
     *
     * @param replacement the new status of the books that have the removed one
     */
    fun removeStatus(statusId: String, replacement: BuiltInStatus = BuiltInStatus.UNREAD) {
        val library = library() ?: return
        if (library.customStatuses.none { it.id == statusId }) return
        val input = statusInput
        if (input?.statusId == statusId) {
            if (input.isSaving) return
            statusInput = null
        }
        show(problem = null)
        undo.remove(
            RemovedKind.STATUS,
            Messages.REMOVED_STATUS,
            { it.withoutCustomStatus(statusId, replacement) },
            { current -> current.customStatuses.none { it.id == statusId } },
        ) { deleteCustomStatus(statusId, replacement) }
    }

    private fun library(): Library? = store.state.value.library

    private fun openItem(): LibraryItem? = itemId?.let { library()?.item(it) }

    private fun openKey(): ReadKey? = openItem()?.let { drafts.openReads[it.id] }

    private fun forget(key: ReadKey) {
        drafts.reads -= key
        if (drafts.openReads[key.itemId] == key) drafts.openReads -= key.itemId
    }

    private fun changeEntry(change: (ReadInput) -> ReadInput) {
        val key = openKey() ?: return
        if (key == savingRead) return
        drafts.reads[key] = change(drafts.reads.getValue(key))
        show()
    }

    private fun changeStatus(change: (StatusInput) -> StatusInput) {
        val input = statusInput ?: return
        if (input.isSaving) return
        statusInput = change(input)
        show()
    }

    private fun change(
        preview: (Library) -> Library,
        send: suspend LibraryApi.(Library) -> LibraryChange,
        isSaved: (Library) -> Boolean,
    ) {
        show(problem = null)
        scope.launch { store.save(preview, send, isSaved)?.let { show(it) } }
    }

    /** Computes the state from the library and the drafts. */
    private fun show(problem: Problem? = state.value.problem) {
        if (draftOwner != drafts.owner) {
            draftOwner = drafts.owner
            statusInput = null
        }
        val library = library()
        val item = openItem()
        if (item == null) itemId = null
        var shown = problem
        if (item != null && keepsRemovedEntry(item)) shown = Problem(ProblemKind.NOT_FOUND, Messages.READ_REMOVED_ELSEWHERE)
        val key = openKey()
        mutableState.value = OpenBookState(
            book = item?.let { library?.bookFace(it.id) },
            entry = key?.let { drafts.reads.getValue(it).toDraft(it.readId, isSaving = it == savingRead) },
            statuses = library?.takeIf { item != null }?.statusPicker(item, statusInput) ?: StatusPicker(),
            shelfOnlyReason = if (item?.place == ItemPlace.Cart) Messages.PUT_ON_SHELF_FIRST else null,
            problem = shown,
        )
    }

    /**
     * When another device removes the read that the user changes, the text becomes a new line. Returns true when this
     * happened.
     */
    private fun keepsRemovedEntry(item: LibraryItem): Boolean {
        val key = drafts.openReads[item.id] ?: return false
        if (key.readId == null || key == savingRead || item.reads.any { it.id == key.readId }) return false
        val input = drafts.reads.getValue(key)
        forget(key)
        val newLine = ReadKey(item.id, readId = null)
        if (newLine !in drafts.reads) drafts.reads[newLine] = input
        drafts.openReads[item.id] = newLine
        return true
    }
}
