package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Messages
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.toProblem
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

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

    override fun onFirstSubscribe() {
        scope.launch { store.state.collect { show() } }
        scope.launch { store.load() }
    }

    /** Tells whether the crate has space for this book of the library. */
    fun fits(itemId: String): Boolean {
        val library = store.state.value.library ?: return false
        val book = library.bookFace(itemId, bookcase) ?: return false
        return layoutOf(library).fits(book)
    }

    /** Puts a book from a shelf or from the cart into the crate. It is out of the library then. A book without space stays at its place. */
    fun put(itemId: String) {
        val library = store.state.value.library ?: return
        if (library.item(itemId) == null) return
        if (!fits(itemId)) {
            val isFull = layoutOf(library).isFull
            update { it.copy(floor = it.floor.closed(), notice = CrateNotice.NoSpace(itemId, isFull)) }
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
            preview = { library -> if (library.cratedBook(itemId) == null) library else library.withMovedItem(itemId, target) },
            isSaved = { it.item(itemId) != null },
        ) { current ->
            // Another device took the book back or let it fall. A move now would only change its new place.
            val book = current.cratedBook(itemId) ?: throw GatewayException(Messages.CRATE_CHANGED, isSent = false)
            moveItem(itemId, book.from ?: target)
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

    /** The state keeps the books until the answer, so the room can let them fall after it. */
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
        if (this is ChangeResult.Rejected && (code == ApiErrorCode.CRATE_CHANGED || message == Messages.CRATE_CHANGED)) CrateNotice.ChangedElsewhere
        else toProblem()?.let(CrateNotice::NotSaved)

    private fun Library.hasNone(ids: List<String>) = ids.all { item(it) == null && cratedBook(it) == null }

    private fun ajarIds(): List<String> = (state.value.floor as? CrateFloor.Ajar)?.itemIds.orEmpty()

    private fun fallingIds(): List<String> = (state.value.floor as? CrateFloor.Falling)?.itemIds.orEmpty()

    /** The floor stays open while the books fall. */
    private fun CrateFloor.closed(): CrateFloor = if (this is CrateFloor.Ajar) CrateFloor.Closed else this

    private fun layoutOf(library: Library): CrateLayout = shape.arrange(library.crate.map { library.bookFace(it.item, bookcase) })

    /** The library changed. */
    private fun show() {
        val shown = library
        val next = store.state.value.library
        if (next == null || shown != null && shown.accountId != next.accountId) {
            // The next reader must not see the books of the last one.
            library = null
            faces = BookFaces(bookcase)
            mutableState.value = CrateState(shape)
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
        val next = store.state.value.library
        if (next == null || next === library || state.floor is CrateFloor.Falling) {
            mutableState.value = state
            return
        }
        library = next
        faces = faces.updateCrate(next)
        val layout = shape.arrange(next.crate.map { checkNotNull(faces[it.item.id]) })
        val books = next.crate.zip(layout.slots) { crated, slot ->
            val origin = crated.from?.let { target ->
                CrateOrigin(target, shelfName = next.shelves.find { it.id == (target.place as? ItemPlace.OnShelf)?.shelfId }?.name)
            }
            CrateBook(checkNotNull(faces[crated.item.id]), slot, origin, crated.item.privateNotes, crated.item.crossedOutNotes)
        }
        mutableState.value = state.copy(books = books, isFull = layout.isFull)
    }
}
