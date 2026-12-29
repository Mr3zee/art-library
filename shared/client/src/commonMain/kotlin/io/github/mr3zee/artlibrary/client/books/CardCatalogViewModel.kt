package io.github.mr3zee.artlibrary.client.books

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.PictureProblem
import io.github.mr3zee.artlibrary.client.checkPicture
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.library.BookcaseShape
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.library.fillLine
import io.github.mr3zee.artlibrary.client.library.item
import io.github.mr3zee.artlibrary.client.library.itemIds
import io.github.mr3zee.artlibrary.client.library.newBookFace
import io.github.mr3zee.artlibrary.client.library.save
import io.github.mr3zee.artlibrary.client.library.withTray
import io.github.mr3zee.artlibrary.client.toMessage
import io.github.mr3zee.artlibrary.client.toPictureProblem
import io.github.mr3zee.artlibrary.client.toProblem
import io.github.mr3zee.artlibrary.domain.CatalogText
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.parseAuthors
import io.github.mr3zee.artlibrary.domain.parseTypedDate
import io.github.mr3zee.artlibrary.domain.readCatalogText
import io.github.mr3zee.artlibrary.domain.toWords
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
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

/**
 * The drawer of the card catalog, where the user adds a book.
 *
 * The user writes an ISBN or a title on an index card, or writes the whole card by hand. The result is a book in the
 * hand, and [placeOnShelf] or [placeOnCart] puts it into the room. `DeliveryViewModel` adds many ISBNs.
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

    /** The searches of the current reader. The subscriptions are in [scope], and the work that saves a card is in [Drafts.scope]. */
    private var readerScope = newReaderScope()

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
     * Opens a card by hand for a line of a delivery that has no book. An unfinished card stays, and it says so. The saved book comes with the trolley,
     * and not into the hand.
     *
     * @param text the line
     */
    fun writeLineByHand(lineId: String, text: String) {
        if (isPlacing()) return
        val hasOther = drafts.manual?.texts?.values?.any { it.isNotBlank() } == true || drafts.picture != null
        val isSame = drafts.manual?.lineId == lineId
        if (!hasOther) drafts.manual = newManual(text).copy(lineId = lineId)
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
        val refusal = checkPicture(content, contentType)
        if (refusal != null) {
            drafts.cover = refusal.toState()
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
                e.toPictureProblem(picture.content).toState()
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
            if (input.lineId != null) {
                val problem = store.fillLine(input.lineId, edition.id)
                if (problem != null) {
                    // The next try saves the same edition again, and not a second one.
                    drafts.manual = input.copy(editionId = edition.id)
                    drafts.manualProblem = problem
                    return
                }
            }
            drafts.forgetManual()
            when {
                input.lineId != null -> {}
                input.editionId == null -> drafts.finishedManual = edition
                else -> store.replaceEditions(listOf(edition))
            }
        } catch (e: GatewayException) {
            currentCoroutineContext().ensureActive()
            if (e.error?.code == ApiErrorCode.COVER_NOT_FOUND) {
                drafts.cover = CoverState.Failed(ClientMessages.catalogCoverLost(), canRetry = drafts.picture != null)
            } else drafts.manualProblem = e.toProblem()
        }
    }

    /** The state shows a card that is saved now. Without a card, the function shows the reason. */
    private fun editableManual(): ManualInput? {
        if (drafts.manual == null) update { it.copy(problem = Problem(ProblemKind.REJECTED, ClientMessages.catalogNoManual())) }
        return drafts.manual?.takeUnless { drafts.isManualSaving }
    }

    /** Writes on the list. The text stays when the card goes away. */
    fun typeList(text: String) {
        drafts.listText = text
        update { it }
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
                    val owned = isbn?.let { library?.ownedBook { edition -> edition.isbn13 == isbn } }
                    val editionId = isbn?.let { library?.editions?.find { edition -> edition.isbn13 == isbn }?.id }
                    card.copy(owned = owned, isInDelivery = owned == null && editionId != null && library?.isInDelivery { it == editionId } == true)
                },
                inHand = drafts.inHand?.let { book ->
                    // The new item is in the library a moment before the hand is empty.
                    val owned = library?.owned { it == book.edition.id }
                    if (book.isPlacing) book
                    else book.copy(owned = owned, isInDelivery = owned == null && library?.isInDelivery { it == book.edition.id } == true)
                },
                lastPlaced = drafts.lastPlaced,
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

        private val MANUAL_HELPS = setOf(ProblemKind.NOT_FOUND, ProblemKind.UNAVAILABLE, ProblemKind.TOO_MANY_REQUESTS)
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

private fun PictureProblem.toState() = CoverState.Failed(message, canRetry)
