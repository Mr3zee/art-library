package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookBatchResult
import io.github.mr3zee.artlibrary.api.books.BookBatchResultState
import io.github.mr3zee.artlibrary.api.library.Delivery
import io.github.mr3zee.artlibrary.api.library.DeliveryLine
import io.github.mr3zee.artlibrary.api.library.DeliveryLineState
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.LineResult
import io.github.mr3zee.artlibrary.api.library.SettledLine
import io.github.mr3zee.artlibrary.api.library.TakeFromDeliveryRequest
import io.github.mr3zee.artlibrary.api.library.linesHereAlready
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.books.BatchJob
import io.github.mr3zee.artlibrary.client.books.BooksApi
import io.github.mr3zee.artlibrary.client.books.newRequestKey
import io.github.mr3zee.artlibrary.client.toProblem
import io.github.mr3zee.artlibrary.domain.CatalogText
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.readCatalogText
import io.github.mr3zee.artlibrary.domain.readIsbnLines
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch

/**
 * The lists of new books that wait for a place, from [order] until the trolley leaves for good.
 *
 * The server has each list before its search starts, so a page that closes loses nothing: the next page of any device goes on with the open lines.
 * While no page is open, nobody searches.
 *
 * The user calls the trolley with [open]. From then on, the state keeps this list first, until [leave] or [later].
 */
class DeliveryViewModel(
    private val books: BooksApi,
    private val store: LibraryStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val shape: BookcaseShape = BookcaseShape(),
    private val trolley: TrolleyShape = TrolleyShape(),
    private val crate: CrateShape = CrateShape(),
) : ViewModel<DeliveryState>(DeliveryState(), dispatcher) {
    /** A list with its key. The key stays, so a call after an unknown result makes no second delivery. */
    private class NewList(val key: String, val lines: List<String>)

    private var account: String? = null
    private var unsent: List<NewList> = emptyList()
    private var isSending = false

    /** The calls on their way. */
    private var changes = 0

    /** One search for all lists, because the server permits only a few jobs at the same time. */
    private var search: Job? = null
    private var batch: BatchJob? = null

    /** The list on the trolley. */
    private var openId: String? = null

    /** The lines of each bundle in the room. A book that gets its place must not bring another one to the deck. */
    private var load: List<List<String>> = emptyList()
    private var tripsDone = 0

    override fun onFirstSubscribe() {
        scope.launch { store.state.collect { show() } }
        scope.launch { store.load() }
    }

    // The list and its search.

    /** Orders the books of a text with ISBNs. The server keeps a longer text as several lists, and each one is a delivery. */
    fun order(text: String) {
        val lines = readIsbnLines(text).map { it.asLine() }.filter { it.isNotEmpty() }
        unsent = unsent + lines.chunked(LibraryLimits.MAX_LINES_OF_LIST).map { NewList(newRequestKey(), it) }
        sendAgain()
    }

    /** Sends the lists that the server doesn't have. */
    fun sendAgain() {
        if (unsent.isEmpty() || isSending) return
        val account = account
        isSending = true
        startChange()
        update { it.copy(unsent = null) }
        scope.launch {
            var problem: Problem? = null
            while (problem == null) {
                val list = unsent.firstOrNull() ?: break
                problem = store.change(preview = { it }) { createDelivery(list.key, list.lines).change }.toProblem()
                if (problem == null) unsent = unsent - list
            }
            if (account != this@DeliveryViewModel.account) return@launch
            isSending = false
            val left = problem?.let { UnsentLists(unsent.flatMap { list -> list.lines }, it) }
            endChange { it.copy(unsent = left) }
            searchAgain()
        }
    }

    /** The user gives up the lists that weren't sent. */
    fun forgetUnsent() {
        if (isSending) return
        unsent = emptyList()
        update { it.copy(unsent = null) }
    }

    /** Goes on with the search after a [DeliveryState.searchProblem]. */
    fun searchAgain() {
        update { it.copy(searchProblem = null) }
        startSearch()
    }

    /** "Stop here" (P-271): the card comes with the books that the search found. */
    fun stop(deliveryId: String) {
        scope.launch {
            search?.cancelAndJoin()
            val job = batch
            batch = null
            val problem = store.change(preview = { it }) { stopDelivery(deliveryId) }.toProblem()
            update { it.copy(notice = problem?.let(DeliveryNotice::NotSaved)) }
            if (problem == null && job?.isRunning == true) job.id?.let { cancelBatch(it) }
            startSearch()
        }
    }

    private suspend fun cancelBatch(id: String) {
        try {
            books.cancelBatch(id)
        } catch (_: GatewayException) {
            // The job ends by itself, and nobody reads its results.
        }
    }

    private fun startSearch() {
        if (search?.isActive == true || state.value.searchProblem != null || nextOpen() == null) return
        search = scope.launch {
            var problem: Problem? = null
            while (problem == null) problem = searchFor(nextOpen() ?: break)
            if (problem != null) update { it.copy(searchProblem = problem) }
        }
    }

    private fun deliveries(): List<Delivery> = store.state.value.library?.deliveries.orEmpty()

    private fun nextOpen(): Delivery? = deliveries().firstOrNull { it.openLines().isNotEmpty() }

    private fun Delivery.openLines() = lines.filter { it.state == DeliveryLineState.OPEN }

    /** Returns the reason to stop the search, or `null` when it can go on. */
    private suspend fun searchFor(delivery: Delivery): Problem? {
        val (readable, wrong) = delivery.openLines().partition { it.isbn() != null }
        // The catalog refuses a job with a wrong number.
        if (wrong.isNotEmpty()) return settle(delivery.id, wrong.map { it.settled(DeliveryLineState.NOT_FOUND) })
        // Two devices with the same key follow the same job. A corrected line isn't in the first job.
        val isFirst = !delivery.ready && batch?.key != delivery.id
        val job = BatchJob(readable.mapNotNull { it.isbn() }.distinct(), if (isFirst) delivery.id else newRequestKey())
        batch = job
        try {
            job.receive(books.startBatch(job.isbns, job.key))
            while (true) {
                settleResults(delivery.id, job)?.let { return it }
                if (!job.isRunning) break
                delay(BATCH_PAUSE)
                job.receive(books.getBatch(checkNotNull(job.id), job.cursor))
            }
        } catch (e: GatewayException) {
            currentCoroutineContext().ensureActive()
            val problem = e.toProblem()
            // The next try gets the same job by its key.
            batch = null
            // The server forgets a job after a day. A new one finds the rest.
            return if (problem.kind == ProblemKind.NOT_FOUND && job.id != null) null else problem
        }
        if (!job.coversSettled) scope.launch { followCovers(job) }
        return null
    }

    /** Stores the results that the job has for the open lines. */
    private suspend fun settleResults(deliveryId: String, job: BatchJob): Problem? {
        val open = deliveries().find { it.id == deliveryId }?.openLines().orEmpty()
        val settled = open.mapNotNull { line -> line.isbn()?.let(job.results::get)?.let { line.settled(it, job.isRunning) } }
        return if (settled.isEmpty()) null else settle(deliveryId, settled)
    }

    private suspend fun settle(deliveryId: String, lines: List<SettledLine>): Problem? {
        val result = store.change(preview = { it }) { settleDelivery(deliveryId, lines) }
        // Another device struck the last line out.
        return if (result is ChangeResult.Rejected && deliveries().none { it.id == deliveryId }) null else result.toProblem()
    }

    private fun DeliveryLine.isbn(): String? = (readCatalogText(text) as? CatalogText.Isbn)?.isbn?.value

    private fun DeliveryLine.settled(state: DeliveryLineState, recordId: String? = null) = SettledLine(id, result = LineResult(text, state, recordId))

    private fun DeliveryLine.settled(result: BookBatchResult, isRunning: Boolean): SettledLine? {
        val edition = result.edition
        return when {
            result.state == BookBatchResultState.FOUND && edition != null -> settled(DeliveryLineState.FOUND, edition.id)
            result.state == BookBatchResultState.NOT_FOUND -> settled(DeliveryLineState.NOT_FOUND)
            result.state == BookBatchResultState.UNAVAILABLE || result.state == BookBatchResultState.CANCELED -> settled(DeliveryLineState.NOT_AVAILABLE)
            // A newer server can have results that this client doesn't know. Without an end, the line would be open forever.
            else -> if (isRunning) null else settled(DeliveryLineState.NOT_AVAILABLE)
        }
    }

    /** The covers of a job come long after its books. */
    private suspend fun followCovers(job: BatchJob) {
        var failures = 0
        while (!job.coversSettled && failures < MAX_COVER_FAILURES) {
            delay(COVER_PAUSE)
            try {
                val answer = books.getBatch(checkNotNull(job.id), job.cursor)
                job.receive(answer)
                store.replaceEditions(answer.results.mapNotNull { it.edition })
                failures = 0
            } catch (e: GatewayException) {
                currentCoroutineContext().ensureActive()
                if (e.toProblem().kind == ProblemKind.NOT_FOUND) return
                failures++
            }
        }
    }

    // The slip.

    /** The user presses the card, and the trolley comes with the first list. */
    fun open() {
        openId = state.value.slip?.deliveryId ?: return
        update { it.copy(isUnpacking = true, notice = null) }
    }

    /** The trolley leaves the room for good, and "Bring them back" ends. The books that still wait stay, and so does their card. */
    fun leave() {
        val id = openId ?: return
        openId = null
        update { it.copy(isUnpacking = false) }
        change { finishDelivery(id) }
    }

    /** "Later": the list goes behind the others. When nothing of it waits any more, the trolley leaves for good. */
    fun later() {
        val id = state.value.slip?.deliveryId ?: return
        val delivery = deliveries().find { it.id == id } ?: return
        if (store.state.value.library?.needsUser(delivery) != true) return leave()
        openId = null
        update { it.copy(isUnpacking = false) }
        change { postponeDelivery(id) }
    }

    /** The room needs the place of the trolley, for example for a drawer behind it (P-268). The list stays the first one, and it waits for [open]. */
    fun stepAside() {
        val id = openId ?: return
        if (deliveries().none { it.id == id && store.state.value.library?.needsUser(it) == true }) return leave()
        openId = null
        update { it.copy(isUnpacking = false) }
    }

    /** Looks for a line again, with another text or with the same one. */
    fun correct(lineId: String, text: String) {
        val id = state.value.slip?.deliveryId ?: return
        val line = text.asLine().ifEmpty { return }
        change(afterwards = ::searchAgain) { settleDelivery(id, listOf(SettledLine(lineId, correctedText = line))) }
    }

    /** Strikes out lines without a book, or gives up books. */
    fun drop(lineIds: List<String>) {
        val id = state.value.slip?.deliveryId ?: return
        if (lineIds.isNotEmpty()) change { dropDeliveryLines(id, lineIds) }
    }

    /** "Send it back": gives up everything of the list that the user saw and that has no place. The UI asks for it in two presses. */
    fun sendBack() {
        val id = state.value.slip?.deliveryId ?: return
        drop(deliveries().find { it.id == id }?.lines.orEmpty().filter { it.state != DeliveryLineState.TAKEN }.map { it.id })
    }

    fun dismissNotice() {
        update { it.copy(notice = null) }
    }

    // A place for the books.

    /** Gives one book its place. A book without space in the crate stays on the trolley. */
    fun take(lineId: String, target: ItemTarget) {
        val slip = state.value.slip ?: return
        val book = slip.books.find { it.itemId == lineId } ?: return
        val library = store.state.value.library ?: return
        if (target.place == ItemPlace.Crate) {
            val layout = crate.arrange(library.crate.map { library.bookFace(it.item, shape).folded })
            if (!layout.fits(book.folded)) {
                val message = CrateNotice.NoSpace(lineId, book.kind, layout.isFull).message
                update { it.copy(notice = DeliveryNotice.NoSpaceInCrate(lineId, message)) }
                return
            }
        }
        change(preview = { it.withTakenBook(lineId, it.withTray(target, book, shape)) }) { current ->
            takeFromDelivery(slip.deliveryId, TakeFromDeliveryRequest(listOf(lineId), current.withTray(target, book, shape))).change
        }
        store.markPlaced(lineId)
    }

    /** "All to the wheel" (P-240): each book that waits, behind the last thing of the wishlist. */
    fun takeAllToWishlist() = takeAll { current, books -> ItemTarget(ItemPlace.Cart, current.cart.size) to current.traysBehind(books, shape) }

    /** "All to one shelf". */
    fun takeAllToShelf(shelfId: String) = takeAll { _, _ -> ItemTarget(ItemPlace.OnShelf(shelfId), Int.MAX_VALUE) to emptyList() }

    private fun takeAll(targetOf: (Library, List<BookFace>) -> Pair<ItemTarget, List<Int>>) {
        val slip = state.value.slip ?: return
        val books = slip.books
        if (books.isEmpty()) return
        openId = slip.deliveryId
        change { current ->
            val (target, trays) = targetOf(current, books)
            takeFromDelivery(slip.deliveryId, TakeFromDeliveryRequest(books.map { it.itemId }, target, trays, canComeBack = true)).change
        }
    }

    /** "Bring them back" (P-269). A book that the user changed since then stays in the library. */
    fun bringBack() {
        val slip = state.value.slip ?: return
        if (slip.canBringBack > 0) change { bringBackDelivery(slip.deliveryId) }
    }

    private fun change(preview: (Library) -> Library = { it }, afterwards: () -> Unit = {}, send: suspend LibraryApi.(Library) -> LibraryChange) {
        val account = account
        startChange()
        scope.launch {
            val result = store.change(preview, send)
            if (account != this@DeliveryViewModel.account) return@launch
            endChange { it.copy(notice = result.toNotice()) }
            if (result is ChangeResult.Saved) afterwards()
        }
    }

    private fun startChange() {
        changes++
        update { it.copy(isChanging = true, notice = null) }
    }

    private fun endChange(change: (DeliveryState) -> DeliveryState) {
        changes--
        update { change(it).copy(isChanging = changes > 0) }
    }

    private fun ChangeResult.toNotice(): DeliveryNotice? =
        if (this is ChangeResult.Rejected && code == ApiErrorCode.DELIVERY_CHANGED) DeliveryNotice.ChangedElsewhere
        else toProblem()?.let(DeliveryNotice::NotSaved)

    /** The library changed. */
    private fun show() {
        val library = store.state.value.library
        if (library?.accountId != account) {
            // The next reader must not see the lists of the last one.
            account = library?.accountId
            search?.cancel()
            search = null
            batch = null
            openId = null
            unsent = emptyList()
            isSending = false
            changes = 0
            mutableState.value = DeliveryState()
        }
        update { it }
        startSearch()
    }

    /** Changes the state and takes the lists from the store. */
    private fun update(change: (DeliveryState) -> DeliveryState) {
        val state = change(state.value)
        val library = store.state.value.library
        val deliveries = library?.deliveries.orEmpty()
        val waiting = deliveries.filter { it.ready && library?.needsUser(it) == true }
        val opened = deliveries.find { it.id == openId }
        // The last book of the list has its place.
        if (opened == null) openId = null
        val isUnpacking = state.isUnpacking && opened != null
        if (!isUnpacking) {
            load = emptyList()
            tripsDone = 0
        }
        mutableState.value = state.copy(
            searches = deliveries.filter { !it.ready }.map { DeliverySearch(it.id, it.lines.size - it.openLines().size, it.lines.size) },
            card = if (library == null || waiting.isEmpty()) null else DeliveryCard(
                books = waiting.sumOf { library.waitingLines(it).size },
                linesWithoutBook = waiting.sumOf { it.linesWithoutBook().size },
                lists = waiting.size,
            ),
            slip = (opened ?: waiting.firstOrNull())?.let { library?.slipOf(it, isUnpacking) },
            isUnpacking = isUnpacking,
        )
    }

    /** The books that wait for a place. */
    private fun Library.waitingLines(delivery: Delivery): List<DeliveryLine> {
        val here = linesHereAlready(delivery)
        return delivery.lines.filter { it.state == DeliveryLineState.FOUND && it.id !in here }
    }

    private fun Delivery.linesWithoutBook() = lines.filter { it.recordId == null }

    /** A list that is only in the library already, or that has its places, needs no card. */
    private fun Library.needsUser(delivery: Delivery): Boolean = waitingLines(delivery).isNotEmpty() || delivery.linesWithoutBook().isNotEmpty()

    private fun Library.slipOf(delivery: Delivery, isUnpacking: Boolean): PackingSlip {
        val waiting = waitingLines(delivery)
        // A page can have 2,000 waiting books.
        val editions = editions.associateBy { it.id }
        val faces = waiting.map { line ->
            copy(editions = listOfNotNull(editions[line.recordId])).bookFace(delivery.waitingItem(line), shape)
        }
        return PackingSlip(
            deliveryId = delivery.id,
            trips = if (isUnpacking) tripsWithLoad(faces) else planTrips(faces, trolley),
            tripsDone = tripsDone,
            hereAlready = linesHereAlready(delivery).size,
            twice = delivery.lines.count { it.state == DeliveryLineState.TWICE },
            linesWithoutBook = delivery.linesWithoutBook().map { LineWithoutBook(it.id, it.text, it.state) },
            canBringBack = delivery.lines.count { it.state == DeliveryLineState.TAKEN },
        )
    }

    /** The load in the room stays the first trip until its last book has a place. Then the trolley brings the next one. */
    private fun tripsWithLoad(faces: List<BookFace>): List<Trip> {
        if (faces.isEmpty()) return emptyList()
        val waiting = faces.associateBy { it.itemId }
        if (load.flatten().none { it in waiting }) {
            if (load.isNotEmpty()) tripsDone++
            load = planTrips(faces, trolley).first().bundles.map { bundle -> bundle.map { it.itemId } }
        }
        val loaded = load.flatten().toSet()
        return listOf(Trip(load.map { bundle -> bundle.mapNotNull(waiting::get) })) + planTrips(faces.filter { it.itemId !in loaded }, trolley)
    }

    private companion object {
        /** The contract of `getBatch` asks for these pauses. */
        val BATCH_PAUSE = 2.seconds
        val COVER_PAUSE = 10.seconds
        const val MAX_COVER_FAILURES = 5
    }
}

/** The server refuses a list with one line that is too long. No ISBN is so long, so the start of the text is enough to find the line again. */
private fun String.asLine(): String =
    filter { !it.isISOControl() }.trim().take(LibraryLimits.DELIVERY_LINE_MAX_LENGTH).let { if (it.lastOrNull()?.isHighSurrogate() == true) it.dropLast(1) else it }.trim()

/** The user wrote the card of a line by hand. The list doesn't have to be the first one, because the card can wait for days. */
internal suspend fun LibraryStore.fillLine(lineId: String, editionId: String): Problem? {
    val delivery = state.value.library?.deliveries.orEmpty().find { delivery -> delivery.lines.any { it.id == lineId } }
    // Another device struck the line out, or gave it a book.
    val line = delivery?.lines?.find { it.id == lineId && it.recordId == null }
        ?: return Problem(ProblemKind.REJECTED, ClientMessages.refusalDeliveryChanged())
    // The correction opens the line, so that the result has an effect.
    val settled = SettledLine(lineId, correctedText = line.text, result = LineResult(line.text, DeliveryLineState.FOUND, editionId))
    return change(preview = { it }) { settleDelivery(delivery.id, listOf(settled)) }.toProblem()
}
