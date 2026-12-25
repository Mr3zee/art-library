package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemPose
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.Messages
import io.github.mr3zee.artlibrary.client.ViewModel
import io.github.mr3zee.artlibrary.client.canPass
import io.github.mr3zee.artlibrary.domain.ShelfSort
import io.github.mr3zee.artlibrary.domain.TextOrder
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlin.math.abs

/**
 * The bookcase, the cart, and the feather duster.
 *
 * The user moves a book in three steps: [pickUp], then [carryOver] or [carry], then [drop] or [putBack]. [turn] changes how a book is on its shelf.
 *
 * @param textOrder the alphabet for the tidy-up
 * @param drafts keeps the problem of a turn, and the work that saves it
 */
class BookcaseViewModel(
    private val store: LibraryStore,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    private val shape: BookcaseShape = BookcaseShape(),
    private val textOrder: TextOrder = TextOrder.LATIN,
    private val drafts: Drafts = Drafts(dispatcher),
) : ViewModel<BookcaseState>(BookcaseState(shape = shape), dispatcher) {
    private val own = drafts.ofRoom(store)
    private var library: Library? = null

    /** The held book when it comes from the crate. */
    private var cratedId: String? = null
    private val rows = BookcaseRows(shape)
    private val faces get() = rows.faces

    private var refusals = 0

    /** The boards don't disappear while the user holds a book. Otherwise the shelves move under the hand. */
    private var minBoards: Map<ItemPlace, Int> = emptyMap()

    override fun onFirstSubscribe() {
        scope.launch { store.state.collect { update { it } } }
        scope.launch { drafts.changes.collect { update { it } } }
        scope.launch { store.load() }
    }

    /** Loads the library again, for example after a failure or to get the changes from another device. */
    fun reload() {
        update { it.copy(notice = null) }
        scope.launch { store.refresh() }
    }

    /**
     * Takes a book from a shelf, from the cart, or out of the crate. A book from the crate first aims at its old place. Without this place, it has
     * no target until the user carries it to a shelf.
     */
    fun pickUp(itemId: String) {
        val library = library ?: return
        if (state.value.held != null) return
        val crated = library.cratedBook(itemId)
        val item = library.item(itemId) ?: crated?.item ?: return
        val origin = ItemTarget(item.place, library.itemIds(item.place).orEmpty().indexOf(itemId))
        val target = if (crated == null) origin else crated.from?.let { it.copy(index = it.index.coerceAtMost(library.sizeOf(it.place))) }
        update { it.copy(held = HeldBook(library.bookFace(item, shape), origin, target), duster = Duster.OnHook, notice = null, refusedTurn = null) }
    }

    private fun Library.sizeOf(place: ItemPlace): Int = itemIds(place).orEmpty().size

    /**
     * Moves the held book over a board.
     *
     * @param offsetMm the distance from the left end of the board to the center of the book
     */
    fun carryOver(place: ItemPlace, board: Int, offsetMm: Double) {
        val held = state.value.held ?: return
        // The boards are only on the shelves and on the cart. [CrateViewModel] has the crate.
        if (place == ItemPlace.Crate) return
        // Without the held book. Otherwise the gap for the book moves the books that decide its place.
        val slots = library?.itemIds(place)?.minus(held.face.itemId)?.let { rows.arrange(place, it) } ?: return
        aim(place, rows.landingAt(slots, board, offsetMm, held.face))
    }

    /** The held book isn't over a board. When the user drops it, it goes back. */
    fun carryAway() {
        val held = state.value.held ?: return
        if (held.target == null && !held.isRefused) return
        update { it.copy(held = held.copy(target = null, isRefused = false)) }
    }

    /** Moves the held book one step: to the next position, or to the nearest position on the next board. */
    fun carry(direction: CarryDirection) {
        val held = state.value.held ?: return
        val from = when {
            held.isRefused -> ItemTarget(ItemPlace.Cart, index = 0)
            held.target != null -> held.target
            held.origin.place != ItemPlace.Crate -> held.origin
            else -> {
                // The first step out of the crate goes to a shelf. The next one moves the book from there.
                val home = library?.cratedBook(held.face.itemId)?.from ?: state.value.shelves.firstOrNull()?.let { ItemTarget(it.place, index = 0) }
                home?.let { aim(it.place, Landing(it.index.coerceAtMost(library?.sizeOf(it.place) ?: 0))) }
                return
            }
        }
        when (direction) {
            CarryDirection.LEFT -> carryAside(from, step = -1)
            CarryDirection.RIGHT -> carryAside(from, step = 1)
            CarryDirection.UP -> carryToBoard(from, step = -1)
            CarryDirection.DOWN -> carryToBoard(from, step = 1)
        }
    }

    private fun carryAside(from: ItemTarget, step: Int) {
        val held = state.value.held ?: return
        val slots = rows.arrange(from.place, library?.itemIds(from.place).orEmpty() - held.face.itemId)
        val isOnStack = from.pose is ItemPose.StackOf || (from.pose == null && slots.any { it.index == from.index - 1 && isInStackOf(it) })
        val now = Landing(from.index, onItemId = "".takeIf { isOnStack }).order
        val landings = rows.landings(slots, held.face)
        val next = if (step < 0) landings.lastOrNull { it.order < now } else landings.firstOrNull { it.order > now }
        aim(from.place, next ?: landings.minBy { abs(it.order - now) })
    }

    /** The held book comes from the stack of this item. */
    private fun isInStackOf(slot: BookSlot): Boolean = state.value.held?.face?.stackId.let { it != null && it == rows.faces[slot.itemId]?.stackId }

    private fun carryToBoard(from: ItemTarget, step: Int) {
        val state = state.value
        val held = state.held ?: return
        val slot = state.row(from.place)?.books?.find { it.slot.index == from.index }?.slot
        val current = from.place to (slot?.board ?: 0)
        // The boards that have a book without the held one. An empty row has one board to land on.
        val boards = (state.shelves + state.cart).flatMap { row ->
            val used = rows.arrange(row.place, library?.itemIds(row.place).orEmpty() - held.face.itemId).map { row.place to it.board }
            (used.ifEmpty { listOf(row.place to 0) } + listOfNotNull(current.takeIf { it.first == row.place }))
                .distinct().sortedBy { it.second }
        }
        val center = (slot?.offsetMm ?: 0.0) + (slot?.widthMm ?: held.face.look.thicknessMm) / 2.0
        var next = boards.indexOf(current) + step
        while (next in boards.indices) {
            val (place, board) = boards[next]
            carryOver(place, board, center)
            if (this.state.value.held != held) return
            next += step
        }
    }

    private fun aim(place: ItemPlace, landing: Landing, position: ItemPosition? = state.value.held?.position) {
        val held = state.value.held ?: return
        val isRefused = place == ItemPlace.Cart && (held.face.reads.isNotEmpty() || held.face.opinion != null)
        val target = ItemTarget(place, landing.index, poseAt(place, landing, held.face, position))
        val next = held.copy(target = target.takeUnless { isRefused }, isRefused = isRefused, position = position)
        if (next != held) update { it.copy(held = next) }
    }

    /**
     * @param position the user turned the book to it in the hand, or `null`
     * @return `null` when the book keeps how it is on a shelf
     */
    private fun poseAt(place: ItemPlace, landing: Landing, face: BookFace, position: ItemPosition?): ItemPose? {
        if (place == ItemPlace.Cart) return null
        if (landing.onItemId != null && (position ?: ItemPosition.LYING) == ItemPosition.LYING) {
            // In its own stack, the book keeps the stack.
            return ItemPose.StackOf(landing.onItemId).takeUnless { face.stackId != null && rows.faces[landing.onItemId]?.stackId == face.stackId }
        }
        val next = position ?: face.position
        val ids = library?.itemIds(place).orEmpty() - face.itemId
        val isBesideOwnStack = face.stackId != null && listOf(landing.index - 1, landing.index).any { ids.getOrNull(it)?.let { id -> rows.faces[id]?.stackId } == face.stackId }
        return next.pose.takeIf { next != face.position || (next == ItemPosition.LYING && isBesideOwnStack) }
    }

    /**
     * Turns a book to its next position: standing, lying, face-out, and standing again (P-158). A lying book goes on the stack at its left, or it
     * starts a stack. A book that leaves a stack goes to the place after the stack.
     *
     * Without space, the book keeps its position, and [BookcaseState.refusedTurn] says why. The next turn then tries the position after it.
     */
    fun turn(itemId: String) {
        val held = state.value.held
        if (held != null) {
            if (held.face.itemId == itemId) turnInHand(held)
            return
        }
        val library = library ?: return
        val item = library.item(itemId) ?: return
        val place = item.place as? ItemPlace.OnShelf ?: return
        val face = rows.faces[itemId] ?: return
        val slots = rows.arrange(place, library.itemIds(place).orEmpty())
        val position = nextPosition(face)
        if (position == face.position) {
            refuse(itemId, place, slots.first { it.itemId == itemId }.board, ItemPosition.FACE_OUT, missingMm = null)
            return
        }
        val target = turnTarget(slots, face, place, position)
        val missingMm = rows.missingFor(slots, itemId, place, library.withMovedItem(itemId, target))
        if (missingMm != null) {
            refuse(itemId, place, slots.first { it.itemId == itemId }.board, position, missingMm)
            return
        }
        own.turnProblem = null
        update { it.copy(refusedTurn = null, notice = null) }
        saveTurn(itemId, target, position)
    }

    private fun saveTurn(itemId: String, target: ItemTarget, position: ItemPosition, isRetry: Boolean = false) {
        val preview = { library: Library -> library.withMovedItem(itemId, target) }
        val send: suspend LibraryApi.(Library) -> LibraryChange = { moveItem(itemId, target) }
        val isSaved = { library: Library -> library.item(itemId)?.let { it.place == target.place && it.position == position } == true }
        drafts.scope.launch {
            val problem = (if (isRetry) store.saveAgain(preview, send, isSaved) else store.save(preview, send, isSaved)) ?: return@launch
            own.turnProblem = problem
            if (problem.canPass) own.turnRetry = { saveTurn(itemId, target, position, isRetry = true) }
            drafts.touch()
        }
    }

    /** Does the failed turn again. Without [BookcaseState.canTryAgain], it does nothing. */
    fun tryAgain() {
        val retry = own.turnRetry ?: return
        dismissProblem()
        retry()
    }

    fun dismissProblem() {
        own.turnProblem = null
        update { it }
    }

    /** The position after the last one that had no space. It is the position of now when the item has no other one. */
    private fun nextPosition(face: BookFace): ItemPosition {
        val now = face.position
        val refused = state.value.refusedTurn?.takeIf { it.itemId == face.itemId }?.position
        return face.positionAfter(refused ?: now).let { if (it == now) face.positionAfter(it) else it }
    }

    private fun refuse(itemId: String, place: ItemPlace.OnShelf, board: Int, position: ItemPosition, missingMm: Int?) {
        val number = ++refusals
        update { it.copy(refusedTurn = RefusedTurn(itemId, place.shelfId, board, position, missingMm, number), notice = null) }
    }

    private fun turnTarget(slots: List<BookSlot>, face: BookFace, place: ItemPlace, position: ItemPosition): ItemTarget {
        val slot = slots.first { it.itemId == face.itemId }
        val stack = slots.filter { it.stackId != null && it.stackId == slot.stackId }
        if (position != ItemPosition.LYING) return ItemTarget(place, stack.lastOrNull()?.index ?: slot.index, position.pose)
        val left = slots.lastOrNull { it.index < slot.index }?.takeIf { it.board == slot.board && it.stackId != null }
        val leftStack = left?.let { slots.filter { it.stackId == left.stackId } }.orEmpty()
        val pose = if (left != null && rows.canLieOn(leftStack, face)) ItemPose.StackOf(left.itemId) else ItemPose.NewStack
        return ItemTarget(place, slot.index, pose)
    }

    /** The other items make space for a book in the hand, as they do when the user carries it to a full board (P-061). */
    private fun turnInHand(held: HeldBook) {
        val target = held.target ?: return
        if (target.place == ItemPlace.Cart) return
        val now = when (target.pose) {
            null -> held.face.position
            ItemPose.Standing -> ItemPosition.STANDING
            ItemPose.FaceOut -> ItemPosition.FACE_OUT
            ItemPose.NewStack, is ItemPose.StackOf -> ItemPosition.LYING
        }
        val slots = rows.arrange(target.place, library?.itemIds(target.place).orEmpty() - held.face.itemId)
        val onStack = rows.landings(slots, held.face).find { it.index == target.index && it.onItemId != null }
        val next = held.face.positionAfter(now)
        aim(target.place, onStack?.takeIf { next == ItemPosition.LYING } ?: Landing(target.index), next)
    }

    /** Puts the held book into its new place. An illegal place and the old place have the effect of [putBack]. */
    fun drop() {
        val held = state.value.held ?: return
        val target = held.target
        val notice = if (held.isRefused) Notice.CartRefused(held.face.title) else null
        if (target == null || target == held.origin) {
            release(notice)
            return
        }
        val itemId = held.face.itemId
        // The preview starts before the hand opens. Otherwise the book is at its old place for a moment.
        change({ it.withMovedItem(itemId, target) }) { moveItem(itemId, target) }
        store.markPlaced(itemId)
        release(notice)
    }

    /** Puts the held book back to the place where the user took it. A book from the crate goes back there. */
    fun putBack() {
        if (state.value.held != null) release(notice = null)
    }

    private fun release(notice: Notice?) {
        // The change of the book can be complete already and have its own notice.
        update { it.copy(held = null, notice = notice ?: it.notice) }
    }

    fun takeDuster() {
        if (library == null || state.value.held != null) return
        update { it.copy(duster = Duster.InHand, notice = null) }
    }

    /** Holds the duster over a shelf to select a sort order. */
    fun aimDuster(shelfId: String) {
        if (state.value.duster == Duster.OnHook || state.value.shelves.none { it.place.isShelf(shelfId) }) return
        update { it.copy(duster = Duster.OverShelf(shelfId)) }
    }

    fun hangDuster() {
        update { it.copy(duster = Duster.OnHook) }
    }

    /** Sorts the shelf under the duster and hangs the duster on its hook. */
    fun tidyUp(sort: ShelfSort) {
        val shelfId = (state.value.duster as? Duster.OverShelf)?.shelfId ?: return
        val place = ItemPlace.OnShelf(shelfId)
        update { it.copy(duster = Duster.OnHook, lastTidyUp = TidyUp(shelfId, sort, (it.lastTidyUp?.number ?: 0) + 1)) }
        val library = library ?: return
        val current = library.itemIds(place) ?: return
        val order = orderOf(place, sort)
        if (order(library) == current) {
            confirmTidyUp()
            return
        }
        change({ it.tidied(shelfId, order(it)) }, ::confirmTidyUp) { reorderShelf(shelfId, order(it)) }
    }

    /** Brings the order back that the user made by hand on the shelf under the duster, and hangs the duster on its hook. */
    fun restoreOrder() {
        val shelfId = (state.value.duster as? Duster.OverShelf)?.shelfId ?: return
        if (state.value.row(ItemPlace.OnShelf(shelfId))?.hasHandOrder != true) return
        update { it.copy(duster = Duster.OnHook, lastTidyUp = TidyUp(shelfId, sort = null, (it.lastTidyUp?.number ?: 0) + 1)) }
        change({ it.withHandOrder(shelfId) }, ::confirmTidyUp) { restoreShelfOrder(shelfId) }
    }

    /** The preview and the request usually get the same library, and a large shelf needs its order fast. */
    private fun orderOf(place: ItemPlace, sort: ShelfSort): (Library) -> List<String> {
        var last: Pair<Library, List<String>>? = null
        return { library ->
            last?.takeIf { it.first === library }?.second ?: library.order(place, sort).also { last = library to it }
        }
    }

    private fun confirmTidyUp() {
        update { it.copy(lastTidyUp = it.lastTidyUp?.copy(isSaved = true)) }
    }

    fun dismissNotice() {
        update { it.copy(notice = null) }
    }

    private fun change(
        preview: (Library) -> Library,
        onSaved: () -> Unit = {},
        send: suspend LibraryApi.(Library) -> LibraryChange,
    ) {
        scope.launch {
            val text = when (val result = store.change(preview, send)) {
                is ChangeResult.Saved -> {
                    onSaved()
                    return@launch
                }

                is ChangeResult.Unknown -> Messages.UNCONFIRMED
                is ChangeResult.Rejected -> when (result.code) {
                    ApiErrorCode.ITEM_HAS_READS, ApiErrorCode.SHELF_CHANGED, ApiErrorCode.NOT_FOUND ->
                        Messages.CHANGED_ELSEWHERE

                    else -> result.message
                }
            }
            update { it.copy(notice = Notice.NotSaved(text)) }
        }
    }

    private fun Library.order(place: ItemPlace, sort: ShelfSort): List<String> {
        val faces = faces.update(this)
        return sort.order(itemIds(place).orEmpty().mapNotNull { faces[it]?.toShelfBook() }, textOrder)
    }

    /** Changes the state, takes the current library from the store, and computes the changed rows again. */
    private fun update(change: (BookcaseState) -> BookcaseState) {
        val stored = store.state.value
        val changed = change(state.value)
        // The hand is empty when another action or another device moved the held book into the crate or out of it.
        val wanted = changed.held?.takeIf { (it.origin.place == ItemPlace.Crate) == (stored.library?.cratedBook(it.face.itemId) != null) }
        val nextCratedId = wanted?.face?.itemId?.takeIf { wanted.origin.place == ItemPlace.Crate }
        if (stored.library !== library || nextCratedId != cratedId) {
            library = stored.library
            cratedId = nextCratedId
            rows.updateFaces(stored.library, nextCratedId)
        }
        val held = wanted?.let(rows::refreshed)
        val next = changed.copy(loading = stored.loading, held = held, libraryNumber = stored.number, problem = own.turnProblem, canTryAgain = own.turnRetry != null)
        val library = library?.let { library ->
            when {
                held == null -> library
                held.target == null -> library.withoutItem(held.face.itemId)
                else -> library.withMovedItem(held.face.itemId, held.target)
            }
        }
        if (library == null) {
            // Before the first load, and after the session ends.
            rows.clear()
            mutableState.value = BookcaseState(loading = next.loading, shape = shape, libraryNumber = stored.number)
            return
        }
        if (held == null) minBoards = emptyMap()
        rows.update(library, held, minBoards)
        if (held != null) minBoards = (rows.shelves + rows.cart).associate { it.place to it.boards }
        mutableState.value = next.copy(
            shelves = rows.shelves,
            cart = rows.cart,
            lastPlaced = stored.lastPlaced?.let(rows::locate),
        )
    }
}

private val ItemPosition.pose: ItemPose
    get() = when (this) {
        ItemPosition.STANDING -> ItemPose.Standing
        ItemPosition.LYING -> ItemPose.NewStack
        ItemPosition.FACE_OUT -> ItemPose.FaceOut
    }

private fun ItemPlace.isShelf(shelfId: String) = this is ItemPlace.OnShelf && this.shelfId == shelfId
