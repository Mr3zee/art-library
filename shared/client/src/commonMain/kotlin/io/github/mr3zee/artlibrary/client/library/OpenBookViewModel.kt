package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.CrossedOutKind
import io.github.mr3zee.artlibrary.api.library.CrossedOutLine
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
import io.github.mr3zee.artlibrary.api.library.UpdateReadRequest
import io.github.mr3zee.artlibrary.client.Attempt
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.canPass
import io.github.mr3zee.artlibrary.client.friends.SharingApi
import io.github.mr3zee.artlibrary.client.toMessage
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.LibraryLimits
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
 * @property crossedOutNotes the crossed-out private notes, the last crossed-out one first. [BookFace.crossedOut] has the lines of the card.
 * @property rubbingId the crossed-out line that the user started to rub out, or `null`. [OpenBookViewModel.rubOut] for this line deletes it for good.
 * @property notesDraft the private notes that the user writes, or `null`. The user can write them and an [entry] at the same time.
 * @property shelfOnlyReason the reason why this book can't have a status or a read, or `null`
 * @property problem the reason why the last action failed, until the next action. It can be about a book that is closed.
 * @property canTryAgain [OpenBookViewModel.tryAgain] can do the failed action again
 * @property whyClosed the reason why the open book closed without an action of this user, until the next book or [OpenBookViewModel.dismissProblem]. It says
 *   more than a [problem] of the same moment.
 */
data class OpenBookState(
    val book: BookFace? = null,
    val entry: ReadDraft? = null,
    val offersOpinion: Boolean = false,
    val privateNotes: String? = null,
    val crossedOutNotes: List<CrossedOutLine> = emptyList(),
    val rubbingId: String? = null,
    val notesDraft: NotesDraft? = null,
    val statuses: StatusPicker = StatusPicker(),
    val shelfOnlyReason: Message? = null,
    val problem: Problem? = null,
    val canTryAgain: Boolean = false,
    val whyClosed: Message? = null,
)

/**
 * The book that the user pulled out of the shelf: its library card, its ribbon, and its format.
 *
 * An unfinished line of the card stays when the user puts the book back, and it is there again when the user pulls the
 * book out. A new line in which the user wrote nothing goes away then, because its first date can be old. The private notes have the
 * same rules. The texts and the work that saves them are in [Drafts], so they don't depend on this view model.
 *
 * A line of the card and the private notes never go away with one action (P-125). [crossOut], [crossOutOpinion], and [crossOutNotes] leave them on their
 * paper, crossed out. [writeAgain] brings them back, and only [rubOut], two times, deletes them. When a save replaces a text from another device that
 * its form never showed, the server keeps that text as a crossed-out line.
 *
 * @param sharing hides the book from the friends
 * @param dateOrder the order of the region of the user, for a date such as `3/4/2015`
 * @param writeDate the text of a date in the region of the user. `parseTypedDate` can read it.
 * @param shape the bookcase that the book comes from. The book has the same size in the hand and on its board.
 */
class OpenBookViewModel(
    private val store: LibraryStore,
    private val drafts: Drafts,
    private val dateOrder: DateOrder,
    private val sharing: SharingApi,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val shape: BookcaseShape = BookcaseShape(),
    private val writeDate: (PartialDate) -> String = PartialDate::toWords,
) : ViewModel<OpenBookState>(OpenBookState(), dispatcher) {
    private val own = drafts.ofRoom(store)
    private var itemId: String? = null

    /** The reader who pulled the book out, see [Drafts.owner]. */
    private var owner = drafts.owner

    /** See [OpenBookState.rubbingId]. Each action except the second [rubOut] ends it. */
    private var rubbingId: String? = null

    override fun onFirstSubscribe() {
        // The book closes when another device puts it into the crate or gives it away, see [whyGone].
        scope.launch { store.state.collect { show() } }
        scope.launch { drafts.changes.collect { show() } }
    }

    fun pullOut(itemId: String) {
        forgetUntouchedLine(itemId)
        if (itemId !in drafts.savingNotes && drafts.notes[itemId]?.isUntouched == true) drafts.notes -= itemId
        this.itemId = itemId
        owner = drafts.owner
        rubbingId = null
        own.whyClosed = null
        show(problem = null)
    }

    fun putBack() {
        itemId = null
        rubbingId = null
        drafts.status = drafts.status?.takeIf { it.isSaving || it.attempt != null }
        show(problem = null)
    }

    fun dismissProblem() {
        // Below the reason can be an older failure that the user can still try again.
        val isAboutClosing = own.whyClosed != null
        own.whyClosed = null
        if (isAboutClosing && own.bookRetry != null) return show()
        show(problem = null)
    }

    /** Does the failed action again, also for a book that is closed now. Without [OpenBookState.canTryAgain], it does nothing. */
    fun tryAgain() {
        val retry = own.bookRetry ?: return
        show(problem = null)
        retry()
    }

    /**
     * Starts a new line of the library card, or continues the unfinished one.
     *
     * @param date the text at the start of the date field of a new line, for example the date of today
     */
    fun writeEntry(date: String = "") {
        val item = itemOfAction() ?: return refuse()
        if (item.place == ItemPlace.Cart) return refuse(ClientMessages.bookShelfFirst())
        openEntry(ReadKey(item.id, readId = null)) { ReadInput(date = date, startDate = date.takeIf { it.isNotBlank() }) }
    }

    /** Starts to change a line of the library card, or continues the unfinished change. */
    fun editEntry(readId: String) {
        val item = itemOfAction() ?: return refuse()
        if (isUnsaved(readId)) return refuse(ClientMessages.itemStillSaving())
        val read = item.reads.find { it.id == readId } ?: return refuse()
        openEntry(ReadKey(item.id, readId)) { ReadInput(read, writeDate) }
    }

    /**
     * Starts the line "Not finished" with the rating and the review of a book without a read, or continues the unfinished change. Then
     * [stampRating], [typeReview], [saveEntry], and [cancelEntry] are about this line.
     */
    fun writeOpinion() {
        val item = itemOfAction() ?: return refuse()
        if (item.place == ItemPlace.Cart) return refuse(ClientMessages.bookShelfFirst())
        openEntry(opinionKey(item.id)) { item.opinion?.let(::ReadInput) ?: ReadInput(startDate = "") }
    }

    private fun openEntry(key: ReadKey, create: () -> ReadInput) {
        val open = drafts.openReads[key.itemId]
        if (open != null && open in drafts.savingReads) return refuse(ClientMessages.itemStillSaving())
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
            is Validation.Invalid -> refuse(rating.toMessage())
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
     * rating and a review is crossed out as with [crossOutOpinion].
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
            if (isCurrent && opinion == item?.opinion) return cancelEntry()
            if (opinion == null && item?.opinion != null) return crossOutOpinion()
        }
        if (isCurrent && key.readId != null && item?.savedLine(key) == request) return cancelEntry()
        sendEntry(key, request)
    }

    private fun sendEntry(key: ReadKey, request: ReadRequest) {
        // The user wants this line now, so it stays also when the save fails.
        drafts.reads[key] = drafts.reads.getValue(key).copy(startDate = null)
        drafts.savingReads += key
        show(problem = null)
        drafts.scope.launch {
            val problem = saveRead(key, request)
            drafts.savingReads -= key
            // Also when the book is closed now: the line isn't on the card, and the user must know it.
            finish(problem) { sendEntryAgain(key) }
        }
    }

    /** Saves the text of now: the user can have changed it after the failure. */
    private fun sendEntryAgain(failed: ReadKey) {
        // The first try can have turned a new line into a change of a saved one.
        val key = failed.takeIf { it in drafts.reads } ?: drafts.openReads[failed.itemId] ?: return
        if (key in drafts.savingReads) return
        val input = drafts.reads.getValue(key)
        val request = input.toRequest(dateOrder)
        if (request != null) return sendEntry(key, request)
        drafts.reads[key] = input.copy(showsDateProblem = true)
        show()
    }

    private suspend fun saveRead(key: ReadKey, request: ReadRequest): Problem? {
        if (key.isOpinion) return saveOpinion(key, request)
        val input = drafts.reads.getValue(key)
        if (input.attempt != null) {
            store.load()
            // Another reader can have signed in, and this work belongs to the last one.
            currentCoroutineContext().ensureActive()
            val library = store.state.value.current ?: return Problem(ProblemKind.UNCONFIRMED, ClientMessages.problemUnconfirmed())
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
        val input = drafts.reads.getValue(key)
        val problem = store.save(
            preview = { it.withChangedRead(readId, request) },
            send = { library ->
                val saved = library.item(key.itemId)?.savedLine(key)
                updateRead(readId, UpdateReadRequest(request, shown = input.shown(saved) ?: ReadRequest()))
            },
            isSaved = { it.item(key.itemId)?.savedLine(key) == request },
        )
        if (problem == null) forget(key)
        else drafts.reads[key] = input.copy(unconfirmed = request.takeIf { problem.kind == ProblemKind.UNCONFIRMED } ?: input.unconfirmed)
        return problem
    }

    /** A second try is safe after an unknown result, because the request sets the one opinion of the book. */
    private suspend fun saveOpinion(key: ReadKey, request: ReadRequest): Problem? {
        val opinion = request.toOpinion()
        val input = drafts.reads.getValue(key)
        val problem = store.save(
            preview = { it.withOpinion(key.itemId, opinion) },
            send = { library ->
                val shown = input.shown(library.item(key.itemId)?.savedLine(key))?.toOpinion()
                setOpinion(key.itemId, OpinionRequest(opinion?.ratingQuarters, opinion?.review, shown))
            },
            isSaved = { library -> library.item(key.itemId)?.let { it.opinion == opinion } == true },
        )
        if (problem == null) forget(key)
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

    /** Crosses out a line of the library card. The line stays on the card until the user rubs it out. */
    fun crossOut(readId: String) {
        val item = itemOfAction() ?: return refuse()
        val key = ReadKey(item.id, readId)
        if (isUnsaved(readId) || key in drafts.savingReads) return refuse(ClientMessages.itemStillSaving())
        if (item.reads.none { it.id == readId }) return refuse()
        forget(key)
        show(problem = null)
        change({ it.withCrossedOutRead(readId) }, { crossOutRead(readId) }) { it.itemWithRead(readId) == null }
    }

    /** Crosses out the line "Not finished". See [crossOut]. */
    fun crossOutOpinion() {
        val item = itemOfAction() ?: return refuse()
        val key = opinionKey(item.id)
        if (key in drafts.savingReads) return refuse(ClientMessages.itemStillSaving())
        if (item.opinion == null) return refuse()
        forget(key)
        show(problem = null)
        change({ it.withOpinion(item.id, null) }, { setOpinion(item.id, OpinionRequest()) }) { it.item(item.id)?.opinion == null }
    }

    /** Crosses out the private notes. An open note stays open, and the user can write the next text. See [crossOut]. */
    fun crossOutNotes() {
        val item = itemOfAction() ?: return refuse()
        if (item.id in drafts.savingNotes) return refuse(ClientMessages.itemStillSaving())
        if (item.privateNotes == null) return refuse()
        if (item.id in drafts.notes) drafts.notes[item.id] = NotesInput("")
        eraseNotes(item.id)
    }

    private fun eraseNotes(itemId: String) {
        show(problem = null)
        change({ it.withPrivateNotes(itemId, null) }, { setPrivateNotes(itemId, PrivateNotesRequest(text = null)) }) {
            it.item(itemId)?.privateNotes == null
        }
    }

    /**
     * Writes a crossed-out line again. A line "Not finished" or private notes that the book has now become a crossed-out line. An open note then
     * has the old text. When the user wrote another text in it, this text is saved first.
     */
    fun writeAgain(lineId: String) {
        val item = itemOfAction() ?: return refuse()
        val line = lineOf(item, lineId) ?: return
        if (line.kind == CrossedOutKind.NOTES) return writeNotesAgain(item.id, line)
        if (item.place == ItemPlace.Cart) return refuse(ClientMessages.bookShelfFirst())
        if (line.kind == CrossedOutKind.OPINION) {
            val key = opinionKey(item.id)
            if (key in drafts.savingReads) return refuse(ClientMessages.itemStillSaving())
            // Its form would show another text than the card.
            if (drafts.reads[key]?.isUnchanged == true) forget(key)
        }
        show(problem = null)
        change({ it.withRestoredLine(lineId) }, { restoreLine(lineId) }) { it.itemWithLine(lineId) == null }
    }

    private fun writeNotesAgain(itemId: String, line: CrossedOutLine) {
        if (itemId in drafts.savingNotes) return refuse(ClientMessages.itemStillSaving())
        val open = drafts.notes[itemId]
        // The open note already shows the problem of a text that isn't valid.
        val written = if (open == null || open.isUntouched) null else open.validText ?: return
        val restored = NotesInput(line.text.orEmpty())
        if (open != null) drafts.notes[itemId] = restored
        show(problem = null)
        drafts.scope.launch {
            var lost: NotesInput? = null
            var problem = if (written == null) null else sendNotes(itemId, checkNotNull(open), written)
            if (problem != null) lost = open?.copy(unconfirmed = written.takeIf { problem.kind == ProblemKind.UNCONFIRMED })
            else problem = store.saveAgain({ it.withRestoredLine(line.id) }, { restoreLine(line.id) }) { it.itemWithLine(line.id) == null }
            if (problem == null) return@launch
            // The user can have changed the text since then.
            if (drafts.notes[itemId] == restored) {
                drafts.notes[itemId] = lost ?: NotesInput(store.state.value.library?.item(itemId)?.privateNotes.orEmpty())
            }
            finish(problem) { writeNotesAgain(itemId, line) }
        }
    }

    /**
     * Deletes a crossed-out line for good. The first call only starts it, and [OpenBookState.rubbingId] has the line then. The second call for the same
     * line deletes it. Each other action between the two ends it.
     */
    fun rubOut(lineId: String) {
        val isSecond = rubbingId == lineId
        val item = itemOfAction() ?: return refuse()
        lineOf(item, lineId) ?: return
        if (!isSecond) rubbingId = lineId
        show(problem = null)
        if (isSecond) change({ it.withoutLine(lineId) }, { rubOutLine(lineId) }) { it.itemWithLine(lineId) == null }
    }

    /** The crossed-out line stays, after the first call of [rubOut]. */
    fun leaveLine() {
        rubbingId = null
        show()
    }

    /** Returns the crossed-out line, or shows the reason why the user can't use it. */
    private fun lineOf(item: LibraryItem, lineId: String): CrossedOutLine? {
        val line = item.crossedOut.find { it.id == lineId }
        if (line == null) refuse() else if (isUnsaved(lineId)) refuse(ClientMessages.itemStillSaving()) else return line
        return null
    }

    /** Starts to change the private notes of the book, or continues the unfinished change. */
    fun openNotes() {
        val item = itemOfAction() ?: return refuse()
        if (item.id in drafts.savingNotes) return refuse(ClientMessages.itemStillSaving())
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
     * Saves the private notes. When the server rejects the text, it stays open. A blank text crosses the notes out as [crossOutNotes] does. For a
     * text without a change, see [saveEntry].
     */
    fun saveNotes() {
        val itemId = editableNotes() ?: return
        // The draft already shows the problem of a text that isn't valid.
        val input = drafts.notes.getValue(itemId)
        val text = input.validText ?: return
        val saved = openItem()?.privateNotes
        if (store.state.value.current != null && text == saved.orEmpty()) return cancelNotes()
        if (text.isEmpty() && saved != null) {
            drafts.notes -= itemId
            return eraseNotes(itemId)
        }
        sendNotes(itemId, text)
    }

    private fun sendNotes(itemId: String, text: String) {
        drafts.savingNotes += itemId
        show(problem = null)
        drafts.scope.launch {
            val problem = saveNotes(itemId, text)
            drafts.savingNotes -= itemId
            finish(problem) {
                // The user can have changed the text after the failure.
                val now = drafts.notes[itemId]?.validText
                if (now != null && itemId !in drafts.savingNotes) sendNotes(itemId, now)
            }
        }
    }

    private suspend fun saveNotes(itemId: String, text: String): Problem? {
        val input = drafts.notes.getValue(itemId)
        val problem = sendNotes(itemId, input, text)
        if (problem == null) drafts.notes -= itemId
        else drafts.notes[itemId] = input.copy(unconfirmed = text.takeIf { problem.kind == ProblemKind.UNCONFIRMED })
        return problem
    }

    /** A second try is safe after an unknown result, because the request sets the one text of the book. */
    private suspend fun sendNotes(itemId: String, input: NotesInput, text: String): Problem? = store.save(
        preview = { it.withPrivateNotes(itemId, text.ifEmpty { null }) },
        send = { library -> setPrivateNotes(itemId, PrivateNotesRequest(text, shown = input.shown(library.item(itemId)?.privateNotes))) },
        isSaved = { library -> library.item(itemId)?.let { it.privateNotes.orEmpty() == text } == true },
    )

    fun setStatus(status: StatusRef) {
        val item = itemOfAction() ?: return refuse()
        if (item.place == ItemPlace.Cart) return refuse(ClientMessages.bookShelfFirst())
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
        val item = itemOfAction() ?: return refuse()
        if (item.format == format) return
        show(problem = null)
        change({ it.withFormat(item.id, format) }, { setFormat(item.id, format) }) { it.item(item.id)?.format == format }
    }

    /**
     * Hides the book from all friends, or shows it again. It works for a book on the cart too.
     */
    fun setHidden(isHidden: Boolean) {
        val item = itemOfAction() ?: return refuse()
        if (item.hidden == isHidden) return
        show(problem = null)
        change({ it.withHidden(item.id, isHidden) }, { sharing.setHidden(item.id, isHidden) }) { it.item(item.id)?.hidden == isHidden }
    }

    /** Starts a new status. After [saveStatus], the open book has it. */
    fun writeStatus() {
        val library = library() ?: return refuse()
        val item = itemOfAction() ?: return refuse()
        if (library.hasStatusLimit()) return refuse(ClientMessages.bookStatusLimit(LibraryLimits.MAX_CUSTOM_STATUSES))
        if (drafts.status?.isSaving == true) return refuse(ClientMessages.itemStillSaving())
        drafts.status = StatusInput(item.id, statusId = null, name = "", color = library.freeStatusColor())
        show(problem = null)
    }

    /** Starts to change the name or the color of a status of the user. */
    fun editStatus(statusId: String) {
        val item = itemOfAction() ?: return refuse()
        val status = library()?.customStatuses?.find { it.id == statusId } ?: return refuse()
        if (drafts.status?.isSaving == true) return refuse(ClientMessages.itemStillSaving())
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
        sendStatus(input, request)
    }

    private fun sendStatus(input: StatusInput, request: CustomStatusRequest) {
        drafts.status = input.copy(isSaving = true)
        show(problem = null)
        drafts.scope.launch {
            val problem = saveStatus(input, request)
            if (problem == null) drafts.status = null
            finish(problem) {
                val now = drafts.status?.takeIf { !it.isSaving }
                val again = now?.toRequest()
                if (again != null) sendStatus(now, again)
            }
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
                return Problem(ProblemKind.UNCONFIRMED, ClientMessages.problemUnconfirmed())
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
    fun removeStatus(statusId: String, replacement: BuiltInStatus = BuiltInStatus.NOT_STARTED) {
        rubbingId = null
        if (library()?.customStatuses?.any { it.id == statusId } != true) return refuse()
        val input = drafts.status
        if (input?.statusId == statusId) {
            if (input.isSaving) return refuse(ClientMessages.itemStillSaving())
            drafts.status = null
        }
        show(problem = null)
        change(
            preview = { it.withoutCustomStatus(statusId, replacement) },
            send = { current -> deleteCustomStatus(statusId, replacement, current.cutStatuses.map { it.id }) },
            isSaved = { current -> current.customStatuses.none { it.id == statusId } },
        )
    }

    private fun library(): Library? = store.state.value.library

    private fun openItem(): LibraryItem? = itemId?.let { library()?.item(it) }

    /** The open book for an action of the user, which ends an unfinished [rubOut]. */
    private fun itemOfAction(): LibraryItem? {
        rubbingId = null
        return openItem()
    }

    /** Shows the reason why an action isn't possible. */
    private fun refuse(
        reason: Message = when {
            library() == null -> ClientMessages.problemSignedOut()
            openItem() == null -> ClientMessages.bookNotOpen()
            else -> ClientMessages.problemChangedElsewhere()
        },
    ) {
        val kind = if (reason == ClientMessages.problemChangedElsewhere()) ProblemKind.NOT_FOUND else ProblemKind.REJECTED
        show(Problem(kind, reason))
    }

    /** Returns the line that the user writes, or shows the reason why the user can't change it. */
    private fun editableKey(): ReadKey? {
        val item = itemOfAction()
        val key = item?.let { drafts.openReads[it.id] }
        when (key) {
            null -> if (item == null) refuse() else refuse(ClientMessages.itemNoLine())
            in drafts.savingReads -> refuse(ClientMessages.itemStillSaving())
            else -> return key
        }
        return null
    }

    /** Returns the ID of the book with the private notes that the user writes, or shows the reason why the user can't change them. */
    private fun editableNotes(): String? {
        val item = itemOfAction()
        when {
            item == null -> refuse()
            item.id !in drafts.notes -> refuse(ClientMessages.itemNoNotes())
            item.id in drafts.savingNotes -> refuse(ClientMessages.itemStillSaving())
            else -> return item.id
        }
        return null
    }

    private fun editableStatus(): StatusInput? {
        val input = drafts.status
        val item = itemOfAction()
        when {
            input == null -> if (item == null) refuse() else refuse(ClientMessages.itemNoStatus())
            input.isSaving -> refuse(ClientMessages.itemStillSaving())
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
        isRetry: Boolean = false,
        isSaved: (Library) -> Boolean,
    ) {
        drafts.scope.launch {
            val problem = if (isRetry) store.saveAgain(preview, send, isSaved) else store.save(preview, send, isSaved)
            if (problem != null) finish(problem) { change(preview, send, isRetry = true, isSaved) }
        }
    }

    /** Ends work that can be older than the view model that shows its result. @param retry does the work again when it can work later */
    private fun finish(problem: Problem?, retry: () -> Unit) {
        own.bookProblem = problem
        if (problem?.canPass == true) own.bookRetry = retry
        show()
        drafts.touch()
    }

    /** Computes the state from the library and the drafts. */
    private fun show(problem: Problem? = own.bookProblem) {
        own.bookProblem = problem
        store.state.value.current?.let(::settle)
        val library = library()
        val item = openItem()
        if (item == null) {
            if (library != null) whyGone(library)?.let { own.whyClosed = it }
            itemId = null
        }
        if (item?.crossedOut?.any { it.id == rubbingId } != true) rubbingId = null
        if (item != null) keepRemovedEntry(item)
        val key = item?.let { drafts.openReads[it.id] }
        mutableState.value = OpenBookState(
            book = item?.let { library?.bookFace(it.id, shape) },
            entry = key?.let { drafts.reads.getValue(it).toDraft(it, isSaving = it in drafts.savingReads, dateOrder, writeDate) },
            offersOpinion = item != null && item.place != ItemPlace.Cart && item.reads.isEmpty() && item.opinion == null,
            privateNotes = item?.privateNotes,
            crossedOutNotes = item?.crossedOutNotes.orEmpty(),
            rubbingId = rubbingId,
            notesDraft = item?.let { drafts.notes[it.id]?.toDraft(isSaving = it.id in drafts.savingNotes) },
            statuses = library?.takeIf { item != null }?.statusPicker(item, drafts.status) ?: StatusPicker(),
            shelfOnlyReason = if (item?.place == ItemPlace.Cart) ClientMessages.bookShelfFirst() else null,
            problem = own.bookProblem,
            canTryAgain = own.bookRetry != null,
            whyClosed = own.whyClosed,
        )
    }

    /** The reason why the open book isn't in the new [library], or `null` without an open book and for the library of another reader. */
    private fun whyGone(library: Library): Message? {
        val gone = itemId?.takeIf { owner == drafts.owner } ?: return null
        val hasText = drafts.openReads[gone]?.let { drafts.reads[it] }?.isUntouched == false || drafts.notes[gone]?.isUntouched == false
        return when {
            library.cratedBook(gone) == null -> ClientMessages.bookGivenAwayElsewhere()
            hasText -> ClientMessages.bookCratedWithText()
            else -> ClientMessages.bookCratedElsewhere()
        }
    }

    /** Ends the drafts with an unknown result when the loaded library has them. */
    private fun settle(library: Library) {
        for ((key, input) in drafts.reads.toMap()) {
            val attempt = input.attempt ?: continue
            if (key in drafts.savingReads) continue
            if (key.isOpinion) {
                if (library.item(key.itemId)?.opinion != attempt.request.toOpinion()) continue
                if (input.toRequest(dateOrder) == attempt.request) forget(key)
                else drafts.reads[key] = input.copy(attempt = null, start = attempt.request)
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
            if (input.validText == input.unconfirmed) drafts.notes -= itemId
            else drafts.notes[itemId] = input.copy(startText = input.unconfirmed, unconfirmed = null)
            confirm()
        }
        val status = drafts.status?.takeIf { !it.isSaving } ?: return
        val savedId = status.attempt?.let(library::findStatus) ?: return
        drafts.status = if (status.toRequest() == status.attempt.request) null else status.copy(statusId = savedId, attempt = null)
        confirm()
        setStatusOf(status.itemId, StatusRef.Custom(savedId))
    }

    private fun confirm() {
        if (own.bookProblem?.kind == ProblemKind.UNCONFIRMED) own.bookProblem = null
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
        own.bookProblem = Problem(ProblemKind.NOT_FOUND, ClientMessages.bookLineRemoved())
    }
}

/** The values that the library has for the line of [key], or `null`. */
private fun LibraryItem.savedLine(key: ReadKey): ReadRequest? =
    if (key.isOpinion) opinion?.toRequest() else reads.find { it.id == key.readId }?.toRequest()

private fun opinionKey(itemId: String) = ReadKey(itemId, readId = null, isOpinion = true)

private fun Library.findRead(itemId: String, attempt: Attempt<ReadRequest>): String? =
    item(itemId)?.reads?.find { it.id !in attempt.oldIds && !isUnsaved(it.id) && it.matches(attempt.request) }?.id

private fun Library.findStatus(attempt: Attempt<CustomStatusRequest>): String? =
    customStatuses.find { it.id !in attempt.oldIds && it.matches(attempt.request) }?.id
