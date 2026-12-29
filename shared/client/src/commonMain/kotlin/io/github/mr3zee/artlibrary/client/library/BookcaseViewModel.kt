package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemPose
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.ItemTray
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.TakeFromDeliveryRequest
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Drafts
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
    private var stored: Library? = null

    /** The library of the store. A held book from the trolley is one of its items too, but on no shelf. */
    private var library: Library? = null

    /** The held book when it comes from the crate. */
    private var cratedId: String? = null

    /** The held book when it comes from the trolley. */
    private var waitingId: String? = null
    private val rows = BookcaseRows(shape)
    private val faces get() = rows.faces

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
     * Takes a book from a shelf, from the cart, out of the crate, or from the trolley. A book from the crate first aims at its old place. Without this
     * place, it has no target until the user carries it to a shelf. A book from the trolley has no target either.
     */
    fun pickUp(itemId: String) {
        val library = library ?: return
        if (state.value.held != null) return
        library.deliveryOfWaiting(itemId)?.let { delivery ->
            val face = library.bookFace(delivery.waitingItem(delivery.lines.first { it.id == itemId }), shape)
            update { it.copy(held = HeldBook(face, origin = null, target = null), duster = Duster.OnHook, notice = null) }
            return
        }
        val crated = library.cratedBook(itemId)
        val item = library.item(itemId) ?: crated?.item ?: return
        val tray = if (item.place == ItemPlace.Cart) library.trays?.get(itemId)?.let { ItemTray(it) } else null
        val origin = ItemTarget(item.place, library.itemIds(item.place).orEmpty().indexOf(itemId), tray = tray)
        val target = if (crated == null) origin else crated.from?.let { library.withTray(it.copy(index = it.index.coerceAtMost(library.sizeOf(it.place))), library.bookFace(item, shape), shape) }
        update { it.copy(held = HeldBook(library.bookFace(item, shape), origin, target), duster = Duster.OnHook, notice = null) }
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
        val ids = library?.itemIds(place)?.minus(held.face.itemId) ?: return
        val trays = traysWithout(held)
        val slots = rows.arrange(place, ids, trays)
        val landing = rows.landingAt(slots, board, offsetMm, held.face)
        aim(place, if (place == ItemPlace.Cart && trays != null) landing.copy(tray = rows.trayOf(board, slots, trays)) else landing)
    }

    /** The trays of the wishlist without the held book. */
    private fun traysWithout(held: HeldBook): Map<String, Int>? = library?.trays?.minus(held.face.itemId)

    private fun wheelFor(held: HeldBook): WishlistTrays? = library?.trays?.let { trays -> WishlistTrays(trays, held.face, shape.cartBoardMm) { rows.faces[it] } }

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
            held.origin != null && held.origin.place != ItemPlace.Crate -> held.origin
            else -> {
                // The first step out of the crate or from the trolley goes to a shelf. The next one moves the book from there.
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
        if (from.place == ItemPlace.Cart) return carryAlongWheel(held, from, step)
        val slots = rows.arrange(from.place, library?.itemIds(from.place).orEmpty() - held.face.itemId)
        val isOnStack = from.pose is ItemPose.StackOf || (from.pose == null && slots.any { it.index == from.index - 1 && isInStackOf(it) })
        val now = Landing(from.index, onItemId = "".takeIf { isOnStack }).order
        val landings = rows.landings(slots, held.face)
        val next = if (step < 0) landings.lastOrNull { it.order < now } else landings.firstOrNull { it.order > now }
        aim(from.place, next ?: landings.minBy { abs(it.order - now) })
    }

    /** The end of a tray and the start of the next one are two places, but they are the same position in the list. */
    private fun carryAlongWheel(held: HeldBook, from: ItemTarget, step: Int) {
        val wheel = wheelFor(held) ?: return
        val places = (0..wheel.last).flatMap { tray -> (0..wheel.sizeOf(tray)).map { Landing(wheel.startOf(tray) + it, tray = tray) } }
        val tray = from.tray
        // From one place to the next one, either the index or the tray gets larger by 1. A thing on a new tray was at the end of the tray before it.
        val now = from.index + (tray?.number ?: 0) - if (tray?.opened == tray?.number && tray != null) 1 else 0
        val further = if (step < 0) places.filter { it.index + (it.tray ?: 0) < now }.reversed() else places.filter { it.index + (it.tray ?: 0) > now }
        for (landing in further) {
            // At the end of a full tray, the thing crosses to the next one, and it can be there already.
            if (targetAt(ItemPlace.Cart, landing, held, held.position) == held.target) continue
            aim(ItemPlace.Cart, landing)
            return
        }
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
            val slots = rows.arrange(row.place, library?.itemIds(row.place).orEmpty() - held.face.itemId, traysWithout(held).takeIf { row.place == ItemPlace.Cart })
            // An empty tray of the wheel between two others is a place too.
            val used = if (row.place == ItemPlace.Cart) (0..(slots.lastOrNull()?.board ?: 0)).map { row.place to it } else slots.map { row.place to it.board }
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
        val target = targetAt(place, landing, held, position)
        val next = held.copy(target = target.takeUnless { isRefused }, isRefused = isRefused, position = position)
        if (next != held) update { it.copy(held = next) }
    }

    private fun targetAt(place: ItemPlace, landing: Landing, held: HeldBook, position: ItemPosition?): ItemTarget {
        val wheel = if (place == ItemPlace.Cart) wheelFor(held) else null
        if (wheel == null) return ItemTarget(place, landing.index, poseAt(place, landing, held.face, position))
        return if (landing.tray == null) wheel.targetAt(landing.index) else wheel.targetAt(landing.tray, landing.index)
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
     * The board makes space for the new width as it does for a dropped book: its last books go to the next board (P-184).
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
        val position = face.positionAfter(face.position)
        if (position == face.position) {
            val refusal = RefusedTurn(itemId, place.shelfId, (state.value.refusedTurn?.number ?: 0) + 1)
            update { it.copy(refusedTurn = refusal, notice = null) }
            return
        }
        own.turnProblem = null
        update { it.copy(notice = null) }
        saveTurn(itemId, turnTarget(slots, face, place, position), position)
        // The room follows the book to its board, as after a drop.
        store.markPlaced(itemId)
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
        if (held.origin == null) {
            take(itemId, target)
            store.markPlaced(itemId)
            release(notice)
            return
        }
        // The preview starts before the hand opens. Otherwise the book is at its old place for a moment.
        change({ it.withMovedItem(itemId, target) }) { moveItem(itemId, target) }
        store.markPlaced(itemId)
        release(notice)
    }

    /** A new item stands (see [TakeFromDeliveryRequest]). When the user put it on a stack or turned it in the hand, a second change follows. */
    private fun take(lineId: String, target: ItemTarget) {
        val deliveryId = stored?.deliveryOfWaiting(lineId)?.id ?: return
        change(
            preview = { it.withTakenBook(lineId, target) },
            onSaved = { if (target.pose != null) change({ it.withMovedItem(lineId, target) }) { moveItem(lineId, target) } },
        ) { takeFromDelivery(deliveryId, TakeFromDeliveryRequest(listOf(lineId), target.copy(pose = null))).change }
    }

    /** Puts the held book back to the place where the user took it. A book from the crate or from the trolley goes back there. */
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
            val message = when (val result = store.change(preview, send)) {
                is ChangeResult.Saved -> {
                    onSaved()
                    return@launch
                }

                ChangeResult.Unknown -> ClientMessages.problemUnconfirmed()
                is ChangeResult.Rejected -> when (result.code) {
                    ApiErrorCode.ITEM_HAS_READS, ApiErrorCode.SHELF_CHANGED, ApiErrorCode.NOT_FOUND ->
                        ClientMessages.problemChangedElsewhere()

                    ApiErrorCode.DELIVERY_CHANGED -> ClientMessages.refusalDeliveryChanged()
                    else -> result.message
                }
            }
            update { it.copy(notice = Notice.NotSaved(message)) }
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
        // The hand is empty when another action or another device moved the held book into the crate or out of it, or gave a waiting book its place.
        val wanted = changed.held?.takeIf {
            val id = it.face.itemId
            if (it.origin == null) stored.library?.deliveryOfWaiting(id) != null
            else (it.origin.place == ItemPlace.Crate) == (stored.library?.cratedBook(id) != null)
        }
        val nextCratedId = wanted?.face?.itemId?.takeIf { wanted.origin?.place == ItemPlace.Crate }
        val nextWaitingId = wanted?.face?.itemId?.takeIf { wanted.origin == null }
        if (stored.library !== this.stored || nextCratedId != cratedId || nextWaitingId != waitingId) {
            this.stored = stored.library
            library = if (nextWaitingId == null) stored.library else stored.library?.withWaitingItem(nextWaitingId)
            cratedId = nextCratedId
            waitingId = nextWaitingId
            rows.updateFaces(library, nextCratedId)
        }
        val held = wanted?.let(rows::refreshed)
        val next = changed.copy(loading = stored.loading, held = held, libraryNumber = stored.number, problem = own.turnProblem, canTryAgain = own.turnRetry != null)
        val library = library?.let { library ->
            when {
                held == null -> library
                held.target == null -> library.withoutItem(held.face.itemId)
                else -> library.withMovedItem(held.face.itemId, held.target.inHand)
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
