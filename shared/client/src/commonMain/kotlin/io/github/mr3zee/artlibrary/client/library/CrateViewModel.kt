package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.items.card
import io.github.mr3zee.artlibrary.client.items.recordOf
import io.github.mr3zee.artlibrary.client.items.row
import io.github.mr3zee.artlibrary.client.items.seasonsWith
import io.github.mr3zee.artlibrary.client.toProblem
import io.github.mr3zee.artlibrary.domain.ItemKind
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** Nobody sees this text. The state gets [CrateNotice.ChangedElsewhere] for it. */

/**
 * The crate. A book goes in with [put] and comes back with [takeBack].
 *
 * To delete the books for good, the user does two steps: [openFloor], then [empty] or [dropOne]. The second step sends exactly the books that the
 * first one showed. When the crate changes between the two steps, the floor closes. An unknown result is never sent again.
 */
class CrateViewModel(
    private val store: LibraryStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val shape: CrateShape = CrateShape(),
    private val bookcase: BookcaseShape = BookcaseShape(),
) : ViewModel<CrateState>(CrateState(shape), dispatcher) {
    private var library: Library? = null
    private var faces = BookFaces(bookcase)
    private var falls = 0

    /** The state has books that the library doesn't have any more, because they fall. */
    private var hasKeptBooks = false

    override fun onFirstSubscribe() {
        scope.launch { store.state.collect { show() } }
        scope.launch { store.load() }
    }

    /** Tells whether the crate has space for this book of the library. */
    fun fits(itemId: String): Boolean {
        val library = store.state.value.library ?: return false
        val book = library.bookFace(itemId, bookcase) ?: return false
        return layoutOf(library).fits(book.folded)
    }

    /** Puts a book from a shelf or from the cart into the crate. It is out of the library then. A book without space stays at its place. */
    fun put(itemId: String) {
        val library = store.state.value.library ?: return
        val item = library.item(itemId) ?: return
        if (!fits(itemId)) {
            val isFull = layoutOf(library).isFull
            update { it.copy(floor = it.floor.closed(), notice = CrateNotice.NoSpace(itemId, item.kind, isFull)) }
            return
        }
        val seen = library.itemIds(ItemPlace.Crate).orEmpty()
        change(
            preview = { it.withItemInCrate(itemId) },
            isSaved = { it.cratedBook(itemId) != null },
        ) { current ->
            // With fewer books than the user saw, the book fits too. With an unknown one, the server refuses the call.
            val now = current.itemIds(ItemPlace.Crate).orEmpty()
            putInCrate(itemId, if (seen.containsAll(now)) now else seen)
        }
    }

    /** Puts a book back to its old place. Without this place, the user must carry the book to a shelf. */
    fun takeBack(itemId: String) {
        val crated = store.state.value.library?.cratedBook(itemId) ?: return
        if (itemId in fallingIds()) return
        val target = crated.from
        if (target == null) {
            update { it.copy(floor = it.floor.closed(), notice = CrateNotice.ShelfIsGone(itemId)) }
            return
        }
        change(
            preview = { library -> if (library.cratedBook(itemId) == null) library else library.withMovedItem(itemId, library.withTrayOf(itemId, target)) },
            isSaved = { it.item(itemId) != null },
        ) { current ->
            // Another device took the book back or let it fall. A move now would only change its new place.
            val book = current.cratedBook(itemId) ?: throw GatewayException("The item left the crate.", isSent = false, reason = ClientMessages.crateChanged())
            moveItem(itemId, current.withTrayOf(itemId, book.from ?: target))
        }
        store.markPlaced(itemId)
    }

    /**
     * The first step. The floor opens a little and stays so until the second step or [closeFloor].
     *
     * @param itemId only the floor under this book opens. Without a value, it opens under all books.
     */
    fun openFloor(itemId: String? = null) {
        val all = store.state.value.library?.itemIds(ItemPlace.Crate).orEmpty()
        val ids = if (itemId == null) all else all.filter { it == itemId }
        if (ids.isEmpty() || state.value.floor is CrateFloor.Falling) return
        update { it.copy(floor = CrateFloor.Ajar(ids), notice = null) }
    }

    /** The books stay. After the second step, it is too late. */
    fun closeFloor() {
        update { it.copy(floor = it.floor.closed()) }
    }

    /** The second step for all books. Without the first step, it does nothing. */
    fun empty() {
        val ids = ajarIds()
        if (ids.isNotEmpty() && ids.toSet() == state.value.books.map { it.face.itemId }.toSet()) letFall(ids)
    }

    /** The second step for one book. Without the first step for exactly this book, it does nothing. */
    fun dropOne(itemId: String) {
        if (ajarIds() == listOf(itemId)) letFall(listOf(itemId))
    }

    fun dismissNotice() {
        update { it.copy(notice = null) }
    }

    /** The state keeps the books until it has the fall, so the room can let them fall then. */
    private fun letFall(ids: List<String>) {
        val falling = CrateFloor.Falling(ids)
        update { it.copy(floor = falling, notice = null) }
        scope.launch {
            val result = store.change(preview = { it }) { emptyCrate(ids) }
            // The session of the user ended.
            if (state.value.floor !== falling) return@launch
            val hasFallen = result is ChangeResult.Saved || result is ChangeResult.Unknown && store.state.value.current?.hasNone(ids) == true
            update {
                if (hasFallen) it.copy(floor = CrateFloor.Closed, lastFall = CrateFall(ids, ++falls))
                else it.copy(floor = CrateFloor.Closed, notice = result.toNotice())
            }
        }
    }

    private fun change(preview: (Library) -> Library, isSaved: (Library) -> Boolean, send: suspend LibraryApi.(Library) -> LibraryChange) {
        val account = store.state.value.library?.accountId
        update { it.copy(floor = it.floor.closed(), notice = null) }
        scope.launch {
            val result = store.change(preview, send)
            val current = store.state.value
            if (current.library == null || current.library.accountId != account) return@launch
            if (result is ChangeResult.Unknown && current.current?.let(isSaved) == true) return@launch
            result.toNotice()?.let { notice -> update { it.copy(notice = notice) } }
        }
    }

    private fun ChangeResult.toNotice(): CrateNotice? =
        if (this is ChangeResult.Rejected && (code == ApiErrorCode.CRATE_CHANGED || message == ClientMessages.crateChanged())) CrateNotice.ChangedElsewhere
        else toProblem()?.let(CrateNotice::NotSaved)

    private fun Library.hasNone(ids: List<String>) = ids.all { item(it) == null && cratedBook(it) == null }

    private fun ajarIds(): List<String> = (state.value.floor as? CrateFloor.Ajar)?.itemIds.orEmpty()

    private fun fallingIds(): List<String> = (state.value.floor as? CrateFloor.Falling)?.itemIds.orEmpty()

    /** The floor stays open while the books fall. */
    private fun CrateFloor.closed(): CrateFloor = if (this is CrateFloor.Ajar) CrateFloor.Closed else this

    /** On the wishlist, the book goes to a tray with space. */
    private fun Library.withTrayOf(itemId: String, target: ItemTarget): ItemTarget =
        cratedBook(itemId)?.let { withTray(target, bookFace(it.item, bookcase), bookcase) } ?: target

    private fun layoutOf(library: Library): CrateLayout = shape.arrange(library.crate.map { library.bookFace(it.item, bookcase).folded })

    /** The library changed. */
    private fun show() {
        val shown = library
        val next = store.state.value.library
        if (next == null || shown != null && shown.accountId != next.accountId) {
            // The next reader must not see the books of the last one.
            library = null
            faces = BookFaces(bookcase)
            hasKeptBooks = false
            mutableState.value = CrateState(shape, libraryNumber = store.state.value.number)
        }
        if (next == null || next === shown) return
        update { state ->
            val ids = next.itemIds(ItemPlace.Crate).orEmpty()
            val ajar = (state.floor as? CrateFloor.Ajar)?.itemIds ?: return@update state
            val isAll = ajar.toSet() == state.books.map { it.face.itemId }.toSet()
            val isSame = if (isAll) ids.toSet() == ajar.toSet() else ids.containsAll(ajar)
            if (isSame) state else state.copy(floor = CrateFloor.Closed, notice = CrateNotice.ChangedElsewhere)
        }
    }

    /** Changes the state and takes the books from the store. */
    private fun update(change: (CrateState) -> CrateState) {
        val state = change(state.value)
        val stored = store.state.value
        val next = stored.library
        val isFalling = state.floor is CrateFloor.Falling
        // After a fall, the books that the state kept must go.
        if (next == null || next === library && !hasKeptBooks) {
            mutableState.value = state
            return
        }
        library = next
        faces = faces.updateCrate(next)
        val crated = next.crate.map { crated ->
            val origin = crated.from?.let { target ->
                CrateOrigin(target, shelfName = next.shelves.find { it.id == (target.place as? ItemPlace.OnShelf)?.shelfId }?.name)
            }
            val item = crated.item
            CrateBook(
                face = checkNotNull(faces[item.id]).folded,
                slot = CrateSlot(item.id, offsetMm = 0.0, thicknessMm = 0),
                origin = origin,
                privateNotes = item.privateNotes,
                crossedOutNotes = item.crossedOutNotes,
                seasons = next.cratedSeasons(item),
            )
        }.toMutableList()
        // The server deleted the books, but the room can't let them fall before the state has the fall.
        val kept = if (isFalling) fallingBooksWithout(crated.map { it.face.itemId }) else emptyList()
        for ((index, book) in kept) crated.add(index.coerceAtMost(crated.size), book)
        hasKeptBooks = kept.isNotEmpty()
        val layout = shape.arrange(crated.map { faceOf(it) })
        val books = crated.zip(layout.slots) { book, slot -> book.copy(face = faceOf(book).pressedTo(slot.thicknessMm), slot = slot) }
        mutableState.value = state.copy(books = books, isFull = layout.isFull, libraryNumber = stored.number)
    }

    private fun Library.cratedSeasons(item: LibraryItem): List<CratedSeason> {
        if (item.kind != ItemKind.SERIES) return emptyList()
        return item.seasonsWith(recordOf(item)).map { season ->
            CratedSeason(
                row = item.row(season, isOpen = false, isJustSeen = false).copy(offersFinish = false, offersWatchAgain = false),
                card = item.card(season.number, rubbingId = null, entry = null, notesDraft = null, offersFinish = false),
            )
        }
    }

    /** The falling books of the state that the crate of the library doesn't have any more, with their old positions. */
    private fun fallingBooksWithout(ids: List<String>): List<IndexedValue<CrateBook>> {
        val falling = fallingIds()
        return state.value.books.withIndex().filter { (_, book) -> book.face.itemId in falling && book.face.itemId !in ids }
    }

    /** The books that fell have only the face of the state. */
    private fun faceOf(book: CrateBook): BookFace = faces[book.face.itemId]?.folded ?: book.face

    private fun BookFace.pressedTo(thicknessMm: Int): BookFace =
        if (look.thicknessMm == thicknessMm) this else copy(look = look.copy(thicknessMm = thicknessMm))
}
