package io.github.mr3zee.artlibrary.client.books

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Messages
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.library.BookcaseShape
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.library.UndoStore
import io.github.mr3zee.artlibrary.client.library.itemIds
import io.github.mr3zee.artlibrary.client.library.newBookFace
import io.github.mr3zee.artlibrary.client.library.save
import io.github.mr3zee.artlibrary.client.toProblem
import io.github.mr3zee.artlibrary.domain.BookLimits
import io.github.mr3zee.artlibrary.domain.CatalogText
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.parseAuthors
import io.github.mr3zee.artlibrary.domain.parseTypedDate
import io.github.mr3zee.artlibrary.domain.readCatalogText
import io.github.mr3zee.artlibrary.domain.readIsbnLines
import io.github.mr3zee.artlibrary.domain.toWords
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.job
import kotlinx.coroutines.launch
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds

/**
 * The drawer of the card catalog, where the user adds a book.
 *
 * The user writes an ISBN or a title on an index card, or writes the whole card by hand. The result is a book in the
 * hand, and [placeOnShelf] or [placeOnCart] puts it into the room. [addList] adds many ISBNs.
 *
 * @param pause the time without typing before the search starts
 * @param shape the bookcase of the room. A new book has the same size in the hand and on its board.
 */
class CardCatalogViewModel(
    private val books: BooksApi,
    private val store: LibraryStore,
    private val undo: UndoStore,
    private val drafts: Drafts,
    private val dateOrder: DateOrder,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val pause: Duration = 400.milliseconds,
    private val shape: BookcaseShape = BookcaseShape(),
) : ViewModel<CardCatalogState>(CardCatalogState(), dispatcher) {
    /** The search, the lookup, or the import. A new one cancels the old one, so an old answer never shows. */
    private var work: Job? = null

    /**
     * The searches and the list of the current reader. The subscriptions are in [scope], and the work that saves a card is
     * in [Drafts.scope].
     */
    private var readerScope = newReaderScope()

    private var isListStopping = false
    private var draftOwner = drafts.owner

    init {
        val text = drafts.catalogText
        mutableState.value = withManual(
            CardCatalogState(text, readCatalogText(text), inHand = drafts.inHand, lastPlaced = drafts.lastPlaced),
        )
    }

    override fun onFirstSubscribe() {
        scope.launch {
            store.state.collect {
                update { it }
            }
        }
        scope.launch {
            drafts.changes.collect {
                if (draftOwner != drafts.owner) forgetAll()
                update { it }
            }
        }
    }

    private fun newReaderScope() = CoroutineScope(scope.coroutineContext + SupervisorJob(scope.coroutineContext.job))

    /** The next reader must not see the cards of the last one. */
    private fun forgetAll() {
        draftOwner = drafts.owner
        readerScope.cancel()
        readerScope = newReaderScope()
        mutableState.value = CardCatalogState()
    }

    /**
     * Writes on the index card. After a pause, a valid ISBN brings its book, and another text of at least
     * [MIN_SEARCH_LENGTH] characters brings the search results.
     */
    fun type(text: String) {
        if (isPlacing()) return
        drafts.catalogText = text
        val meaning = readCatalogText(text)
        if (meaning == state.value.meaning) {
            update { it.copy(text = text) }
            return
        }
        work?.cancel()
        drafts.inHand = null
        update { it.cleared().copy(text = text, meaning = meaning) }
        if (meaning is CatalogText.Search && meaning.query.length < MIN_SEARCH_LENGTH) return
        work = readerScope.launch {
            delay(pause)
            find(meaning)
        }
    }

    /** Starts the search or the lookup now, for example on Enter. It also repeats a search that failed. */
    fun submit() {
        if (isPlacing()) return
        val meaning = state.value.meaning
        start { find(meaning) }
    }

    private fun start(action: suspend () -> Unit) {
        work?.cancel()
        drafts.inHand = null
        update { it.cleared() }
        work = readerScope.launch { action() }
    }

    private fun CardCatalogState.cleared() =
        copy(isBusy = false, cards = emptyList(), problem = null, offersManual = false)

    private suspend fun find(meaning: CatalogText) {
        when (meaning) {
            is CatalogText.Isbn -> fetch(Messages.NO_BOOK_WITH_ISBN) { takeOut(books.lookup(meaning.isbn.value)) }
            is CatalogText.Search -> fetch(Messages.NO_BOOK_WITH_TEXT) {
                val cards = books.search(meaning.query).map { ResultCard(it, owned = null) }
                currentCoroutineContext().ensureActive()
                if (cards.isEmpty()) fail(Problem(ProblemKind.NOT_FOUND, Messages.NO_BOOK_WITH_TEXT))
                else update { it.copy(cards = cards) }
            }

            // The state has the reason already.
            CatalogText.Blank, is CatalogText.WrongIsbn, is CatalogText.WrongSearch -> {}
        }
    }

    /** @param notFound the text for the user when the sources don't have the book */
    private suspend fun fetch(notFound: String, call: suspend () -> Unit) {
        update { it.copy(isBusy = true, problem = null, offersManual = false) }
        try {
            call()
        } catch (e: GatewayException) {
            currentCoroutineContext().ensureActive()
            fail(e.toSourceProblem(notFound))
        }
        update { it.copy(isBusy = false) }
    }

    private fun fail(problem: Problem) {
        update { it.copy(problem = problem, offersManual = problem.kind in MANUAL_HELPS) }
    }

    private suspend fun takeOut(edition: BookEdition) {
        // The user can type a new text while an old call ends.
        currentCoroutineContext().ensureActive()
        drafts.inHand = BookInHand(edition, edition.newBookFace(shape))
        update { it.copy(cards = emptyList()) }
    }

    /** Takes the book of a search result out of the drawer. When this fails, the cards stay. */
    fun choose(index: Int) {
        if (isPlacing()) return
        val candidate = state.value.cards.getOrNull(index)?.candidate
            ?: return update { it.copy(problem = Problem(ProblemKind.NOT_FOUND, Messages.NO_CARD)) }
        work?.cancel()
        work = readerScope.launch {
            fetch(Messages.NO_BOOK_WITH_TEXT) {
                takeOut(books.importBook(ImportBookRequest(candidate.source, candidate.sourceKey)))
            }
        }
    }

    /**
     * Puts the book in the hand on a shelf. The book is in the library then, with the status unread.
     *
     * @param index the position on the shelf, from 0. A position after the end means the end.
     */
    fun placeOnShelf(shelfId: String, index: Int = Int.MAX_VALUE) {
        place(ItemTarget(ItemPlace.OnShelf(shelfId), index))
    }

    /** Puts the book in the hand on the cart. The book is on the wishlist then. */
    fun placeOnCart(index: Int = Int.MAX_VALUE) {
        place(ItemTarget(ItemPlace.Cart, index))
    }

    private fun place(target: ItemTarget) {
        // Only the state knows whether the library has the book.
        val book = state.value.inHand
            ?: return update { it.copy(problem = Problem(ProblemKind.NOT_FOUND, Messages.NO_BOOK_IN_HAND)) }
        // The state has the reason in both cases.
        if (book.isPlacing || book.owned != null) return
        drafts.inHand = book.copy(isPlacing = true, problem = null)
        update { it }
        drafts.scope.launch {
            val problem = add(book.edition, target.copy(index = target.index.coerceAtLeast(0)))
            if (problem == null) {
                drafts.catalogText = ""
                drafts.lastPlaced = markPlaced(book.edition) ?: drafts.lastPlaced
            }
            drafts.inHand = if (problem == null) null else book.copy(problem = problem)
            drafts.touch()
        }
    }

    private fun markPlaced(edition: BookEdition): NewItem? {
        val library = store.state.value.library ?: return null
        val item = library.items.find { it.editionId == edition.id } ?: return null
        val index = library.itemIds(item.place).orEmpty().indexOf(item.id)
        return NewItem(item.id, item.place, index, store.markPlaced(item.id).number)
    }

    /** The state shows that the room gets the book now, so the drawer doesn't react. */
    private fun isPlacing(): Boolean = drafts.inHand?.isPlacing == true

    /** Returns `null` when the library has the book. */
    private suspend fun add(edition: BookEdition, target: ItemTarget): Problem? {
        val problem = store.save(
            // The item has no ID until the server answers, so the user can't move it before.
            preview = { it },
            send = { addItem(edition.id, target).change },
            isSaved = { library -> library.owned { it == edition.id } != null },
        )
        val place = target.place
        val isShelfGone = place is ItemPlace.OnShelf &&
            store.state.value.library?.shelves?.none { it.id == place.shelfId } == true
        return if (problem?.kind == ProblemKind.NOT_FOUND && isShelfGone) problem.copy(text = Messages.SHELF_IS_GONE)
        else problem
    }

    /** Puts the book in the hand back into the drawer. */
    fun putAway() {
        if (isPlacing()) return
        drafts.inHand = null
        update { it }
    }

    /**
     * Opens the card that the user writes by hand, or continues an unfinished one. A new card has the ISBN or the title
     * from the index card.
     */
    fun writeByHand() {
        if (isPlacing()) return
        work?.cancel()
        if (drafts.manual == null) {
            val text = state.value.text.trim()
            val field = when (val meaning = state.value.meaning) {
                is CatalogText.Isbn -> ManualField.ISBN to meaning.isbn.value
                is CatalogText.WrongIsbn -> ManualField.ISBN to text
                else -> ManualField.TITLE to text
            }
            drafts.manual = ManualInput(dateOrder, texts = mapOf(field))
        }
        drafts.manualProblem = null
        drafts.inHand = null
        update { it.cleared() }
    }

    fun typeManual(field: ManualField, text: String) {
        val input = editableManual() ?: return
        drafts.manualProblem = null
        drafts.manual = input.copy(texts = input.texts + (field to text))
        update { it }
    }

    /** The user left a field, so the state can show a problem with it. */
    fun finishManual(field: ManualField) {
        // The field also loses the focus when the card closes after a save.
        val input = drafts.manual?.takeUnless { drafts.isManualSaving } ?: return
        drafts.manual = input.copy(checked = if (input.texts[field].isNullOrBlank()) input.checked - field else input.checked + field)
        update { it }
    }

    /** Forgets the card and its picture. */
    fun cancelManual() {
        if (editableManual() == null) return
        drafts.forgetManual()
        update { it }
    }

    /**
     * Sends a picture for the card. Without a card, it opens one.
     *
     * @param contentType for example `image/jpeg`
     */
    fun addCover(content: ByteArray, contentType: String) {
        if (drafts.manual == null) writeByHand()
        if (editableManual() == null) return
        forgetPicture()
        val refusal = when {
            content.isEmpty() -> CoverState.Failed(CoverFailure.EMPTY, Messages.COVER_EMPTY, canRetry = false)
            contentType !in BookLimits.COVER_CONTENT_TYPES ->
                CoverState.Failed(CoverFailure.NOT_AN_IMAGE, Messages.COVER_NOT_AN_IMAGE, canRetry = false)

            content.size > BookLimits.COVER_MAX_BYTES ->
                CoverState.Failed(CoverFailure.TOO_LARGE, Messages.COVER_TOO_LARGE, canRetry = false)

            else -> null
        }
        if (refusal != null) {
            drafts.cover = refusal
            update { it }
            return
        }
        drafts.picture = Picture(content, contentType)
        retryCover()
    }

    /** Sends the same picture again. */
    fun retryCover() {
        val picture = drafts.picture ?: return
        if (editableManual() == null || drafts.cover == CoverState.Uploading) return
        drafts.cover = CoverState.Uploading
        update { it }
        drafts.scope.launch {
            val result = try {
                CoverState.Ready(books.uploadCover(picture.content, picture.contentType))
            } catch (e: GatewayException) {
                e.toCoverFailure()
            }
            // The user can remove the picture or add another one while this one is on its way.
            if (drafts.picture !== picture) return@launch
            drafts.cover = result
            drafts.touch()
        }
    }

    fun removeCover() {
        if (editableManual() == null) return
        forgetPicture()
        update { it }
    }

    private fun forgetPicture() {
        drafts.picture = null
        drafts.cover = CoverState.None
    }

    /** Saves the card, and the book comes into the hand. It waits for a picture that is on its way. */
    fun saveManual() {
        val input = editableManual() ?: return
        if (input.toRequest(coverKey = null) == null) {
            drafts.manual = input.copy(checked = ManualField.entries.toSet())
            update { it }
            return
        }
        drafts.manualProblem = null
        drafts.isManualSaving = true
        update { it }
        drafts.scope.launch {
            drafts.changes.first { drafts.cover != CoverState.Uploading }
            createManual(input)
            drafts.isManualSaving = false
            drafts.touch()
        }
    }

    private suspend fun createManual(input: ManualInput) {
        val current = drafts.cover
        // The user decides: send the picture again, or remove it.
        if (current is CoverState.Failed) return
        val request = input.toRequest((current as? CoverState.Ready)?.cover?.key) ?: return
        try {
            val edition = books.createManual(request)
            currentCoroutineContext().ensureActive()
            drafts.forgetManual()
            drafts.finishedManual = edition
        } catch (e: GatewayException) {
            currentCoroutineContext().ensureActive()
            if (e.error?.code == ApiErrorCode.COVER_NOT_FOUND) {
                drafts.cover = CoverState.Failed(CoverFailure.OTHER, Messages.COVER_LOST, canRetry = drafts.picture != null)
            } else drafts.manualProblem = e.toProblem()
        }
    }

    /** The state shows a card that is saved now. Without a card, the function shows the reason. */
    private fun editableManual(): ManualInput? {
        if (drafts.manual == null) update { it.copy(problem = Problem(ProblemKind.REJECTED, Messages.NO_MANUAL_CARD)) }
        return drafts.manual?.takeUnless { drafts.isManualSaving }
    }

    /**
     * Adds many books. The text has one ISBN in each line, or commas or semicolons between the ISBNs. The app sends one request at a time, because the book sources limit the
     * number of requests. The list stops when the sources don't answer, and [continueList] goes on.
     */
    fun addList(text: String, place: ItemPlace) {
        if (state.value.list?.isRunning == true) return
        val lines = readIsbnLines(text).map { ListLine(it) }
        if (lines.isEmpty()) return
        update { it.copy(list = IsbnList(lines, place, isRunning = false)) }
        continueList()
    }

    fun continueList() {
        val list = state.value.list ?: return
        if (list.isRunning) {
            isListStopping = false
            return
        }
        if (list.lines.none { it.state == LineState.WAITING }) return
        isListStopping = false
        update { it.copy(list = list.copy(isRunning = true, problem = null)) }
        readerScope.launch {
            var problem: Problem? = null
            while (problem == null && !isListStopping) {
                val index = state.value.list?.lines.orEmpty().indexOfFirst { it.state == LineState.WAITING }
                if (index < 0) break
                problem = addLine(index, list.place)
            }
            changeList { it.copy(isRunning = false, problem = problem) }
        }
    }

    /** Stops the list after the line that runs now. */
    fun stopList() {
        isListStopping = true
    }

    fun forgetList() {
        if (state.value.list?.isRunning != true) update { it.copy(list = null) }
    }

    /** Returns the reason to stop the list, or `null` when the next line can start. */
    private suspend fun addLine(index: Int, place: ItemPlace): Problem? {
        fun finish(state: LineState, note: String?) = changeList { list ->
            list.copy(lines = list.lines.mapIndexed { i, line -> if (i == index) line.copy(state = state, note = note) else line })
        }

        val isbn = when (val meaning = readCatalogText(state.value.list?.lines?.get(index)?.text.orEmpty())) {
            is CatalogText.Isbn -> meaning.isbn.value
            is CatalogText.WrongIsbn -> {
                finish(LineState.FAILED, meaning.error.message)
                return null
            }

            else -> {
                finish(LineState.FAILED, Messages.ONLY_ISBN_IN_LIST)
                return null
            }
        }
        finish(LineState.RUNNING, note = null)
        store.state.value.library?.ownedBook { it.isbn13 == isbn }?.let {
            finish(LineState.OWNED, it.text)
            return null
        }
        val edition = try {
            books.lookup(isbn)
        } catch (e: GatewayException) {
            return endLine(e.toSourceProblem(Messages.NO_BOOK_WITH_ISBN), ::finish)
        }
        fun owned(): OwnedBook? = store.state.value.library?.owned { it == edition.id }
        owned()?.let {
            finish(LineState.OWNED, it.text)
            return null
        }
        waitForUndo()
        val problem = add(edition, ItemTarget(place, Int.MAX_VALUE))
        if (problem == null) {
            finish(LineState.ADDED, edition.title)
            return null
        }
        // Another device can have added the book since the last load.
        val other = owned() ?: return endLine(problem, ::finish)
        finish(LineState.OWNED, other.text)
        return null
    }

    /** A change of the library ends the time to undo the last removal, and the user didn't make this change just now. */
    private suspend fun waitForUndo() {
        if (undo.state.value.slip == null) return
        changeList { it.copy(waitsForUndo = true) }
        undo.state.first { it.slip == null }
        changeList { it.copy(waitsForUndo = false) }
    }

    /** A problem with the services stops the list, and the line waits. Another problem ends only the line. */
    private fun endLine(problem: Problem, finish: (LineState, String?) -> Unit): Problem? {
        val stops = problem.kind in STOPS_LIST || problem.text == Messages.SHELF_IS_GONE
        if (stops) finish(LineState.WAITING, null) else finish(LineState.FAILED, problem.text)
        return problem.takeIf { stops }
    }

    private fun changeList(change: (IsbnList) -> IsbnList) {
        update { state -> state.copy(list = state.list?.let(change)) }
    }

    /** Changes the state and computes the parts that come from the library and from the drafts. */
    private fun update(change: (CardCatalogState) -> CardCatalogState) {
        var next = change(state.value)
        val finished = drafts.finishedManual
        if (finished != null && !isPlacing()) {
            drafts.finishedManual = null
            drafts.inHand = BookInHand(finished, finished.newBookFace(shape))
            next = next.cleared()
        }
        // The card is empty after its book is in the room.
        if (next.text != drafts.catalogText) {
            next = next.cleared().copy(text = drafts.catalogText, meaning = readCatalogText(drafts.catalogText))
        }
        val library = store.state.value.library
        mutableState.value = withManual(
            next.copy(
                cards = next.cards.map { card ->
                    val isbn = card.candidate.isbn13
                    card.copy(owned = isbn?.let { library?.ownedBook { edition -> edition.isbn13 == isbn } })
                },
                inHand = drafts.inHand?.let { book ->
                    // The new item is in the library a moment before the hand is empty.
                    if (book.isPlacing) book else book.copy(owned = library?.owned { it == book.edition.id })
                },
                lastPlaced = drafts.lastPlaced,
            ),
        )
    }

    private fun withManual(state: CardCatalogState): CardCatalogState = state.copy(
        manual = drafts.manual?.let { input ->
            ManualCard(
                texts = input.texts,
                problems = input.problems().filterKeys { it in input.checked },
                understoodAuthors = parseAuthors(input.texts[ManualField.AUTHORS].orEmpty()),
                understoodDate = parseTypedDate(input.texts[ManualField.PUBLISH_DATE].orEmpty(), dateOrder).valueOrNull()?.toWords(),
                cover = drafts.cover,
                isSaving = drafts.isManualSaving,
                problem = drafts.manualProblem,
            )
        },
    )

    companion object {
        /** [submit] also searches for a shorter text. */
        const val MIN_SEARCH_LENGTH = 3

        private val MANUAL_HELPS = setOf(ProblemKind.NOT_FOUND, ProblemKind.UNAVAILABLE, ProblemKind.TOO_MANY_REQUESTS)
        private val STOPS_LIST = setOf(
            ProblemKind.UNAVAILABLE, ProblemKind.TOO_MANY_REQUESTS, ProblemKind.NO_CONNECTION, ProblemKind.SIGNED_OUT,
            ProblemKind.UNCONFIRMED,
        )
    }
}

private fun GatewayException.toSourceProblem(notFound: String): Problem {
    val problem = toProblem()
    return when (problem.kind) {
        ProblemKind.NOT_FOUND -> problem.copy(text = notFound)
        ProblemKind.UNAVAILABLE -> problem.copy(text = Messages.SOURCES_UNAVAILABLE)
        ProblemKind.TOO_MANY_REQUESTS -> problem.copy(text = Messages.TOO_MANY_LOOKUPS)
        else -> problem
    }
}

private fun GatewayException.toCoverFailure(): CoverState.Failed = when (error?.code) {
    ApiErrorCode.PAYLOAD_TOO_LARGE -> CoverState.Failed(CoverFailure.TOO_LARGE, Messages.COVER_TOO_LARGE, canRetry = false)
    ApiErrorCode.INVALID_COVER, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE ->
        CoverState.Failed(CoverFailure.NOT_AN_IMAGE, Messages.COVER_NOT_AN_IMAGE, canRetry = false)

    ApiErrorCode.TOO_MANY_REQUESTS -> CoverState.Failed(CoverFailure.SERVER_BUSY, Messages.COVER_BUSY, canRetry = true)
    // The key of a cover comes from its bytes, so a second upload can't store the cover twice.
    else -> CoverState.Failed(CoverFailure.OTHER, toProblem().text, canRetry = true)
}
