@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.library

import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.MessageView
import io.github.mr3zee.artlibrary.client.js.ProblemView
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.library.BookFace
import io.github.mr3zee.artlibrary.client.library.DeliveryCard
import io.github.mr3zee.artlibrary.client.library.DeliveryNotice
import io.github.mr3zee.artlibrary.client.library.DeliverySearch
import io.github.mr3zee.artlibrary.client.library.DeliveryState
import io.github.mr3zee.artlibrary.client.library.DeliveryViewModel
import io.github.mr3zee.artlibrary.client.library.LineWithoutBook
import io.github.mr3zee.artlibrary.client.library.PackingSlip
import io.github.mr3zee.artlibrary.client.library.TrolleyShape
import io.github.mr3zee.artlibrary.client.library.UnsentLists

/** @param gateway the one of the room with the books */
@JsExport
@JsName("createDeliveryViewModel")
fun createJsDeliveryViewModel(gateway: JsGateway): JsDeliveryViewModel =
    JsDeliveryViewModel(DeliveryViewModel(gateway.session.api.books, gateway.library))

/** See `DeliveryViewModel` in `shared/client` for the rules of the actions. */
@JsExport
@JsName("DeliveryViewModel")
class JsDeliveryViewModel internal constructor(private val model: DeliveryViewModel) :
    JsViewModel<DeliveryView>(model.toViewSource(DeliveryViews()::view)) {
    /** @param text the ISBNs, as the user wrote them */
    fun order(text: String) {
        model.order(text)
    }

    fun sendAgain() {
        model.sendAgain()
    }

    fun forgetUnsent() {
        model.forgetUnsent()
    }

    fun searchAgain() {
        model.searchAgain()
    }

    fun stop(deliveryId: String) {
        model.stop(deliveryId)
    }

    fun open() {
        model.open()
    }

    fun leave() {
        model.leave()
    }

    fun later() {
        model.later()
    }

    fun stepAside() {
        model.stepAside()
    }

    /** @param lineId `itemId` of a book on the slip. @param rowId the ID of a shelf, or [getCartRowId], or [getCrateRowId] */
    fun take(lineId: String, rowId: String, index: Int = Int.MAX_VALUE) {
        val place = when (rowId) {
            getCartRowId() -> ItemPlace.Cart
            getCrateRowId() -> ItemPlace.Crate
            else -> ItemPlace.OnShelf(rowId)
        }
        model.take(lineId, ItemTarget(place, index))
    }

    fun takeAllToWishlist() {
        model.takeAllToWishlist()
    }

    fun takeAllToShelf(shelfId: String) {
        model.takeAllToShelf(shelfId)
    }

    fun bringBack() {
        model.bringBack()
    }

    fun correct(lineId: String, text: String) {
        model.correct(lineId, text)
    }

    fun drop(lineIds: Array<String>) {
        model.drop(lineIds.toList())
    }

    fun sendBack() {
        model.sendBack()
    }

    fun dismissNotice() {
        model.dismissNotice()
    }
}

/** See `DeliveryState` in `shared/client`. */
@JsExport
class DeliveryView internal constructor(state: DeliveryState, val slip: PackingSlipView?) {
    val searches: Array<DeliverySearchView> = state.searches.map(::DeliverySearchView).toTypedArray()
    val card: DeliveryCardView? = state.card?.let(::DeliveryCardView)
    val isUnpacking: Boolean = state.isUnpacking
    val isChanging: Boolean = state.isChanging
    val searchProblem: ProblemView? = state.searchProblem?.let(::ProblemView)
    val unsent: UnsentListsView? = state.unsent?.let(::UnsentListsView)
    val notice: DeliveryNoticeView? = state.notice?.let(::DeliveryNoticeView)
}

/** @property done the lines with a result */
@JsExport
class DeliverySearchView internal constructor(search: DeliverySearch) {
    val deliveryId: String = search.deliveryId
    val done: Int = search.done
    val total: Int = search.total
}

/** See `DeliveryCard` in `shared/client`. */
@JsExport
class DeliveryCardView internal constructor(card: DeliveryCard) {
    val books: Int = card.books
    val linesWithoutBook: Int = card.linesWithoutBook
    val lists: Int = card.lists
}

/** See `PackingSlip` in `shared/client`. The slip stays the same object until it changes. */
@JsExport
class PackingSlipView internal constructor(slip: PackingSlip, val trips: Array<TripView>) {
    val deliveryId: String = slip.deliveryId
    val tripsDone: Int = slip.tripsDone
    val hereAlready: Int = slip.hereAlready
    val twice: Int = slip.twice
    val linesWithoutBook: Array<LineWithoutBookView> = slip.linesWithoutBook.map(::LineWithoutBookView).toTypedArray()
    val canBringBack: Int = slip.canBringBack
}

/** @property bundles from left to right, each with the books of one string. `itemId` of a book is the ID of its line. */
@JsExport
class TripView internal constructor(val bundles: Array<Array<BookView>>)

/** @property state `OPEN` while the search runs, `NOT_FOUND`, `NOT_AVAILABLE`, or `STOPPED` */
@JsExport
class LineWithoutBookView internal constructor(line: LineWithoutBook) {
    val lineId: String = line.lineId
    val text: String = line.text
    val state: String = line.state.name
}

@JsExport
class UnsentListsView internal constructor(unsent: UnsentLists) {
    val lines: Array<String> = unsent.lines.toTypedArray()
    val problem: ProblemView = ProblemView(unsent.problem)
}

/**
 * @property kind `NO_SPACE_IN_CRATE`, `CHANGED_ELSEWHERE`, or `NOT_SAVED`
 * @property lineId the book of `NO_SPACE_IN_CRATE`, or `null`
 */
@JsExport
class DeliveryNoticeView internal constructor(notice: DeliveryNotice) {
    val kind: String = when (notice) {
        is DeliveryNotice.NoSpaceInCrate -> "NO_SPACE_IN_CRATE"
        DeliveryNotice.ChangedElsewhere -> "CHANGED_ELSEWHERE"
        is DeliveryNotice.NotSaved -> "NOT_SAVED"
    }
    val lineId: String? = (notice as? DeliveryNotice.NoSpaceInCrate)?.lineId
    val message: MessageView = MessageView(notice.message)
}

/** The deck of the trolley. See `TrolleyShape` in `shared/client`. */
@JsExport
class TrolleyShapeView internal constructor(shape: TrolleyShape) {
    val spacesMm: Array<Int> = shape.spacesMm.toTypedArray()
    val bundleSize: Int = shape.bundleSize
}

@JsExport
fun getTrolleyShape(): TrolleyShapeView = TrolleyShapeView(TrolleyShape())

/** Returns the same objects for the slip and the books that didn't change, so React renders only the others. */
private class DeliveryViews {
    private var books = emptyMap<String, BookView>()
    private var slip: Pair<PackingSlip, PackingSlipView>? = null

    fun view(state: DeliveryState): DeliveryView {
        val next = state.slip
        if (next != slip?.first) {
            val old = books
            books = next?.books.orEmpty().associate { face -> face.itemId to (old[face.itemId]?.takeIf { it.face == face } ?: BookView(face)) }
            slip = next?.let { it to PackingSlipView(it, it.trips.map { trip -> TripView(trip.bundles.map(::viewsOf).toTypedArray()) }.toTypedArray()) }
        }
        return DeliveryView(state, slip?.second)
    }

    private fun viewsOf(bundle: List<BookFace>): Array<BookView> = bundle.map { books.getValue(it.itemId) }.toTypedArray()
}
