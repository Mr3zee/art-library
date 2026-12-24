package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.client.Attempt
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.Messages
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.friends.SharingApi
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.toWords
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch

/**
 * @property book the book that the user pulled out, or `null`
 * @property entry the line of the library card that the user writes, or `null`
 * @property offersOpinion the card offers a new line "Not finished". It does so only for a book on a shelf without a read and without this line.
 * @property privateNotes the saved text that only the owner of the book sees, or `null`. A book on the cart can have it too.
 * @property notesDraft the private notes that the user writes, or `null`. The user can write them and an [entry] at the same time.
 * @property shelfOnlyReason the reason why this book can't have a status or a read, or `null`
 * @property problem the reason why the last action failed, until the next action. It can be about a book that is closed.
 */
data class OpenBookState(
    val book: BookFace? = null,
    val entry: ReadDraft? = null,
    val offersOpinion: Boolean = false,
    val privateNotes: String? = null,
    val notesDraft: NotesDraft? = null,
    val statuses: StatusPicker = StatusPicker(),
    val shelfOnlyReason: String? = null,
    val problem: Problem? = null,
)

/**
 * The book that the user pulled out of the shelf: its library card, its ribbon, and its format.
 *
 * An unfinished line of the card stays when the user puts the book back, and it is there again when the user pulls the
 * book out. A new line in which the user wrote nothing goes away then, because its first date can be old. The private notes have the
 * same rules. The texts and the work that saves them are in [Drafts], so they don't depend on this view model.
 *
 * An undo can bring a text back while a form is open. It closes the form when the user wrote nothing in it. A form with text stays open. When a
 * save replaces a text that its form never showed, the user can undo it with [UndoStore]: the old text is saved again, and the new text is in
 * its form again. So no text goes away without an undo.
 *
 * @param sharing hides the book from the friends
 * @param dateOrder the order of the region of the user, for a date such as `3/4/2015`
 * @param writeDate the text of a date in the region of the user. `parseTypedDate` can read it.
 * @param shape the bookcase that the book comes from. The book has the same size in the hand and on its board.
 */
class OpenBookViewModel(
    private val store: LibraryStore,
    private val undo: UndoStore,
    private val drafts: Drafts,
    private val dateOrder: DateOrder,
    private val sharing: SharingApi,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val shape: BookcaseShape = BookcaseShape(),
    private val writeDate: (PartialDate) -> String = PartialDate::toWords,
) : ViewModel<OpenBookState>(OpenBookState(), dispatcher) {
    private var itemId: String? = null

    override fun onFirstSubscribe() {
        // The book closes when another device deletes it.
        scope.launch { store.state.collect { show() } }
        scope.launch { drafts.changes.collect { show() } }
    }

    fun pullOut(itemId: String) {
        forgetUntouchedLine(itemId)
        if (itemId !in drafts.savingNotes && drafts.notes[itemId]?.isUntouched == true) drafts.notes -= itemId
        this.itemId = itemId
        show(problem = null)
    }

    fun putBack() {
        itemId = null
        drafts.status = drafts.status?.takeIf { it.isSaving || it.attempt != null }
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
        val item = openItem() ?: return refuse()
        if (item.place == ItemPlace.Cart) return refuse(Messages.PUT_ON_SHELF_FIRST)
        openEntry(ReadKey(item.id, readId = null)) { ReadInput(date = date, startDate = date.takeIf { it.isNotBlank() }) }
    }

    /** Starts to change a line of the library card, or continues the unfinished change. */
    fun editEntry(readId: String) {
        val item = openItem() ?: return refuse()
        if (readId == UNSAVED_READ_ID) return refuse(Messages.STILL_SAVING)
        val read = item.reads.find { it.id == readId } ?: return refuse()
        openEntry(ReadKey(item.id, readId)) { ReadInput(read, writeDate) }
    }

    /**
     * Starts the line "Not finished" with the rating and the review of a book without a read, or continues the unfinished change. Then
     * [stampRating], [typeReview], [saveEntry], and [cancelEntry] are about this line.
     */
    fun writeOpinion() {
        val item = openItem() ?: return refuse()
        if (item.place == ItemPlace.Cart) return refuse(Messages.PUT_ON_SHELF_FIRST)
        openEntry(opinionKey(item.id)) { item.opinion?.let(::ReadInput) ?: ReadInput(startDate = "") }
    }

    private fun openEntry(key: ReadKey, create: () -> ReadInput) {
        val open = drafts.openReads[key.itemId]
        if (open != null && open in drafts.savingReads) return refuse(Messages.STILL_SAVING)
        if (drafts.reads[key]?.isUntouched != false) drafts.reads[key] = create()
        drafts.openReads[key.itemId] = key
        show(problem = null)
    }

    fun typeDate(text: String) {
        // The line "Not finished" has no date.
        if (openItem()?.let { drafts.openReads[it.id] }?.isOpinion == true) return
        changeEntry { it.copy(date = text) }
    }

    /** The user left the date field, so the state can show a problem with the date. */
    fun finishDate() {
        // The field also loses the focus when the line closes after a save.
        val key = openItem()?.let { drafts.openReads[it.id] } ?: return
        if (key !in drafts.savingReads) changeEntry { it.copy(showsDateProblem = it.date.isNotBlank()) }
    }

    /** @param quarters 4 to 40: the rating times 4, or `null` to remove the stamp */
    fun stampRating(quarters: Int?) {
        when (val rating = quarters?.let(Rating::ofQuarters)) {
            null -> changeEntry { it.copy(rating = null) }
            is Validation.Valid -> changeEntry { it.copy(rating = rating.value) }
            is Validation.Invalid -> refuse(rating.message)
        }
    }

    fun typeReview(text: String) {
        changeEntry { it.copy(review = text) }
    }

    /** Forgets the line that the user writes. */
    fun cancelEntry() {
        val key = editableKey() ?: return
        forget(key)
        show(problem = null)
    }

    /**
     * Saves the line. When a value isn't valid or the server rejects the line, the line stays open. The line "Not finished" without a
     * rating and a review goes away as with [removeOpinion].
     *
     * Without a change, nothing is sent. This needs the current library: after an unknown result, the server can have other values.
     */
    fun saveEntry() {
        val key = editableKey() ?: return
        val request = drafts.reads.getValue(key).toRequest(dateOrder)
        if (request == null) {
            changeEntry { it.copy(showsDateProblem = true) }
            return
        }
        val item = openItem()
        val isCurrent = store.state.value.current != null
        if (key.isOpinion) {
            val opinion = request.toOpinion()
            if (isCurrent && opinion == item?.opinion) return closeEntry(key)
            if (opinion == null && item?.opinion != null) return removeOpinion()
        }
        if (isCurrent && key.readId != null && item?.savedLine(key) == request) return closeEntry(key)
        // The user wants this line now, so it stays also when the save fails.
        drafts.reads[key] = drafts.reads.getValue(key).copy(startDate = null)
        drafts.savingReads += key
        show(problem = null)
        drafts.scope.launch {
            val problem = saveRead(key, request)
            drafts.savingReads -= key
            // Also when the book is closed now: the line isn't on the card, and the user must know it.
            finish(problem)
        }
    }

    /** The library has the values of the line already. */
    private fun closeEntry(key: ReadKey) {
        val input = drafts.reads.getValue(key)
        val isReplaced = input.replaced != null && input.replaced != openItem()?.savedLine(key)
        cancelEntry()
        if (isReplaced) offerOldLine(key, input)
    }

    private suspend fun saveRead(key: ReadKey, request: ReadRequest): Problem? {
        if (key.isOpinion) return saveOpinion(key, request)
        val input = drafts.reads.getValue(key)
        if (input.attempt != null) {
            store.load()
            // Another reader can have signed in, and this work belongs to the last one.
            currentCoroutineContext().ensureActive()
            val library = store.state.value.current ?: return Problem(ProblemKind.UNCONFIRMED, Messages.UNCONFIRMED)
            val savedId = library.findRead(key.itemId, input.attempt)
            if (savedId != null) {
                if (input.attempt.request == request) {
                    forget(key)
                    return null
                }
                val changed = turnIntoChange(key, savedId)
                drafts.savingReads += changed
                return saveChangedRead(changed, request).also { drafts.savingReads -= changed }
            }
        }
        return if (key.readId != null) saveChangedRead(key, request) else saveNewRead(key, request)
    }

    private suspend fun saveNewRead(key: ReadKey, request: ReadRequest): Problem? {
        var attempt = Attempt(request, oldIds = emptySet())
        val problem = store.save(
            preview = { it.withNewRead(key.itemId, request) },
            send = { library ->
                attempt = Attempt(request, library.item(key.itemId)?.reads.orEmpty().map { it.id }.toSet())
                addRead(key.itemId, request).change
            },
            isSaved = { it.findRead(key.itemId, attempt) != null },
        )
        if (problem == null) forget(key)
        else drafts.reads[key] = drafts.reads.getValue(key).copy(attempt = attempt.takeIf { problem.kind == ProblemKind.UNCONFIRMED })
        return problem
    }

    private suspend fun saveChangedRead(key: ReadKey, request: ReadRequest): Problem? {
        val readId = checkNotNull(key.readId)
        var input = drafts.reads.getValue(key)
        val problem = store.save(
            preview = { it.withChangedRead(readId, request) },
            send = { library ->
                input = input.replacing(library.item(key.itemId)?.savedLine(key), request)
                updateRead(readId, request)
            },
            isSaved = { it.item(key.itemId)?.savedLine(key) == request },
        )
        if (problem == null) finishLine(key, input) else drafts.reads[key] = input
        return problem
    }

    /** The server has the line. */
    private fun finishLine(key: ReadKey, input: ReadInput) {
        forget(key)
        if (input.replaced != null) offerOldLine(key, input)
    }

    /** @param input the values of the form that replaced the old ones */
    private fun offerOldLine(key: ReadKey, input: ReadInput) {
        val old = input.replaced ?: return
        val owner = drafts.owner
        undo.offer(if (key.isOpinion) RemovedKind.OPINION else RemovedKind.READ, Messages.REPLACED_READ) {
            val problem = store.save(
                preview = { if (key.isOpinion) it.withOpinion(key.itemId, old.toOpinion()) else it.withChangedRead(checkNotNull(key.readId), old) },
                send = {
                    if (key.isOpinion) setOpinion(key.itemId, OpinionRequest(old.ratingQuarters, old.review))
                    else updateRead(checkNotNull(key.readId), old)
                },
                isSaved = { it.item(key.itemId)?.savedLine(key) == old },
            )
            if (problem == null && owner == drafts.owner) reopen(key, input.copy(attempt = null, replaced = null))
            problem
        }
    }

    /** Puts the values into their form again. A form with text of the user stays as it is. */
    private fun reopen(key: ReadKey, input: ReadInput) {
        if (drafts.reads[key]?.isUntouched != false) drafts.reads[key] = input
        val open = drafts.openReads[key.itemId]
        if (open == null || drafts.reads.getValue(open).isUntouched) {
            open?.let(::forget)
            drafts.openReads[key.itemId] = key
        }
        drafts.touch()
    }

    /** Closes the form of a new line, or of a new opinion, in which the user wrote nothing. */
    private fun closeUntouchedLine(itemId: String, isOpinion: Boolean) {
        if (drafts.openReads[itemId]?.isOpinion != isOpinion) return
        forgetUntouchedLine(itemId)
        drafts.touch()
    }

    /** A second try is safe after an unknown result, because the request sets the one opinion of the book. */
    private suspend fun saveOpinion(key: ReadKey, request: ReadRequest): Problem? {
        val opinion = request.toOpinion()
        var input = drafts.reads.getValue(key)
        val problem = store.save(
            preview = { it.withOpinion(key.itemId, opinion) },
            send = { library ->
                input = input.replacing(library.item(key.itemId)?.savedLine(key), request)
                setOpinion(key.itemId, OpinionRequest(opinion?.ratingQuarters, opinion?.review))
            },
            isSaved = { library -> library.item(key.itemId)?.let { it.opinion == opinion } == true },
        )
        if (problem == null) finishLine(key, input)
        else drafts.reads[key] = input
            .copy(attempt = Attempt(request, oldIds = emptySet()).takeIf { problem.kind == ProblemKind.UNCONFIRMED })
        return problem
    }

    /** The server saved an earlier text of the new line, so the current text is a change of this read. */
    private fun turnIntoChange(key: ReadKey, readId: String): ReadKey {
        val change = ReadKey(key.itemId, readId)
        val input = drafts.reads.getValue(key)
        drafts.reads[change] = input.copy(attempt = null, start = input.attempt?.request)
        // The user can write another line now.
        val isOpen = drafts.openReads[key.itemId] == key
        forget(key)
        if (isOpen) drafts.openReads[key.itemId] = change
        return change
    }

    /** Erases a line of the library card. The user can undo it with [UndoStore]. */
    fun removeEntry(readId: String) {
        val item = openItem() ?: return refuse()
        val key = ReadKey(item.id, readId)
        if (readId == UNSAVED_READ_ID || key in drafts.savingReads) return refuse(Messages.STILL_SAVING)
        if (item.reads.none { it.id == readId }) return refuse()
        forget(key)
        show(problem = null)
        undo.remove(
            RemovedKind.READ, Messages.REMOVED_READ, { it.withoutRead(readId) }, { it.itemWithRead(readId) == null },
            onUndo = { closeUntouchedLine(item.id, isOpinion = false) },
        ) { deleteRead(readId) }
    }

    /** Erases the line "Not finished". The user can undo it with [UndoStore]. */
    fun removeOpinion() {
        val item = openItem() ?: return refuse()
        val key = opinionKey(item.id)
        if (key in drafts.savingReads) return refuse(Messages.STILL_SAVING)
        if (item.opinion == null) return refuse()
        forget(key)
        show(problem = null)
        undo.remove(
            RemovedKind.OPINION, Messages.REMOVED_READ, { it.withOpinion(item.id, null) }, { it.item(item.id)?.opinion == null },
            onUndo = { closeUntouchedLine(item.id, isOpinion = true) },
        ) { setOpinion(item.id, OpinionRequest()) }
    }

    /** Starts to change the private notes of the book, or continues the unfinished change. */
    fun openNotes() {
        val item = openItem() ?: return refuse()
        if (item.id in drafts.savingNotes) return refuse(Messages.STILL_SAVING)
        if (drafts.notes[item.id]?.isUntouched != false) drafts.notes[item.id] = NotesInput(item.privateNotes.orEmpty())
        show(problem = null)
    }

    fun typeNotes(text: String) {
        val itemId = editableNotes() ?: return
        drafts.notes[itemId] = drafts.notes.getValue(itemId).copy(text = text)
        show()
    }

    /** Forgets the change of the private notes. */
    fun cancelNotes() {
        val itemId = editableNotes() ?: return
        drafts.notes -= itemId
        show(problem = null)
    }

    /**
     * Saves the private notes. When the server rejects the text, it stays open. A blank text removes the notes as [removeNotes] does. For a text
     * without a change, see [saveEntry].
     */
    fun saveNotes() {
        val itemId = editableNotes() ?: return
        // The draft already shows the problem of a text that isn't valid.
        val input = drafts.notes.getValue(itemId)
        val text = input.validText ?: return
        val saved = openItem()?.privateNotes
        if (store.state.value.current != null && text == saved.orEmpty()) {
            cancelNotes()
            if (input.replaced != saved) offerOldNotes(itemId, input)
            return
        }
        if (text.isEmpty() && saved != null) return removeNotes()
        drafts.savingNotes += itemId
        show(problem = null)
        drafts.scope.launch {
            val problem = saveNotes(itemId, text)
            drafts.savingNotes -= itemId
            finish(problem)
        }
    }

    /** A second try is safe after an unknown result, because the request sets the one text of the book. */
    private suspend fun saveNotes(itemId: String, text: String): Problem? {
        var input = drafts.notes.getValue(itemId)
        val problem = store.save(
            preview = { it.withPrivateNotes(itemId, text.ifEmpty { null }) },
            send = { library ->
                val old = library.item(itemId)?.privateNotes
                if (old != null && old !in setOf(input.startText, input.unconfirmed, text)) input = input.copy(replaced = old)
                setPrivateNotes(itemId, PrivateNotesRequest(text))
            },
            isSaved = { library -> library.item(itemId)?.let { it.privateNotes.orEmpty() == text } == true },
        )
        if (problem == null) {
            drafts.notes -= itemId
            offerOldNotes(itemId, input)
        } else {
            drafts.notes[itemId] = input.copy(unconfirmed = text.takeIf { problem.kind == ProblemKind.UNCONFIRMED })
        }
        return problem
    }

    /** @param input the form with the text that replaced the old one, if it replaced one */
    private fun offerOldNotes(itemId: String, input: NotesInput) {
        val old = input.replaced ?: return
        val owner = drafts.owner
        undo.offer(RemovedKind.NOTES, Messages.REPLACED_NOTES) {
            val problem = store.save(
                preview = { it.withPrivateNotes(itemId, old) },
                send = { setPrivateNotes(itemId, PrivateNotesRequest(old)) },
                isSaved = { it.item(itemId)?.privateNotes == old },
            )
            if (problem == null && owner == drafts.owner && drafts.notes[itemId]?.isUntouched != false) {
                drafts.notes[itemId] = input.copy(unconfirmed = null, replaced = null)
                drafts.touch()
            }
            problem
        }
    }

    /** Erases the private notes. The user can undo it with [UndoStore]. */
    fun removeNotes() {
        val item = openItem() ?: return refuse()
        if (item.id in drafts.savingNotes) return refuse(Messages.STILL_SAVING)
        if (item.privateNotes == null) return refuse()
        drafts.notes -= item.id
        show(problem = null)
        undo.remove(
            RemovedKind.NOTES, Messages.REMOVED_NOTES, { it.withPrivateNotes(item.id, null) }, { it.item(item.id)?.privateNotes == null },
            onUndo = {
                if (drafts.notes[item.id]?.isUntouched == true) {
                    drafts.notes -= item.id
                    drafts.touch()
                }
            },
        ) { setPrivateNotes(item.id, PrivateNotesRequest(text = null)) }
    }

    fun setStatus(status: StatusRef) {
        val item = openItem() ?: return refuse()
        if (item.place == ItemPlace.Cart) return refuse(Messages.PUT_ON_SHELF_FIRST)
        if (item.status == status) return
        if (status is StatusRef.Custom && library()?.customStatuses?.none { it.id == status.statusId } != false) return refuse()
        show(problem = null)
        setStatusOf(item.id, status)
    }

    private fun setStatusOf(itemId: String, status: StatusRef) {
        change({ it.withStatus(itemId, status) }, { setStatus(itemId, status) }) { it.item(itemId)?.status == status }
    }

    /** @param format `null` removes the format */
    fun setFormat(format: BookFormat?) {
        val item = openItem() ?: return refuse()
        if (item.format == format) return
        show(problem = null)
        change({ it.withFormat(item.id, format) }, { setFormat(item.id, format) }) { it.item(item.id)?.format == format }
    }

    /**
     * Hides the book from all friends, or shows it again. It works for a book on the cart too. The second call is the undo of the first one, so
     * [UndoStore] doesn't have it.
     */
    fun setHidden(isHidden: Boolean) {
        val item = openItem() ?: return refuse()
        if (item.hidden == isHidden) return
        show(problem = null)
        change({ it.withHidden(item.id, isHidden) }, { sharing.setHidden(item.id, isHidden) }) { it.item(item.id)?.hidden == isHidden }
    }

    /** Starts a new status. After [saveStatus], the open book has it. */
    fun writeStatus() {
        val library = library() ?: return refuse()
        val item = openItem() ?: return refuse()
        if (library.hasStatusLimit()) return refuse(Messages.STATUS_LIMIT)
        if (drafts.status?.isSaving == true) return refuse(Messages.STILL_SAVING)
        drafts.status = StatusInput(item.id, statusId = null, name = "", color = library.freeStatusColor())
        show(problem = null)
    }

    /** Starts to change the name or the color of a status of the user. */
    fun editStatus(statusId: String) {
        val item = openItem() ?: return refuse()
        val status = library()?.customStatuses?.find { it.id == statusId } ?: return refuse()
        if (drafts.status?.isSaving == true) return refuse(Messages.STILL_SAVING)
        drafts.status = StatusInput(item.id, status.id, status.name, status.color)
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
        if (editableStatus() == null) return
        drafts.status = null
        show(problem = null)
    }

    fun saveStatus() {
        val input = editableStatus() ?: return
        val request = input.toRequest()
        if (request == null) {
            changeStatus { it.copy(showsProblems = true) }
            return
        }
        drafts.status = input.copy(isSaving = true)
        show(problem = null)
        drafts.scope.launch {
            val problem = saveStatus(input, request)
            if (problem == null) drafts.status = null
            finish(problem)
        }
    }

    private suspend fun saveStatus(input: StatusInput, request: CustomStatusRequest): Problem? {
        if (input.attempt != null) {
            store.load()
            // Another reader can have signed in, and this work belongs to the last one.
            currentCoroutineContext().ensureActive()
            val library = store.state.value.current
            if (library == null) {
                drafts.status = input
                return Problem(ProblemKind.UNCONFIRMED, Messages.UNCONFIRMED)
            }
            val savedId = library.findStatus(input.attempt)
            if (savedId != null) {
                val problem = if (input.attempt.request == request) null else saveChangedStatus(input, savedId, request)
                if (problem == null) setStatusOf(input.itemId, StatusRef.Custom(savedId))
                return problem
            }
        }
        if (input.statusId != null) return saveChangedStatus(input, input.statusId, request)

        var attempt = Attempt(request, oldIds = emptySet())
        var newId: String? = null
        val problem = store.save(
            // The status has no ID until the server answers, so no book can have it before.
            preview = { it },
            send = { library ->
                attempt = Attempt(request, library.customStatuses.map { it.id }.toSet())
                createCustomStatus(request).also { newId = it.statusId }.change
            },
            isSaved = { library ->
                newId = library.findStatus(attempt)
                newId != null
            },
        )
        if (problem == null) newId?.let { setStatusOf(input.itemId, StatusRef.Custom(it)) }
        else drafts.status = input.copy(attempt = attempt.takeIf { problem.kind == ProblemKind.UNCONFIRMED })
        return problem
    }

    private suspend fun saveChangedStatus(input: StatusInput, statusId: String, request: CustomStatusRequest): Problem? {
        val status = CustomStatus(statusId, request.name, request.color)
        val problem = store.save(
            preview = { it.withCustomStatus(status) },
            send = { updateCustomStatus(statusId, request) },
            isSaved = { status in it.customStatuses },
        )
        if (problem != null) drafts.status = input.copy(statusId = statusId, attempt = null)
        return problem
    }

    /**
     * Removes a status of the user. Its cut ribbon stays on the ribbon card, see [KeptThingsViewModel]. The card has space for a limited number of
     * them ([KeptThingsState.isFull]).
     *
     * @param replacement the new status of the books that have the removed one
     */
    fun removeStatus(statusId: String, replacement: BuiltInStatus = BuiltInStatus.UNREAD) {
        if (library()?.customStatuses?.any { it.id == statusId } != true) return refuse()
        val input = drafts.status
        if (input?.statusId == statusId) {
            if (input.isSaving) return refuse(Messages.STILL_SAVING)
            drafts.status = null
        }
        show(problem = null)
        drafts.scope.launch {
            val problem = store.save(
                preview = { it.withoutCustomStatus(statusId, replacement) },
                send = { current -> deleteCustomStatus(statusId, replacement, current.cutStatuses.map { it.id }) },
                isSaved = { current -> current.customStatuses.none { it.id == statusId } },
            ) ?: return@launch
            show(problem)
            drafts.touch()
        }
    }

    private fun library(): Library? = store.state.value.library

    private fun openItem(): LibraryItem? = itemId?.let { library()?.item(it) }

    /** Shows the reason why an action isn't possible. */
    private fun refuse(
        reason: String = when {
            library() == null -> Messages.SIGNED_OUT
            openItem() == null -> Messages.NO_OPEN_BOOK
            else -> Messages.CHANGED_ELSEWHERE
        },
    ) {
        val kind = if (reason == Messages.CHANGED_ELSEWHERE) ProblemKind.NOT_FOUND else ProblemKind.REJECTED
        show(Problem(kind, reason))
    }

    /** Returns the line that the user writes, or shows the reason why the user can't change it. */
    private fun editableKey(): ReadKey? {
        val item = openItem()
        val key = item?.let { drafts.openReads[it.id] }
        when (key) {
            null -> if (item == null) refuse() else refuse(Messages.NO_OPEN_LINE)
            in drafts.savingReads -> refuse(Messages.STILL_SAVING)
            else -> return key
        }
        return null
    }

    /** Returns the ID of the book with the private notes that the user writes, or shows the reason why the user can't change them. */
    private fun editableNotes(): String? {
        val item = openItem()
        when {
            item == null -> refuse()
            item.id !in drafts.notes -> refuse(Messages.NO_OPEN_NOTES)
            item.id in drafts.savingNotes -> refuse(Messages.STILL_SAVING)
            else -> return item.id
        }
        return null
    }

    private fun editableStatus(): StatusInput? {
        val input = drafts.status
        when {
            input == null -> if (openItem() == null) refuse() else refuse(Messages.NO_OPEN_STATUS)
            input.isSaving -> refuse(Messages.STILL_SAVING)
            else -> return input
        }
        return null
    }

    private fun forget(key: ReadKey) {
        drafts.reads -= key
        if (drafts.openReads[key.itemId] == key) drafts.openReads -= key.itemId
    }

    private fun forgetUntouchedLine(itemId: String) {
        val key = drafts.openReads[itemId] ?: return
        if (key !in drafts.savingReads && drafts.reads.getValue(key).isUntouched) forget(key)
    }

    private fun changeEntry(change: (ReadInput) -> ReadInput) {
        val key = editableKey() ?: return
        drafts.reads[key] = change(drafts.reads.getValue(key))
        show()
    }

    private fun changeStatus(change: (StatusInput) -> StatusInput) {
        val input = editableStatus() ?: return
        drafts.status = change(input)
        show()
    }

    private fun change(
        preview: (Library) -> Library,
        send: suspend LibraryApi.(Library) -> LibraryChange,
        isSaved: (Library) -> Boolean,
    ) {
        drafts.scope.launch { store.save(preview, send, isSaved)?.let(::finish) }
    }

    /** Ends work that can be older than the view model that shows its result. */
    private fun finish(problem: Problem?) {
        show(problem)
        drafts.touch()
    }

    /** Computes the state from the library and the drafts. */
    private fun show(problem: Problem? = drafts.bookProblem) {
        drafts.bookProblem = problem
        val offers = store.state.value.current?.let(::settle).orEmpty()
        val library = library()
        val item = openItem()
        if (item == null) itemId = null
        if (item != null) keepRemovedEntry(item)
        val key = item?.let { drafts.openReads[it.id] }
        mutableState.value = OpenBookState(
            book = item?.let { library?.bookFace(it.id, shape) },
            entry = key?.let { drafts.reads.getValue(it).toDraft(it, isSaving = it in drafts.savingReads, dateOrder, writeDate) },
            offersOpinion = item != null && item.place != ItemPlace.Cart && item.reads.isEmpty() && item.opinion == null,
            privateNotes = item?.privateNotes,
            notesDraft = item?.let { drafts.notes[it.id]?.toDraft(isSaving = it.id in drafts.savingNotes) },
            statuses = library?.takeIf { item != null }?.statusPicker(item, drafts.status) ?: StatusPicker(),
            shelfOnlyReason = if (item?.place == ItemPlace.Cart) Messages.PUT_ON_SHELF_FIRST else null,
            problem = drafts.bookProblem,
        )
        // An offer can send a change, and then this function runs again.
        for (offer in offers) offer()
    }

    /** Ends the drafts with an unknown result when the loaded library has them. Returns the undos for the texts that they replaced. */
    private fun settle(library: Library): List<() -> Unit> {
        val offers = mutableListOf<() -> Unit>()
        for ((key, input) in drafts.reads.toMap()) {
            val attempt = input.attempt ?: continue
            if (key in drafts.savingReads) continue
            if (key.isOpinion) {
                if (library.item(key.itemId)?.opinion != attempt.request.toOpinion()) continue
                if (input.toRequest(dateOrder) == attempt.request) {
                    forget(key)
                    offers += { offerOldLine(key, input) }
                } else {
                    drafts.reads[key] = input.copy(attempt = null, start = attempt.request)
                }
                confirm()
                continue
            }
            val savedId = library.findRead(key.itemId, attempt) ?: continue
            if (input.toRequest(dateOrder) == attempt.request) forget(key) else turnIntoChange(key, savedId)
            confirm()
        }
        for ((itemId, input) in drafts.notes.toMap()) {
            if (input.unconfirmed == null || itemId in drafts.savingNotes) continue
            if (library.item(itemId)?.privateNotes.orEmpty() != input.unconfirmed) continue
            if (input.validText == input.unconfirmed) {
                drafts.notes -= itemId
                offers += { offerOldNotes(itemId, input) }
            } else {
                drafts.notes[itemId] = input.copy(startText = input.unconfirmed, unconfirmed = null)
            }
            confirm()
        }
        val status = drafts.status?.takeIf { !it.isSaving } ?: return offers
        val savedId = status.attempt?.let(library::findStatus) ?: return offers
        drafts.status = if (status.toRequest() == status.attempt.request) null else status.copy(statusId = savedId, attempt = null)
        confirm()
        setStatusOf(status.itemId, StatusRef.Custom(savedId))
        return offers
    }

    private fun confirm() {
        if (drafts.bookProblem?.kind == ProblemKind.UNCONFIRMED) drafts.bookProblem = null
    }

    /** When another device removes the read that the user changes, the text becomes a new line. */
    private fun keepRemovedEntry(item: LibraryItem) {
        val key = drafts.openReads[item.id] ?: return
        val readId = key.readId ?: return
        if (key in drafts.savingReads || item.reads.any { it.id == readId }) return
        // The user can have another new line, so this one needs its own key.
        val newLine = ReadKey(item.id, readId = null, removedReadId = readId)
        drafts.reads[newLine] = drafts.reads.getValue(key)
        forget(key)
        drafts.openReads[item.id] = newLine
        drafts.bookProblem = Problem(ProblemKind.NOT_FOUND, Messages.READ_REMOVED_ELSEWHERE)
    }
}

/** The values that the library has for the line of [key], or `null`. */
private fun LibraryItem.savedLine(key: ReadKey): ReadRequest? =
    if (key.isOpinion) opinion?.toRequest() else reads.find { it.id == key.readId }?.toRequest()

/** @param saved the values that [request] replaces */
private fun ReadInput.replacing(saved: ReadRequest?, request: ReadRequest): ReadInput =
    if (saved == null || saved in setOf(start, attempt?.request, request)) this else copy(replaced = saved)

private fun opinionKey(itemId: String) = ReadKey(itemId, readId = null, isOpinion = true)

private fun Library.findRead(itemId: String, attempt: Attempt<ReadRequest>): String? =
    item(itemId)?.reads?.find { it.id !in attempt.oldIds && it.id != UNSAVED_READ_ID && it.matches(attempt.request) }?.id

private fun Library.findStatus(attempt: Attempt<CustomStatusRequest>): String? =
    customStatuses.find { it.id !in attempt.oldIds && it.matches(attempt.request) }?.id
