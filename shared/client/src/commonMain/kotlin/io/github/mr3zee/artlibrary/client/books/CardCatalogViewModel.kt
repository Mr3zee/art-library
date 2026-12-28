package io.github.mr3zee.artlibrary.client.books

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookBatchResultState
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.library.BookcaseShape
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.library.item
import io.github.mr3zee.artlibrary.client.library.itemIds
import io.github.mr3zee.artlibrary.client.library.newBookFace
import io.github.mr3zee.artlibrary.client.library.save
import io.github.mr3zee.artlibrary.client.library.withTray
import io.github.mr3zee.artlibrary.client.toMessage
import io.github.mr3zee.artlibrary.client.toProblem
import io.github.mr3zee.artlibrary.domain.BookLimits
import io.github.mr3zee.artlibrary.domain.CatalogText
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.parseAuthors
import io.github.mr3zee.artlibrary.domain.parseTypedDate
import io.github.mr3zee.artlibrary.domain.readCatalogText
import io.github.mr3zee.artlibrary.domain.readIsbnLines
import io.github.mr3zee.artlibrary.domain.toWords
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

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
    private val drafts: Drafts,
    private val dateOrder: DateOrder,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val pause: Duration = 400.milliseconds,
    private val shape: BookcaseShape = BookcaseShape(),
    private val writeDate: (PartialDate) -> String = PartialDate::toWords,
) : ViewModel<CardCatalogState>(CardCatalogState(), dispatcher) {
    /** The search, the lookup, or the import. A new one cancels the old one, so an old answer never shows. */
    private var work: Job? = null

    /**
     * The searches and the list of the current reader. The subscriptions are in [scope], and the work that saves a card is
     * in [Drafts.scope].
     */
    private var readerScope = newReaderScope()

    private val isListStopping = MutableStateFlow(false)

    /** The job of the server for the list, or `null` before its start and after its end. */
    private var job: BatchJob? = null
    private var draftOwner = drafts.owner

    init {
        val text = drafts.catalogText
        mutableState.value = withManual(
            CardCatalogState(text, readCatalogText(text), inHand = drafts.inHand, lastPlaced = drafts.lastPlaced, listText = drafts.listText),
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
        job = null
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
            is CatalogText.Isbn -> fetch(ClientMessages.catalogBookIsbnNotFound()) { takeOut(books.lookup(meaning.isbn.value)) }
            is CatalogText.Search -> fetch(ClientMessages.catalogNothingFoundBook()) {
                val cards = books.search(meaning.query).map { ResultCard(it, owned = null) }
                currentCoroutineContext().ensureActive()
                if (cards.isEmpty()) fail(Problem(ProblemKind.NOT_FOUND, ClientMessages.catalogNothingFoundBook()))
                else update { it.copy(cards = cards) }
            }

            // The state has the reason already.
            CatalogText.Blank, is CatalogText.WrongIsbn, is CatalogText.WrongSearch -> {}
        }
    }

    /** @param notFound the text for the user when the sources don't have the book */
    private suspend fun fetch(notFound: Message, call: suspend () -> Unit) {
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
            ?: return update { it.copy(problem = Problem(ProblemKind.NOT_FOUND, ClientMessages.catalogNoCard())) }
        work?.cancel()
        work = readerScope.launch {
            fetch(ClientMessages.catalogNothingFoundBook()) {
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
            ?: return update { it.copy(problem = Problem(ProblemKind.NOT_FOUND, ClientMessages.catalogBookNothingInHand())) }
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
        val item = library.items.find { it.recordId == edition.id } ?: return null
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
            send = { library -> addItem(edition.id, library.withTray(target, edition.newBookFace(shape), shape)).change },
            // Not a book in the crate: another device put it there, and it isn't at the place that the user chose.
            isSaved = { library -> library.items.any { it.recordId == edition.id } },
        )
        val place = target.place
        val isShelfGone = place is ItemPlace.OnShelf &&
            store.state.value.library?.shelves?.none { it.id == place.shelfId } == true
        return if (problem?.kind == ProblemKind.NOT_FOUND && isShelfGone) problem.copy(message = ClientMessages.catalogShelfIsGone())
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
        if (drafts.manual == null) drafts.manual = newManual(state.value.text)
        drafts.manualProblem = null
        drafts.inHand = null
        update { it.cleared() }
    }

    /**
     * Opens a card by hand for a line without a book. An unfinished card stays, and it says so. The line is done when the
     * library has the ISBN.
     */
    fun writeLineByHand(index: Int) {
        val line = state.value.list?.lines?.getOrNull(index)?.takeIf { it.state == LineState.FAILED } ?: return
        if (isPlacing()) return
        val hasOther = drafts.manual?.texts?.values?.any { it.isNotBlank() } == true || drafts.picture != null
        val card = newManual(line.correction ?: line.text)
        val isSame = drafts.manual?.texts?.get(ManualField.ISBN)?.let { it == card.texts[ManualField.ISBN] } == true
        if (!hasOther) drafts.manual = card
        writeByHand()
        if (hasOther && !isSame) {
            drafts.manualProblem = Problem(ProblemKind.REJECTED, ClientMessages.catalogBookFinishCardFirst())
            update { it }
        }
    }

    /**
     * Opens the card of a book in the room, when the user wrote it by hand. The edition of another book comes from a source, and nobody corrects it.
     * An unfinished card of another book stays, and it says so.
     */
    fun correctManual(itemId: String) {
        if (isPlacing() || drafts.isManualSaving) return
        val library = store.state.value.library ?: return
        val edition = library.item(itemId)?.let { item -> library.editions.find { it.id == item.recordId } } ?: return
        if (edition.source != BookSource.MANUAL) return
        val open = drafts.manual
        val isSame = open?.editionId == edition.id
        val hasOther = !isSame && (open?.texts?.values?.any { it.isNotBlank() } == true || drafts.picture != null) && open?.let(::isUnchanged) != true
        if (!isSame && !hasOther) {
            drafts.forgetManual()
            drafts.manual = edition.toInput(dateOrder)
            drafts.cover = edition.cover?.let(CoverState::Ready) ?: CoverState.None
        }
        writeByHand()
        if (hasOther) {
            drafts.manualProblem = Problem(ProblemKind.REJECTED, ClientMessages.catalogBookFinishCardFirst())
            update { it }
        }
    }

    /** The user opened the card of a book and changed nothing. */
    private fun isUnchanged(input: ManualInput): Boolean {
        val edition = store.state.value.library?.editions?.find { it.id == input.editionId } ?: return false
        return input.texts == edition.toInput(dateOrder).texts && (drafts.cover as? CoverState.Ready)?.cover == edition.cover && drafts.picture == null
    }

    private fun newManual(text: String): ManualInput = when (val meaning = readCatalogText(text)) {
        is CatalogText.Isbn -> ManualInput(dateOrder, texts = mapOf(ManualField.ISBN to meaning.isbn.value))
        is CatalogText.WrongIsbn -> ManualInput(dateOrder, texts = mapOf(ManualField.ISBN to text.trim()))
        else -> ManualInput(dateOrder, texts = mapOf(ManualField.TITLE to text.trim()))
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
            content.isEmpty() -> CoverState.Failed(CoverFailure.EMPTY, ClientMessages.catalogCoverEmpty(), canRetry = false)
            contentType !in BookLimits.COVER_CONTENT_TYPES ->
                CoverState.Failed(CoverFailure.NOT_AN_IMAGE, ClientMessages.catalogBookCoverNotAnImage(), canRetry = false)

            content.size > BookLimits.COVER_MAX_BYTES ->
                CoverState.Failed(CoverFailure.TOO_LARGE, ClientMessages.catalogCoverTooLarge(), canRetry = false)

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

    /** Saves the card. A new book comes into the hand, and the card of a corrected one closes. It waits for a picture that is on its way. */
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
            save(input)
            drafts.isManualSaving = false
            drafts.touch()
        }
    }

    private suspend fun save(input: ManualInput) {
        val current = drafts.cover
        // The user decides: send the picture again, or remove it.
        if (current is CoverState.Failed) return
        val request = input.toRequest((current as? CoverState.Ready)?.cover?.key) ?: return
        try {
            val edition = if (input.editionId == null) books.createManual(request) else books.updateManual(input.editionId, request)
            currentCoroutineContext().ensureActive()
            drafts.forgetManual()
            if (input.editionId == null) drafts.finishedManual = edition else store.replaceEditions(listOf(edition))
        } catch (e: GatewayException) {
            currentCoroutineContext().ensureActive()
            if (e.error?.code == ApiErrorCode.COVER_NOT_FOUND) {
                drafts.cover = CoverState.Failed(CoverFailure.OTHER, ClientMessages.catalogCoverLost(), canRetry = drafts.picture != null)
            } else drafts.manualProblem = e.toProblem()
        }
    }

    /** The state shows a card that is saved now. Without a card, the function shows the reason. */
    private fun editableManual(): ManualInput? {
        if (drafts.manual == null) update { it.copy(problem = Problem(ProblemKind.REJECTED, ClientMessages.catalogNoManual())) }
        return drafts.manual?.takeUnless { drafts.isManualSaving }
    }

    /**
     * Adds many books. The text has one ISBN in each line, or commas or semicolons between the ISBNs. The server looks for
     * all of them in one job, and each found book goes to its place, one after the other. The list stops when the server
     * doesn't answer, and [continueList] goes on.
     */
    fun addList(text: String, place: ItemPlace) {
        if (state.value.list?.isRunning == true) return
        val lines = readIsbnLines(text).map { ListLine(it) }
        if (lines.isEmpty()) return
        job = null
        drafts.listText = ""
        update { it.copy(list = IsbnList(lines, place, isRunning = false)) }
        continueList()
    }

    /** Writes on the list. The text stays when the card goes away. */
    fun typeList(text: String) {
        drafts.listText = text
        update { it }
    }

    /** Writes over a line without a book. */
    fun correctLine(index: Int, text: String) = changeList { list ->
        list.copy(lines = list.lines.mapIndexed { i, line ->
            if (i == index && line.state == LineState.FAILED) line.copy(correction = text) else line
        })
    }

    /** Looks again for the lines without a book, with their corrections. A line without a text is gone. */
    fun lookAgain() {
        val list = state.value.list ?: return
        if (list.isRunning) return
        val text = list.lines.filter { it.state == LineState.FAILED }.joinToString("\n") { it.correction ?: it.text }
        if (text.isBlank()) return forgetList()
        val written = drafts.listText
        addList(text, list.place)
        drafts.listText = written
        update { it }
    }

    fun continueList() {
        val list = state.value.list ?: return
        isListStopping.value = false
        if (list.isRunning || list.lines.none { it.state == LineState.WAITING }) return
        update { it.copy(list = list.copy(isRunning = true, problem = null)) }
        readerScope.launch {
            checkLines()
            var problem: Problem? = null
            while (problem == null && !isListStopping.value && openIsbns().isNotEmpty()) problem = runJob(list.place)
            if (isListStopping.value) cancelJob()
            changeLines { if (it.state == LineState.RUNNING) it.copy(state = LineState.WAITING) else it }
            changeList { it.copy(isRunning = false, problem = problem) }
        }
    }

    /** Stops the list after the book that goes to its place now. */
    fun stopList() {
        isListStopping.value = true
    }

    fun forgetList() {
        if (state.value.list?.isRunning == true) return
        job = null
        update { it.copy(list = null) }
    }

    /** The lines that need no lookup get their results. */
    private fun checkLines() = changeLines { line ->
        if (line.state != LineState.WAITING) return@changeLines line
        when (val meaning = readCatalogText(line.text)) {
            is CatalogText.Isbn -> store.state.value.library?.ownedBook { it.isbn13 == meaning.isbn.value }
                ?.let { line.copy(state = LineState.OWNED, note = it.message) } ?: line

            is CatalogText.WrongIsbn -> line.copy(state = LineState.FAILED, note = meaning.error.toMessage())
            else -> line.copy(state = LineState.FAILED, note = ClientMessages.catalogBookOnlyIsbn())
        }
    }

    private fun ListLine.isbn(): String? = (readCatalogText(text) as? CatalogText.Isbn)?.isbn?.value

    private fun openIsbns(): List<String> = state.value.list?.lines.orEmpty()
        .filter { it.state == LineState.WAITING || it.state == LineState.RUNNING }.mapNotNull { it.isbn() }.distinct()

    /**
     * Follows one job of the server until its end. After a failure, the next call goes on with the same job: the key finds
     * it also when the answer to its start is lost.
     *
     * @return the reason to stop the list, or `null` when the next job can start
     */
    private suspend fun runJob(place: ItemPlace): Problem? {
        val current = job ?: BatchJob(openIsbns().take(BookLimits.BATCH_MAX_ISBNS)).also { job = it }
        val isbns = current.isbns.toSet()
        try {
            if (current.id == null) current.receive(books.startBatch(current.isbns, current.key))
            changeLines { if (it.state == LineState.WAITING && it.isbn() in isbns) it.copy(state = LineState.RUNNING) else it }
            while (!isListStopping.value) {
                addFound(current, place)?.let { return it }
                if (isListStopping.value) break
                if (!current.isRunning) {
                    // A newer server can have results that this client doesn't know.
                    changeLines { if (it.state == LineState.RUNNING) it.copy(state = LineState.FAILED, note = ClientMessages.catalogBookSourcesSkipped()) else it }
                    job = null
                    if (!current.coversSettled) readerScope.launch { followCovers(current) }
                    break
                }
                withTimeoutOrNull(BATCH_PAUSE) { isListStopping.first { it } }
                if (!isListStopping.value) current.receive(books.getBatch(checkNotNull(current.id), current.cursor))
            }
            return null
        } catch (e: GatewayException) {
            currentCoroutineContext().ensureActive()
            val problem = e.toSourceProblem(ClientMessages.catalogBookIsbnNotFound())
            // The server forgets a job after a day. A new one finds the rest.
            if (problem.kind != ProblemKind.NOT_FOUND || current.id == null) return problem
            job = null
            return null
        }
    }

    private suspend fun cancelJob() {
        val current = job
        job = null
        val id = current?.id ?: return
        try {
            current.receive(books.cancelBatch(id))
            // The covers of the books that are in the room already can still come.
            if (!current.coversSettled) readerScope.launch { followCovers(current) }
        } catch (_: GatewayException) {
            // The job ends by itself, and nobody reads its results.
        }
    }

    /** Adds the found books in the order of their lines. Returns the reason to stop the list, or `null`. */
    private suspend fun addFound(job: BatchJob, place: ItemPlace): Problem? {
        for (index in state.value.list?.lines.orEmpty().indices) {
            if (isListStopping.value) return null
            val line = state.value.list?.lines?.getOrNull(index) ?: return null
            if (line.state != LineState.RUNNING) continue
            val result = line.isbn()?.let { job.results[it] } ?: continue
            val edition = result.edition
            when {
                result.state == BookBatchResultState.FOUND && edition != null ->
                    addEdition(index, edition, place)?.let { return it }

                result.state == BookBatchResultState.NOT_FOUND -> finishLine(index, LineState.FAILED, ClientMessages.catalogBookIsbnNotFound())
                result.state == BookBatchResultState.UNAVAILABLE -> finishLine(index, LineState.FAILED, ClientMessages.catalogBookSourcesSkipped())
            }
        }
        return null
    }

    /** Returns the reason to stop the list, or `null` when the next book can come. */
    private suspend fun addEdition(index: Int, edition: BookEdition, place: ItemPlace): Problem? {
        fun owned(): OwnedBook? = store.state.value.library?.owned { it == edition.id }
        owned()?.let { book ->
            val isTwice = state.value.list?.lines.orEmpty().any { it.itemId == book.itemId }
            if (isTwice) finishLine(index, LineState.TWICE, ClientMessages.catalogBookTwice()) else finishLine(index, LineState.OWNED, book.message)
            return null
        }
        if (isListStopping.value) return null
        val problem = add(edition, ItemTarget(place, Int.MAX_VALUE))
        if (problem == null) {
            finishLine(index, LineState.ADDED, note = null, edition.title, owned()?.itemId)
            return null
        }
        // Another device can have added the book since the last load.
        owned()?.let {
            finishLine(index, LineState.OWNED, it.message)
            return null
        }
        // A problem with the services stops the list, and the line waits. Another problem ends only the line.
        if (problem.kind in STOPS_LIST || problem.message == ClientMessages.catalogShelfIsGone()) return problem
        finishLine(index, LineState.FAILED, problem.message)
        return null
    }

    /** The covers of a job come long after its books. The room gets each new cover without a new load of the library. */
    private suspend fun followCovers(job: BatchJob) {
        var failures = 0
        while (!job.coversSettled && failures < MAX_COVER_FAILURES) {
            delay(COVER_PAUSE)
            try {
                val batch = books.getBatch(checkNotNull(job.id), job.cursor)
                job.receive(batch)
                store.replaceEditions(batch.results.mapNotNull { it.edition })
                failures = 0
            } catch (e: GatewayException) {
                currentCoroutineContext().ensureActive()
                if (e.toProblem().kind == ProblemKind.NOT_FOUND) return
                failures++
            }
        }
    }

    private fun finishLine(index: Int, state: LineState, note: Message?, title: String? = null, itemId: String? = null) = changeList { list ->
        list.copy(lines = list.lines.mapIndexed { i, line ->
            if (i == index) line.copy(state = state, note = note, title = title, itemId = itemId) else line
        })
    }

    /** The user wrote the card of a failed line by hand, or added its book in another way. */
    private fun IsbnList.withOwned(library: Library): IsbnList {
        if (lines.none { it.state == LineState.FAILED }) return this
        val known = library.editions.mapNotNullTo(mutableSetOf()) { it.isbn13 }
        return copy(lines = lines.map { line ->
            val isbn = line.takeIf { it.state == LineState.FAILED }?.isbn()?.takeIf { it in known }
            val owned = isbn?.let { library.ownedBook { edition -> edition.isbn13 == it } }
            if (owned == null) line else line.copy(state = LineState.OWNED, note = owned.message)
        })
    }

    private fun changeLines(change: (ListLine) -> ListLine) = changeList { it.copy(lines = it.lines.map(change)) }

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
                list = next.list?.let { list -> library?.let { list.withOwned(it) } ?: list },
                listText = drafts.listText,
            ),
        )
    }

    private fun withManual(state: CardCatalogState): CardCatalogState = state.copy(
        manual = drafts.manual?.let { input ->
            ManualCard(
                texts = input.texts,
                problems = input.problems().filterKeys { it in input.checked },
                understoodAuthors = parseAuthors(input.texts[ManualField.AUTHORS].orEmpty()),
                understoodDate = parseTypedDate(input.texts[ManualField.PUBLISH_DATE].orEmpty(), dateOrder).valueOrNull()?.let(writeDate),
                cover = drafts.cover,
                isSaving = drafts.isManualSaving,
                problem = drafts.manualProblem,
                editionId = input.editionId,
                itemId = input.editionId?.let { id -> store.state.value.library?.owned { it == id }?.itemId },
            )
        },
    )

    companion object {
        /** [submit] also searches for a shorter text. */
        const val MIN_SEARCH_LENGTH = 3

        /** The contract of `getBatch` asks for these pauses. */
        private val BATCH_PAUSE = 2.seconds
        private val COVER_PAUSE = 10.seconds
        private const val MAX_COVER_FAILURES = 5

        private val MANUAL_HELPS = setOf(ProblemKind.NOT_FOUND, ProblemKind.UNAVAILABLE, ProblemKind.TOO_MANY_REQUESTS)
        private val STOPS_LIST = setOf(
            ProblemKind.UNAVAILABLE, ProblemKind.TOO_MANY_REQUESTS, ProblemKind.NO_CONNECTION, ProblemKind.SIGNED_OUT,
            ProblemKind.UNCONFIRMED,
        )
    }
}

private fun GatewayException.toSourceProblem(notFound: Message): Problem {
    val problem = toProblem()
    return when (problem.kind) {
        ProblemKind.NOT_FOUND -> problem.copy(message = notFound)
        ProblemKind.UNAVAILABLE -> problem.copy(message = ClientMessages.catalogBookSourcesUnavailable())
        ProblemKind.TOO_MANY_REQUESTS -> problem.copy(message = ClientMessages.catalogBookPause())
        else -> problem
    }
}

private fun GatewayException.toCoverFailure(): CoverState.Failed = when (error?.code) {
    ApiErrorCode.PAYLOAD_TOO_LARGE -> CoverState.Failed(CoverFailure.TOO_LARGE, ClientMessages.catalogCoverTooLarge(), canRetry = false)
    ApiErrorCode.INVALID_COVER, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE ->
        CoverState.Failed(CoverFailure.NOT_AN_IMAGE, ClientMessages.catalogBookCoverNotAnImage(), canRetry = false)

    ApiErrorCode.TOO_MANY_REQUESTS -> CoverState.Failed(CoverFailure.SERVER_BUSY, ClientMessages.catalogCoverBusy(), canRetry = true)
    // The key of a cover comes from its bytes, so a second upload can't store the cover twice.
    else -> CoverState.Failed(CoverFailure.OTHER, toProblem().message, canRetry = true)
}
