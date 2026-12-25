package io.github.mr3zee.artlibrary.client.items

import io.github.mr3zee.artlibrary.api.library.CrossedOutKind
import io.github.mr3zee.artlibrary.api.library.CrossedOutLine
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.FinishOpinionRequest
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
import io.github.mr3zee.artlibrary.client.MessageProblem
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.canPass
import io.github.mr3zee.artlibrary.client.friends.SharingApi
import io.github.mr3zee.artlibrary.client.library.EndedOpinion
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.library.NotesInput
import io.github.mr3zee.artlibrary.client.library.ReadInput
import io.github.mr3zee.artlibrary.client.library.ReadKey
import io.github.mr3zee.artlibrary.client.library.StatusInput
import io.github.mr3zee.artlibrary.client.library.cratedBook
import io.github.mr3zee.artlibrary.client.library.freeStatusColor
import io.github.mr3zee.artlibrary.client.library.hasStatusLimit
import io.github.mr3zee.artlibrary.client.library.isUnsaved
import io.github.mr3zee.artlibrary.client.library.item
import io.github.mr3zee.artlibrary.client.library.itemWithLine
import io.github.mr3zee.artlibrary.client.library.itemWithRead
import io.github.mr3zee.artlibrary.client.library.matches
import io.github.mr3zee.artlibrary.client.library.onCard
import io.github.mr3zee.artlibrary.client.library.opinionOf
import io.github.mr3zee.artlibrary.client.library.privateNotesOf
import io.github.mr3zee.artlibrary.client.library.readsOf
import io.github.mr3zee.artlibrary.client.library.toOpinion
import io.github.mr3zee.artlibrary.client.library.toRequest
import io.github.mr3zee.artlibrary.client.library.trySave
import io.github.mr3zee.artlibrary.client.library.withChangedRead
import io.github.mr3zee.artlibrary.client.library.withCrossedOutRead
import io.github.mr3zee.artlibrary.client.library.withCustomStatus
import io.github.mr3zee.artlibrary.client.library.withFinishedOpinion
import io.github.mr3zee.artlibrary.client.library.withHidden
import io.github.mr3zee.artlibrary.client.library.withNewRead
import io.github.mr3zee.artlibrary.client.library.withOpinion
import io.github.mr3zee.artlibrary.client.library.withPrivateNotes
import io.github.mr3zee.artlibrary.client.library.withRestoredLine
import io.github.mr3zee.artlibrary.client.library.withStatus
import io.github.mr3zee.artlibrary.client.library.withoutCustomStatus
import io.github.mr3zee.artlibrary.client.library.withoutLine
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.ItemFact
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.builtInStatusesOf
import io.github.mr3zee.artlibrary.domain.toWords
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch

/**
 * The film, the series, or the game that the user took out of the room: its cards, its status, and what only its kind has.
 *
 * The cards have the rules of the card of a book, see `OpenBookViewModel`: an unfinished line stays when the user puts the item back, and nothing
 * goes away with one action. Each action for a line, the opinion, or the private notes is about the open card. A series has a card for each season.
 *
 * Each text is a [Message] of the catalog, with the words of the [kind].
 *
 * @param store the room of this kind
 * @param sharing hides the item from the friends
 * @param dateOrder the order of the region of the user, for a date such as `3/4/2015`
 * @param writeDate the text of a date in the region of the user. `parseTypedDate` can read it.
 */
abstract class OpenItemViewModel<Parts : Any> internal constructor(
    val kind: ItemKind,
    internal val store: LibraryStore,
    internal val drafts: Drafts,
    private val dateOrder: DateOrder,
    private val sharing: SharingApi,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val writeDate: (PartialDate) -> String = PartialDate::toWords,
) : ViewModel<OpenItemState<Parts>>(OpenItemState(), dispatcher) {
    private var itemId: String? = null

    /** The user who took the item out, see [Drafts.owner]. */
    private var owner = drafts.owner

    /** The season of the open card, or `null` for the card of the item. */
    internal var openSeason: Int? = null

    /** See [ItemCard.rubbingId]. Each action except the second [rubOut] ends it. */
    private var rubbingId: String? = null

    internal val cards: CardDrafts get() = drafts.cardsOf(store)

    /** What only this kind shows. */
    internal abstract fun partsOf(library: Library, item: LibraryItem): Parts

    /** The card offers to write a line with the date of today. */
    internal open fun offersFinish(library: Library, item: LibraryItem, card: CardKey): Boolean = item.opinionOf(card.season) != null

    override fun onFirstSubscribe() {
        // The card closes when another device puts the item into the crate or gives it away, see [whyGone].
        scope.launch { store.state.collect { show() } }
        scope.launch { drafts.changes.collect { show() } }
    }

    fun pullOut(itemId: String) {
        this.itemId = itemId
        owner = drafts.owner
        cards.whyClosed = null
        openCard(season = null)
    }

    fun putBack() {
        itemId = null
        openSeason = null
        rubbingId = null
        cards.status = cards.status?.takeIf { it.isSaving || it.attempt != null }
        show(problem = null)
    }

    internal fun openCard(season: Int?) {
        openSeason = season
        rubbingId = null
        val card = CardKey(itemId ?: return, season)
        val key = cards.openLines[card]
        if (key != null && key !in cards.savingLines && cards.lines.getValue(key).isUntouched) cards.forget(key)
        if (card !in cards.savingNotes && cards.notes[card]?.isUntouched == true) cards.notes -= card
        show(problem = null)
    }

    fun dismissProblem() {
        // Below the reason can be an older failure that the user can still try again.
        val isAboutClosing = cards.whyClosed != null
        cards.whyClosed = null
        if (isAboutClosing && cards.retry != null) return show()
        show(problem = null)
    }

    /** Does the failed action again, also for an item that is back in the room. Without [OpenItemState.canTryAgain], it does nothing. */
    fun tryAgain() {
        val retry = cards.retry ?: return
        show(problem = null)
        retry()
    }

    // The lines and the opinion.

    /**
     * Starts a new line of the open card, or continues the unfinished one.
     *
     * @param date the text at the start of the date field of a new line, for example the date of today
     */
    fun writeEntry(date: String = "") {
        val card = shelfCard() ?: return
        openEntry(newLine(card)) { ReadInput(date = date, startDate = date.takeIf { it.isNotBlank() }) }
    }

    /** Starts to change a line of the open card, or continues the unfinished change. */
    fun editEntry(lineId: String) {
        val card = cardOfAction() ?: return refuse()
        if (isUnsaved(lineId)) return refuse(ClientMessages.itemStillSaving())
        val read = openItem()?.readsOf(card.season)?.find { it.id == lineId } ?: return refuse()
        openEntry(newLine(card).copy(readId = lineId)) { ReadInput(read, writeDate) }
    }

    /** Starts the line without an end, or continues the unfinished change: the rating and the review of something that the user didn't finish. */
    fun writeOpinion() {
        val card = shelfCard() ?: return
        openEntry(opinionLine(card)) { openItem()?.opinionOf(card.season)?.let(::ReadInput) ?: ReadInput(startDate = "") }
    }

    private fun openEntry(key: ReadKey, create: () -> ReadInput) {
        val open = cards.openLines[key.card]
        if (open != null && open in cards.savingLines) return refuse(ClientMessages.itemStillSaving())
        if (cards.lines[key]?.isUntouched != false) cards.lines[key] = create()
        cards.openLines[key.card] = key
        show(problem = null)
    }

    fun typeDate(text: String) {
        // The opinion has no date.
        if (openLine()?.isOpinion == true) return
        changeEntry { it.copy(date = text) }
    }

    /** The user left a field, so the state can show a problem with the date and with the time. */
    fun finishField() {
        // A field also loses the focus when the line closes after a save.
        val key = openLine() ?: return
        if (key !in cards.savingLines) changeEntry { it.copy(showsDateProblem = it.date.isNotBlank() || it.time.isNotBlank()) }
    }

    /** @param quarters 4 to 40: the rating times 4, or `null` to remove the stamp */
    fun stampRating(quarters: Int?) {
        val rating = quarters?.let { Rating.ofQuarters(it).valueOrNull() ?: return refuse(ClientMessages.itemRatingRange()) }
        changeEntry { it.copy(rating = rating) }
    }

    fun typeReview(text: String) {
        changeEntry { it.copy(review = text) }
    }

    /** @param venue where the user watched it. `null` removes the place. */
    internal fun setVenue(venue: Venue?) = changeFact(ItemFact.VENUE) { it.copy(venue = venue) }

    internal fun setExtent(extent: PlayExtent?) = changeFact(ItemFact.EXTENT) { it.copy(extent = extent) }

    internal fun setTime(text: String) = changeFact(ItemFact.MINUTES) { it.copy(time = text) }

    private fun changeFact(fact: ItemFact, change: (ReadInput) -> ReadInput) {
        check(fact.isOf(kind))
        // The opinion has no facts.
        if (openLine()?.isOpinion != true) changeEntry(change)
    }

    /** Forgets the line that the user writes. */
    fun cancelEntry() {
        val key = editableLine() ?: return
        cards.forget(key)
        show(problem = null)
    }

    /**
     * Saves the line. When a value isn't valid or the server refuses the line, the line stays open. An opinion without a rating and a review is
     * crossed out as with [crossOutOpinion]. Without a change, nothing is sent.
     */
    fun saveEntry() {
        val key = editableLine() ?: return
        val request = cards.lines.getValue(key).toRequest(dateOrder)
        if (request == null) {
            changeEntry { it.copy(showsDateProblem = true) }
            return
        }
        val saved = openItem()?.savedLine(key)
        // After an unknown result, the server can have other values.
        val isCurrent = store.state.value.current != null
        if (key.isOpinion) {
            if (isCurrent && request.toOpinion() == saved?.toOpinion()) return cancelEntry()
            if (request.toOpinion() == null && saved != null) return crossOutOpinion()
        }
        if (isCurrent && key.readId != null && saved == request) return cancelEntry()
        sendEntry(key, request)
    }

    private fun sendEntry(key: ReadKey, request: ReadRequest) {
        // The user wants this line now, so it stays also when the save fails.
        cards.lines[key] = cards.lines.getValue(key).copy(startDate = null)
        cards.savingLines += key
        show(problem = null)
        drafts.scope.launch {
            val problem = saveLine(key, request)
            cards.savingLines -= key
            // Also when the item is back in the room: the line isn't on the card, and the user must know it.
            finish(problem) { sendEntryAgain(key) }
        }
    }

    /** Saves the text of now: the user can have changed it after the failure. */
    private fun sendEntryAgain(failed: ReadKey) {
        // The first try can have turned a new line into a change of a saved one.
        val key = failed.takeIf { it in cards.lines } ?: cards.openLines[failed.card] ?: return
        if (key in cards.savingLines) return
        val input = cards.lines.getValue(key)
        val request = input.toRequest(dateOrder)
        if (request != null) return sendEntry(key, request)
        cards.lines[key] = input.copy(showsDateProblem = true)
        show()
    }

    /**
     * Writes a line with a date, and the opinion of the card becomes this line. So nothing is left of the opinion, also no crossed-out line. A change
     * of the opinion that isn't saved goes into the line too. When the save fails, the line stays open for [saveEntry].
     *
     * @param date the text of the date of today in the region of the user
     */
    fun finishToday(date: String) {
        val card = shelfCard() ?: return
        val key = newLine(card)
        val opinionKey = opinionLine(card)
        if (key in cards.savingLines || opinionKey in cards.savingLines) return refuse(ClientMessages.itemStillSaving())
        val open = cards.lines[key]
        if (open?.ended == null) {
            if (open?.isUntouched == false) return refuse(ClientMessages.itemOpenLine())
            val opinion = openItem()?.opinionOf(card.season)
            val written = cards.lines[opinionKey] ?: opinion?.let(::ReadInput) ?: ReadInput()
            cards.forget(opinionKey)
            cards.lines[key] = ReadInput(date = date, rating = written.rating, review = written.review, ended = EndedOpinion(opinion))
        }
        cards.openLines[card] = key
        saveEntry()
    }

    private suspend fun saveLine(key: ReadKey, request: ReadRequest): MessageProblem? {
        if (key.isOpinion) return saveOpinion(key, request)
        val input = cards.lines.getValue(key)
        if (input.attempt != null) {
            val library = libraryAfterUnknown() ?: return unconfirmed()
            val savedId = library.findLine(key, input.attempt)
            if (savedId != null) {
                if (input.attempt.request == request) {
                    cards.forget(key)
                    return null
                }
                val changed = turnIntoChange(key, savedId)
                cards.savingLines += changed
                return saveChangedLine(changed, request).also { cards.savingLines -= changed }
            }
        }
        return if (key.readId != null) saveChangedLine(key, request) else saveNewLine(key, request)
    }

    private suspend fun saveNewLine(key: ReadKey, request: ReadRequest): MessageProblem? {
        val ended = cards.lines.getValue(key).ended
        var attempt = Attempt(request, oldIds = emptySet())
        val problem = trySave(
            preview = { library ->
                library.onCard(key.itemId, key.season) {
                    if (ended == null) it.withNewRead(key.itemId, request) else it.withFinishedOpinion(key.itemId, request)
                }
            },
            send = { library ->
                attempt = Attempt(request, library.item(key.itemId)?.reads.orEmpty().map { it.id }.toSet())
                if (ended == null) addRead(key.itemId, request, key.season).change
                else finishOpinion(key.itemId, FinishOpinionRequest(request, shown = ended.opinion), key.season).change
            },
            isSaved = { it.findLine(key, attempt) != null },
        )
        if (problem == null) {
            cards.forget(key)
            if (cards.lastPunched == key.card) cards.lastPunched = null
        } else cards.lines[key] = cards.lines.getValue(key).copy(attempt = attempt.takeIf { problem.kind == ProblemKind.UNCONFIRMED })
        return problem
    }

    private suspend fun saveChangedLine(key: ReadKey, request: ReadRequest): MessageProblem? {
        val lineId = checkNotNull(key.readId)
        val input = cards.lines.getValue(key)
        val problem = trySave(
            preview = { library -> library.onCard(key.itemId, key.season) { it.withChangedRead(lineId, request) } },
            send = { library ->
                val saved = library.item(key.itemId)?.savedLine(key)
                updateRead(lineId, UpdateReadRequest(request, shown = input.shown(saved) ?: ReadRequest()))
            },
            isSaved = { it.item(key.itemId)?.savedLine(key) == request },
        )
        if (problem == null) cards.forget(key)
        else cards.lines[key] = input.copy(unconfirmed = request.takeIf { problem.kind == ProblemKind.UNCONFIRMED } ?: input.unconfirmed)
        return problem
    }

    /** A second try is safe after an unknown result, because the request sets the one opinion of the card. */
    private suspend fun saveOpinion(key: ReadKey, request: ReadRequest): MessageProblem? {
        val opinion = request.toOpinion()
        val input = cards.lines.getValue(key)
        val problem = trySave(
            preview = { library -> library.onCard(key.itemId, key.season) { it.withOpinion(key.itemId, opinion) } },
            send = { library ->
                val shown = input.shown(library.item(key.itemId)?.savedLine(key))?.toOpinion()
                setOpinion(key.itemId, OpinionRequest(opinion?.ratingQuarters, opinion?.review, shown), key.season)
            },
            isSaved = { library -> library.item(key.itemId)?.let { it.opinionOf(key.season) == opinion } == true },
        )
        if (problem == null) cards.forget(key)
        else cards.lines[key] = input.copy(attempt = Attempt(request, oldIds = emptySet()).takeIf { problem.kind == ProblemKind.UNCONFIRMED })
        return problem
    }

    /** The server saved an earlier text of the new line, so the current text is a change of this line. */
    private fun turnIntoChange(key: ReadKey, lineId: String): ReadKey {
        val change = key.copy(readId = lineId, removedReadId = null)
        val input = cards.lines.getValue(key)
        cards.lines[change] = input.copy(attempt = null, start = input.attempt?.request, ended = null)
        // The user can write another line now.
        val isOpen = cards.openLines[key.card] == key
        cards.forget(key)
        if (isOpen) cards.openLines[key.card] = change
        return change
    }

    // The crossed-out lines.

    /** Crosses out a line. It stays on the card until the user rubs it out. */
    fun crossOut(lineId: String) {
        val card = cardOfAction() ?: return refuse()
        val key = newLine(card).copy(readId = lineId)
        if (isUnsaved(lineId) || key in cards.savingLines) return refuse(ClientMessages.itemStillSaving())
        if (openItem()?.readsOf(card.season)?.none { it.id == lineId } != false) return refuse()
        cards.forget(key)
        show(problem = null)
        changeCard(card, { it.withCrossedOutRead(lineId) }, { crossOutRead(lineId) }) { it.itemWithRead(lineId) == null }
    }

    /** Crosses out the opinion of the card. See [crossOut]. */
    fun crossOutOpinion() {
        val card = cardOfAction() ?: return refuse()
        val key = opinionLine(card)
        if (key in cards.savingLines) return refuse(ClientMessages.itemStillSaving())
        if (openItem()?.opinionOf(card.season) == null) return refuse()
        cards.forget(key)
        show(problem = null)
        changeCard(card, { it.withOpinion(card.itemId, null) }, { setOpinion(card.itemId, OpinionRequest(), card.season) }) {
            it.item(card.itemId)?.opinionOf(card.season) == null
        }
    }

    /** Crosses out the private notes. An open note stays open, and the user can write the next text. See [crossOut]. */
    fun crossOutNotes() {
        val card = cardOfAction() ?: return refuse()
        if (card in cards.savingNotes) return refuse(ClientMessages.itemStillSaving())
        if (openItem()?.privateNotesOf(card.season) == null) return refuse()
        if (card in cards.notes) cards.notes[card] = NotesInput("")
        eraseNotes(card)
    }

    private fun eraseNotes(card: CardKey) {
        show(problem = null)
        changeCard(card, { it.withPrivateNotes(card.itemId, null) }, { setPrivateNotes(card.itemId, PrivateNotesRequest(text = null), card.season) }) {
            it.item(card.itemId)?.privateNotesOf(card.season) == null
        }
    }

    /**
     * Writes a crossed-out line again. An opinion or private notes that the card has now become a crossed-out line. An open note then has the old text.
     * When the user wrote another text in it, this text is saved first.
     */
    fun writeAgain(lineId: String) {
        val card = cardOfAction() ?: return refuse()
        val line = lineOf(card, lineId) ?: return
        if (line.kind == CrossedOutKind.NOTES) return writeNotesAgain(card, line)
        if (openItem()?.place == ItemPlace.Cart) return refuse(shelfFirst(kind))
        if (line.kind == CrossedOutKind.OPINION) {
            val key = opinionLine(card)
            if (key in cards.savingLines) return refuse(ClientMessages.itemStillSaving())
            // Its form would show another text than the card.
            if (cards.lines[key]?.isUnchanged == true) cards.forget(key)
        }
        show(problem = null)
        changeCard(card, { it.withRestoredLine(lineId) }, { restoreLine(lineId) }) { it.itemWithLine(lineId) == null }
    }

    private fun writeNotesAgain(card: CardKey, line: CrossedOutLine) {
        if (card in cards.savingNotes) return refuse(ClientMessages.itemStillSaving())
        val open = cards.notes[card]
        // The open note already shows the problem of a text that isn't valid.
        val written = if (open == null || open.isUntouched) null else open.validText ?: return
        val restored = NotesInput(line.text.orEmpty())
        if (open != null) cards.notes[card] = restored
        show(problem = null)
        drafts.scope.launch {
            var lost: NotesInput? = null
            var problem = if (written == null) null else sendNotes(card, checkNotNull(open), written)
            if (problem != null) lost = open?.copy(unconfirmed = written.takeIf { problem.kind == ProblemKind.UNCONFIRMED })
            else problem = trySave(
                preview = { library -> library.onCard(card.itemId, card.season) { it.withRestoredLine(line.id) } },
                send = { restoreLine(line.id) },
                isRetry = true,
                isSaved = { it.itemWithLine(line.id) == null },
            )
            if (problem == null) return@launch
            // The user can have changed the text since then.
            if (cards.notes[card] == restored) {
                cards.notes[card] = lost ?: NotesInput(store.state.value.library?.item(card.itemId)?.privateNotesOf(card.season).orEmpty())
            }
            finish(problem) { writeNotesAgain(card, line) }
        }
    }

    /** Deletes a crossed-out line for good. The first call only starts it, see [ItemCard.rubbingId]. The second call for the same line deletes it. */
    fun rubOut(lineId: String) {
        val isSecond = rubbingId == lineId
        val card = cardOfAction() ?: return refuse()
        lineOf(card, lineId) ?: return
        if (!isSecond) rubbingId = lineId
        show(problem = null)
        if (isSecond) changeCard(card, { it.withoutLine(lineId) }, { rubOutLine(lineId) }) { it.itemWithLine(lineId) == null }
    }

    /** The crossed-out line stays, after the first call of [rubOut]. */
    fun leaveLine() {
        rubbingId = null
        show()
    }

    /** Returns the crossed-out line, or shows the reason why the user can't use it. */
    private fun lineOf(card: CardKey, lineId: String): CrossedOutLine? {
        val line = openItem()?.crossedOut?.find { it.id == lineId && it.season == card.season }
        if (line == null) refuse() else if (isUnsaved(lineId)) refuse(ClientMessages.itemStillSaving()) else return line
        return null
    }

    // The private notes.

    /** Starts to change the private notes of the card, or continues the unfinished change. */
    fun openNotes() {
        val card = cardOfAction() ?: return refuse()
        if (card in cards.savingNotes) return refuse(ClientMessages.itemStillSaving())
        if (cards.notes[card]?.isUntouched != false) cards.notes[card] = NotesInput(openItem()?.privateNotesOf(card.season).orEmpty())
        show(problem = null)
    }

    fun typeNotes(text: String) {
        val card = editableNotes() ?: return
        cards.notes[card] = cards.notes.getValue(card).copy(text = text)
        show()
    }

    /** Forgets the change of the private notes. */
    fun cancelNotes() {
        val card = editableNotes() ?: return
        cards.notes -= card
        show(problem = null)
    }

    /** Saves the private notes. When the server refuses the text, it stays open. A blank text crosses the notes out as [crossOutNotes] does. */
    fun saveNotes() {
        val card = editableNotes() ?: return
        // The draft already shows the problem of a text that isn't valid.
        val input = cards.notes.getValue(card)
        val text = input.validText ?: return
        val saved = openItem()?.privateNotesOf(card.season)
        if (store.state.value.current != null && text == saved.orEmpty()) return cancelNotes()
        if (text.isEmpty() && saved != null) {
            cards.notes -= card
            return eraseNotes(card)
        }
        sendNotes(card, text)
    }

    private fun sendNotes(card: CardKey, text: String) {
        val input = cards.notes.getValue(card)
        cards.savingNotes += card
        show(problem = null)
        drafts.scope.launch {
            val problem = sendNotes(card, input, text)
            if (problem == null) cards.notes -= card
            else cards.notes[card] = input.copy(unconfirmed = text.takeIf { problem.kind == ProblemKind.UNCONFIRMED })
            cards.savingNotes -= card
            finish(problem) {
                // The user can have changed the text after the failure.
                val now = cards.notes[card]?.validText
                if (now != null && card !in cards.savingNotes) sendNotes(card, now)
            }
        }
    }

    /** A second try is safe after an unknown result, because the request sets the one text of the card. */
    private suspend fun sendNotes(card: CardKey, input: NotesInput, text: String): MessageProblem? = trySave(
        preview = { library -> library.onCard(card.itemId, card.season) { it.withPrivateNotes(card.itemId, text.ifEmpty { null }) } },
        send = { library ->
            val shown = input.shown(library.item(card.itemId)?.privateNotesOf(card.season))
            setPrivateNotes(card.itemId, PrivateNotesRequest(text, shown), card.season)
        },
        isSaved = { library -> library.item(card.itemId)?.let { it.privateNotesOf(card.season).orEmpty() == text } == true },
    )

    // The status, and the friends.

    fun setStatus(status: StatusRef) {
        val item = shelfItem() ?: return
        if (item.status == status) return
        val isKnown = when (status) {
            is StatusRef.BuiltIn -> status.status in builtInStatusesOf(kind)
            is StatusRef.Custom -> library()?.customStatuses?.any { it.id == status.statusId } == true
        }
        if (!isKnown) return refuse()
        show(problem = null)
        setStatusOf(item.id, status)
    }

    private fun setStatusOf(itemId: String, status: StatusRef) {
        change({ it.withStatus(itemId, status) }, { setStatus(itemId, status) }) { it.item(itemId)?.status == status }
    }

    /** Hides the item from all friends, or shows it again. It works for an item on the cart too. */
    fun setHidden(isHidden: Boolean) {
        val item = itemOfAction() ?: return refuse()
        if (item.hidden == isHidden) return
        show(problem = null)
        change({ it.withHidden(item.id, isHidden) }, { sharing.setHidden(item.id, isHidden) }) { it.item(item.id)?.hidden == isHidden }
    }

    /** Starts a new status. After [saveStatus], the open item has it. */
    fun writeStatus() {
        val item = itemOfAction() ?: return refuse()
        val library = library() ?: return refuse()
        if (library.hasStatusLimit()) return refuse(checkNotNull(state.value.statuses.limitReason))
        if (cards.status?.isSaving == true) return refuse(ClientMessages.itemStillSaving())
        cards.status = StatusInput(item.id, statusId = null, name = "", color = library.freeStatusColor())
        show(problem = null)
    }

    /** Starts to change the name or the color of a status of the user. */
    fun editStatus(statusId: String) {
        val item = itemOfAction() ?: return refuse()
        val status = library()?.customStatuses?.find { it.id == statusId } ?: return refuse()
        if (cards.status?.isSaving == true) return refuse(ClientMessages.itemStillSaving())
        cards.status = StatusInput(item.id, status.id, status.name, status.color)
        show(problem = null)
    }

    fun typeStatusName(text: String) = changeStatus { it.copy(name = text) }

    /** @param color `#rrggbb` */
    fun chooseStatusColor(color: String) = changeStatus { it.copy(color = color) }

    fun cancelStatus() {
        if (editableStatus() == null) return
        cards.status = null
        show(problem = null)
    }

    fun saveStatus() {
        val input = editableStatus() ?: return
        val request = input.toRequest()
        if (request == null) return changeStatus { it.copy(showsProblems = true) }
        sendStatus(input, request)
    }

    private fun sendStatus(input: StatusInput, request: CustomStatusRequest) {
        cards.status = input.copy(isSaving = true)
        show(problem = null)
        drafts.scope.launch {
            val problem = saveStatus(input, request)
            if (problem == null) cards.status = null
            finish(problem) {
                val now = cards.status?.takeIf { !it.isSaving }
                val again = now?.toRequest()
                if (again != null) sendStatus(now, again)
            }
        }
    }

    private suspend fun saveStatus(input: StatusInput, request: CustomStatusRequest): MessageProblem? {
        if (input.attempt != null) {
            val library = libraryAfterUnknown()
            if (library == null) {
                cards.status = input
                return unconfirmed()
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
        val problem = trySave(
            // The status has no ID until the server answers, so no item can have it before.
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
        else cards.status = input.copy(attempt = attempt.takeIf { problem.kind == ProblemKind.UNCONFIRMED })
        return problem
    }

    private suspend fun saveChangedStatus(input: StatusInput, statusId: String, request: CustomStatusRequest): MessageProblem? {
        val status = CustomStatus(statusId, request.name, request.color)
        val problem = trySave({ it.withCustomStatus(status) }, { updateCustomStatus(statusId, request) }) { status in it.customStatuses }
        if (problem != null) cards.status = input.copy(statusId = statusId, attempt = null)
        return problem
    }

    /**
     * Removes a status of the user. Its cut ribbon stays with the kept things of the room.
     *
     * @param replacement the new status of the items that have the removed one. It must suit each kind in the room.
     */
    fun removeStatus(statusId: String, replacement: BuiltInStatus = BuiltInStatus.NOT_STARTED) {
        rubbingId = null
        if (library()?.customStatuses?.any { it.id == statusId } != true) return refuse()
        val input = cards.status
        if (input?.statusId == statusId) {
            if (input.isSaving) return refuse(ClientMessages.itemStillSaving())
            cards.status = null
        }
        show(problem = null)
        change(
            preview = { it.withoutCustomStatus(statusId, replacement) },
            send = { current -> deleteCustomStatus(statusId, replacement, current.cutStatuses.map { it.id }) },
            isSaved = { current -> current.customStatuses.none { it.id == statusId } },
        )
    }

    // The parts that the kinds share.

    internal fun library(): Library? = store.state.value.library

    internal fun openItem(): LibraryItem? = itemId?.let { library()?.item(it) }?.takeIf { it.kind == kind }

    /** The open item for an action of the user, which ends an unfinished [rubOut]. */
    internal fun itemOfAction(): LibraryItem? {
        rubbingId = null
        return openItem()
    }

    /** The open item, or the reason why it can't change on the cart. */
    internal fun shelfItem(): LibraryItem? {
        val item = itemOfAction()
        if (item == null) refuse() else if (item.place == ItemPlace.Cart) refuse(shelfFirst(kind)) else return item
        return null
    }

    private fun cardOfAction(): CardKey? = itemOfAction()?.let { CardKey(it.id, openSeason) }

    private fun shelfCard(): CardKey? = shelfItem()?.let { CardKey(it.id, openSeason) }

    private fun openLine(): ReadKey? = openItem()?.let { cards.openLines[CardKey(it.id, openSeason)] }

    /** Shows the reason why an action isn't possible. */
    internal fun refuse(reason: Message? = null) {
        val problem = when {
            reason != null -> MessageProblem(ProblemKind.REJECTED, reason)
            library() == null -> MessageProblem(ProblemKind.SIGNED_OUT, ClientMessages.problemSignedOut())
            openItem() == null -> MessageProblem(ProblemKind.REJECTED, ClientMessages.itemNotOpen())
            else -> MessageProblem(ProblemKind.NOT_FOUND, ClientMessages.itemChanged())
        }
        show(problem)
    }

    /** Returns the line that the user writes, or shows the reason why the user can't change it. */
    private fun editableLine(): ReadKey? {
        val item = itemOfAction()
        when (val key = openLine()) {
            null -> if (item == null) refuse() else refuse(ClientMessages.itemNoLine())
            in cards.savingLines -> refuse(ClientMessages.itemStillSaving())
            else -> return key
        }
        return null
    }

    private fun editableNotes(): CardKey? {
        when (val card = cardOfAction()) {
            null -> refuse()
            !in cards.notes -> refuse(ClientMessages.itemNoNotes())
            in cards.savingNotes -> refuse(ClientMessages.itemStillSaving())
            else -> return card
        }
        return null
    }

    private fun editableStatus(): StatusInput? {
        val input = cards.status
        val item = itemOfAction()
        when {
            input == null -> if (item == null) refuse() else refuse(ClientMessages.itemNoStatus())
            input.isSaving -> refuse(ClientMessages.itemStillSaving())
            else -> return input
        }
        return null
    }

    private fun changeEntry(change: (ReadInput) -> ReadInput) {
        val key = editableLine() ?: return
        cards.lines[key] = change(cards.lines.getValue(key))
        show()
    }

    private fun changeStatus(change: (StatusInput) -> StatusInput) {
        cards.status = change(editableStatus() ?: return)
        show()
    }

    /** Loads the library to look for the result of an earlier save. `null`: the server doesn't answer. */
    private suspend fun libraryAfterUnknown(): Library? {
        store.load()
        // Another reader can have signed in, and this work belongs to the last one.
        currentCoroutineContext().ensureActive()
        return store.state.value.current
    }

    private fun unconfirmed() = MessageProblem(ProblemKind.UNCONFIRMED, ClientMessages.itemUnconfirmed())

    /** @param isRetry the server can have saved the change of the first try, and then it isn't sent again */
    internal suspend fun trySave(
        preview: (Library) -> Library,
        send: suspend LibraryApi.(Library) -> LibraryChange,
        isRetry: Boolean = false,
        isSaved: (Library) -> Boolean,
    ): MessageProblem? {
        if (isRetry && libraryAfterUnknown()?.let(isSaved) == true) return null
        return store.trySave(preview, send, isSaved)?.toItemProblem()
    }

    internal fun change(
        preview: (Library) -> Library,
        send: suspend LibraryApi.(Library) -> LibraryChange,
        isRetry: Boolean = false,
        isSaved: (Library) -> Boolean,
    ) {
        drafts.scope.launch {
            val problem = trySave(preview, send, isRetry, isSaved)
            if (problem != null) finish(problem) { change(preview, send, isRetry = true, isSaved) }
        }
    }

    private fun changeCard(
        card: CardKey,
        preview: (Library) -> Library,
        send: suspend LibraryApi.(Library) -> LibraryChange,
        isSaved: (Library) -> Boolean,
    ) = change({ it.onCard(card.itemId, card.season, preview) }, send, isSaved = isSaved)

    /** Ends work that can be older than the view model that shows its result. @param retry does the work again when it can work later */
    internal fun finish(problem: MessageProblem?, retry: () -> Unit) {
        cards.problem = problem
        if (problem?.kind?.canPass == true) cards.retry = retry
        show()
        drafts.touch()
    }

    /** Computes the state from the library and the drafts. */
    internal fun show(problem: MessageProblem? = cards.problem) {
        cards.problem = problem
        store.state.value.current?.let(::settle)
        val library = library()
        val item = openItem()
        if (item == null || library == null) {
            if (library != null) whyGone(library)?.let { cards.whyClosed = it }
            itemId = null
            openSeason = null
            rubbingId = null
            mutableState.value = OpenItemState(problem = cards.problem, canTryAgain = cards.retry != null, whyClosed = cards.whyClosed)
            return
        }
        val card = CardKey(item.id, openSeason)
        if (item.crossedOut.none { it.id == rubbingId }) rubbingId = null
        keepRemovedLine(item, card)
        mutableState.value = OpenItemState(
            item = library.openItem(item),
            card = item.card(
                season = card.season,
                rubbingId = rubbingId,
                entry = cards.openLines[card]?.let { cards.lines.getValue(it).toLineDraft(it, isSaving = it in cards.savingLines, dateOrder, writeDate) },
                notesDraft = cards.notes[card]?.toNoteDraft(isSaving = card in cards.savingNotes),
                offersFinish = offersFinish(library, item, card),
            ),
            statuses = library.statusesOf(item, cards.status),
            parts = partsOf(library, item),
            problem = cards.problem,
            canTryAgain = cards.retry != null,
            whyClosed = cards.whyClosed,
        )
    }

    /** The reason why the open item isn't in the new [library], or `null` without an open item and for the library of another user. */
    private fun whyGone(library: Library): Message? {
        val gone = itemId?.takeIf { owner == drafts.owner } ?: return null
        return when {
            library.cratedBook(gone) == null -> givenAwayElsewhere(kind)
            cards.hasText(gone) -> cratedWithText(kind)
            else -> cratedElsewhere(kind)
        }
    }

    /** Ends the drafts with an unknown result when the loaded library has them. */
    private fun settle(library: Library) {
        for ((key, input) in cards.lines.toMap()) {
            val attempt = input.attempt ?: continue
            if (key in cards.savingLines) continue
            if (key.isOpinion) {
                if (library.item(key.itemId)?.opinionOf(key.season) != attempt.request.toOpinion()) continue
                if (input.toRequest(dateOrder) == attempt.request) cards.forget(key)
                else cards.lines[key] = input.copy(attempt = null, start = attempt.request)
            } else {
                val savedId = library.findLine(key, attempt) ?: continue
                if (input.toRequest(dateOrder) == attempt.request) cards.forget(key) else turnIntoChange(key, savedId)
            }
            confirm()
        }
        for ((card, input) in cards.notes.toMap()) {
            if (input.unconfirmed == null || card in cards.savingNotes) continue
            if (library.item(card.itemId)?.privateNotesOf(card.season).orEmpty() != input.unconfirmed) continue
            if (input.validText == input.unconfirmed) cards.notes -= card
            else cards.notes[card] = input.copy(startText = input.unconfirmed, unconfirmed = null)
            confirm()
        }
        val status = cards.status?.takeIf { !it.isSaving } ?: return
        val savedId = status.attempt?.let(library::findStatus) ?: return
        cards.status = if (status.toRequest() == status.attempt.request) null else status.copy(statusId = savedId, attempt = null)
        confirm()
        setStatusOf(status.itemId, StatusRef.Custom(savedId))
    }

    private fun confirm() {
        if (cards.problem?.kind == ProblemKind.UNCONFIRMED) cards.problem = null
    }

    /** When another device removes the line that the user changes, the text becomes a new line. */
    private fun keepRemovedLine(item: LibraryItem, card: CardKey) {
        val key = cards.openLines[card] ?: return
        val lineId = key.readId ?: return
        if (key in cards.savingLines || item.reads.any { it.id == lineId }) return
        // The user can have another new line, so this one needs its own key.
        val newLine = key.copy(readId = null, removedReadId = lineId)
        cards.lines[newLine] = cards.lines.getValue(key)
        cards.forget(key)
        cards.openLines[card] = newLine
        cards.problem = MessageProblem(ProblemKind.NOT_FOUND, ClientMessages.itemLineRemoved())
    }
}

private fun newLine(card: CardKey) = ReadKey(card.itemId, readId = null, season = card.season)

private fun opinionLine(card: CardKey) = newLine(card).copy(isOpinion = true)

/** The values that the library has for the line of [key], or `null`. */
private fun LibraryItem.savedLine(key: ReadKey): ReadRequest? =
    if (key.isOpinion) opinionOf(key.season)?.toRequest() else reads.find { it.id == key.readId }?.toRequest()

private fun Library.findLine(key: ReadKey, attempt: Attempt<ReadRequest>): String? =
    item(key.itemId)?.readsOf(key.season)?.find { it.id !in attempt.oldIds && !isUnsaved(it.id) && it.matches(attempt.request) }?.id

private fun Library.findStatus(attempt: Attempt<CustomStatusRequest>): String? =
    customStatuses.find { it.id !in attempt.oldIds && it.name == attempt.request.name && it.color == attempt.request.color }?.id
