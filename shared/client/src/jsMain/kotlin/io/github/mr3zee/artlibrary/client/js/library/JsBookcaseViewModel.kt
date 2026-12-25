@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.library

import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.client.js.JsGateway
import io.github.mr3zee.artlibrary.client.js.JsViewModel
import io.github.mr3zee.artlibrary.client.js.ProblemView
import io.github.mr3zee.artlibrary.client.js.toViewSource
import io.github.mr3zee.artlibrary.client.library.BookLocation
import io.github.mr3zee.artlibrary.client.library.BookRow
import io.github.mr3zee.artlibrary.client.library.BookcaseShape
import io.github.mr3zee.artlibrary.client.library.BookcaseState
import io.github.mr3zee.artlibrary.client.library.BookcaseViewModel
import io.github.mr3zee.artlibrary.client.library.CAN_STAND_MM
import io.github.mr3zee.artlibrary.client.library.CarryDirection
import io.github.mr3zee.artlibrary.client.library.Duster
import io.github.mr3zee.artlibrary.client.library.Loading
import io.github.mr3zee.artlibrary.client.library.MOST_IN_STACK
import io.github.mr3zee.artlibrary.client.library.Notice
import io.github.mr3zee.artlibrary.client.library.PlacedBook
import io.github.mr3zee.artlibrary.client.library.RefusedTurn
import io.github.mr3zee.artlibrary.client.library.STACK_AIR_MM
import io.github.mr3zee.artlibrary.client.library.TidyUp
import io.github.mr3zee.artlibrary.domain.ShelfSort
import io.github.mr3zee.artlibrary.domain.TextOrder

@JsExport
@JsName("createBookcaseViewModel")
fun createJsBookcaseViewModel(gateway: JsGateway, compare: ((String, String) -> Int)? = null): JsBookcaseViewModel =
    JsBookcaseViewModel(BookcaseViewModel(gateway.library, textOrder = compare?.let { TextOrder(it) } ?: TextOrder.LATIN, drafts = gateway.session.drafts))

/** The ID of the cart in [RowView.id] and in [JsBookcaseViewModel.carryOver]. */
@JsExport
fun getCartRowId(): String = CART_ROW_ID

/** See `BookcaseViewModel` in `shared/client` for the rules of the actions. */
@JsExport
@JsName("BookcaseViewModel")
class JsBookcaseViewModel internal constructor(private val model: BookcaseViewModel) :
    JsViewModel<BookcaseView>(model.toViewSource(BookcaseViews()::view)) {
    fun reload() {
        model.reload()
    }

    fun pickUp(itemId: String) {
        model.pickUp(itemId)
    }

    fun carryOver(rowId: String, board: Int, offsetMm: Double) {
        model.carryOver(if (rowId == CART_ROW_ID) ItemPlace.Cart else ItemPlace.OnShelf(rowId), board, offsetMm)
    }

    fun carryAway() {
        model.carryAway()
    }

    fun carryLeft() {
        model.carry(CarryDirection.LEFT)
    }

    fun carryRight() {
        model.carry(CarryDirection.RIGHT)
    }

    fun carryUp() {
        model.carry(CarryDirection.UP)
    }

    fun carryDown() {
        model.carry(CarryDirection.DOWN)
    }

    fun drop() {
        model.drop()
    }

    fun putBack() {
        model.putBack()
    }

    /** Turns a book to its next position: standing, lying, face-out, and standing again. See [BookcaseView.refusedTurn]. */
    fun turn(itemId: String) {
        model.turn(itemId)
    }

    fun takeDuster() {
        model.takeDuster()
    }

    fun aimDuster(shelfId: String) {
        model.aimDuster(shelfId)
    }

    fun hangDuster() {
        model.hangDuster()
    }

    /** @param sort `AUTHOR`, `TITLE`, `DATE`, `RATING`, or `COLOR` */
    fun tidyUp(sort: String) {
        model.tidyUp(ShelfSort.valueOf(sort))
    }

    /** Brings the order back that the user made by hand on the shelf under the duster. */
    fun restoreOrder() {
        model.restoreOrder()
    }

    /** Does the turn again that [BookcaseView.problem] is about. */
    fun tryAgain() {
        model.tryAgain()
    }

    fun dismissProblem() {
        model.dismissProblem()
    }

    fun dismissNotice() {
        model.dismissNotice()
    }
}

/**
 * @property isLoaded the room has a library. It can be out of date when [failure] isn't `null`.
 * @property failure the reason why the last load failed, or `null`
 * @property hasCart `false`: a friend doesn't show the wishlist, so the room has no cart. Always `true` for the own library.
 * @property heldItemId the book in the hand of the user, or `null`
 * @property isRefused the cart doesn't take the held book, because the book has a line on its card: a read or an opinion
 * @property hasTarget the held book has a place to land. The rows have the book at this place.
 * @property isDusterInHand the user took the duster from the hook
 * @property lastPlaced the last book that the user dropped or added, at the place where it is now, or `null`
 * @property refusedTurn the last turn that had no space, until the next action with a book, or `null`
 * @property problem the reason why the last turn wasn't saved, or `null`
 * @property canTryAgain `tryAgain` can do this turn again
 * @property dustedShelfId the shelf that the duster is over, or `null`
 * @property libraryNumber a [CrateView] with the same number shows the same library
 */
@JsExport
class BookcaseView internal constructor(state: BookcaseState, val shelves: Array<RowView>, val cart: RowView) {
    val isLoaded: Boolean = state.shelves.isNotEmpty()
    val isLoading: Boolean = state.loading == Loading.Running
    val failure: String? = (state.loading as? Loading.Failed)?.message
    val shape: ShapeView = ShapeView(state.shape)
    val hasCart: Boolean = state.hasCart
    val heldItemId: String? = state.held?.face?.itemId
    val isRefused: Boolean = state.held?.isRefused == true
    val hasTarget: Boolean = state.held?.target != null
    val isDusterInHand: Boolean = state.duster != Duster.OnHook
    val dustedShelfId: String? = (state.duster as? Duster.OverShelf)?.shelfId
    val lastTidyUp: TidyUpView? = state.lastTidyUp?.let(::TidyUpView)
    val lastPlaced: BookLocationView? = state.lastPlaced?.let(::BookLocationView)
    val refusedTurn: RefusedTurnView? = state.refusedTurn?.let(::RefusedTurnView)
    val problem: ProblemView? = state.problem?.let(::ProblemView)
    val canTryAgain: Boolean = state.canTryAgain
    val notice: NoticeView? = state.notice?.let(::NoticeView)
    val libraryNumber: Int = state.libraryNumber
}

/** The size of the furniture in millimeters. See `BookcaseShape` in `shared/client`. */
@JsExport
class ShapeView internal constructor(shape: BookcaseShape) {
    val bays: Int = shape.bays
    val boardMm: Double = shape.boardMm
    val visibleBoards: Int = shape.visibleBoards
    val spaceMm: Int = shape.spaceMm
    val canSpaceMm: Int = shape.canSpaceMm
    val cartBoardMm: Double = shape.cartBoardMm
}

/**
 * A named shelf or the cart.
 *
 * @property boards the number of boards, at least 1
 * @property books in the order of the shelf. A long series has one entry for each of its cases, see [BookView.caseNumber].
 * @property hasHandOrder `restoreOrder` can bring back the order that the user made by hand
 */
@JsExport
class RowView internal constructor(row: BookRow, val books: Array<PlacedBookView>) {
    val id: String = row.place.rowId
    val name: String = row.name
    val boards: Int = row.boards
    val hasHandOrder: Boolean = row.hasHandOrder
}

/** The numbers of a stack for the item kinds of the room. */
@JsExport
class StackRulesView internal constructor() {
    /** The largest number of items in one stack. */
    val most: Int = MOST_IN_STACK

    /** The space over a stack that stays free. */
    val airMm: Int = STACK_AIR_MM
}

@JsExport
fun getStackRules(): StackRulesView = StackRulesView()

/** The length of the board for a film can that shows its lid. */
@JsExport
fun getCanStandMm(): Int = CAN_STAND_MM

/**
 * @property board the number of the board in the row, from 0 at the top
 * @property offsetMm from the left end of the board to the left edge of the foot of the book
 * @property leanDegrees more than 0 when the book leans to the left
 * @property position `STANDING`, `LYING`, or `FACE_OUT`
 * @property stackId the lowest item of the stack that a lying book is in, also when it lies alone. `null` for the other positions.
 * @property belowMm the height of the items below a lying book
 */
@JsExport
class PlacedBookView internal constructor(placed: PlacedBook, val book: BookView) {
    val board: Int = placed.slot.board
    val offsetMm: Double = placed.slot.offsetMm
    val leanDegrees: Double = placed.slot.leanDegrees
    val position: String = placed.slot.position.name
    val stackId: String? = placed.slot.stackId
    val belowMm: Int = placed.slot.belowMm
}

/**
 * @property rowId the ID of the shelf, or [getCartRowId]
 * @property board the number of the board in the row, from 0 at the top
 * @property index the position on the shelf. A series with more than one case has one position.
 * @property number is different for each time that the user puts a book somewhere
 */
@JsExport
class BookLocationView internal constructor(location: BookLocation) {
    val itemId: String = location.itemId
    val rowId: String = location.place.rowId
    val board: Int = location.board
    val index: Int = location.index
    val number: Int = location.number
}

/**
 * A book kept its position, because its board has too little free space.
 *
 * @property position `STANDING`, `LYING`, or `FACE_OUT`: the position that the book didn't get
 * @property board the number of the board in the shelf, from 0 at the top
 * @property missingMm `null`: a long travel case is too deep to show its front, so no free space helps
 * @property number is different for each refusal
 */
@JsExport
class RefusedTurnView internal constructor(turn: RefusedTurn) {
    val itemId: String = turn.itemId
    val shelfId: String = turn.shelfId
    val board: Int = turn.board
    val position: String = turn.position.name
    val missingMm: Int? = turn.missingMm
    val number: Int = turn.number
}

/**
 * @property number is different for each tidy-up
 * @property isSaved the server has the new order
 * @property isByHand the shelf got the order back that the user made by hand
 */
@JsExport
class TidyUpView internal constructor(tidyUp: TidyUp) {
    val shelfId: String = tidyUp.shelfId
    val number: Int = tidyUp.number
    val isSaved: Boolean = tidyUp.isSaved
    val isByHand: Boolean = tidyUp.sort == null
}

/** @property isFromCart the cart shows the text. The other texts are about the whole library. */
@JsExport
class NoticeView internal constructor(notice: Notice) {
    val isFromCart: Boolean = notice is Notice.CartRefused
    val text: String = notice.text
}

private const val CART_ROW_ID = "cart"
internal const val CRATE_ROW_ID = "crate"

internal val ItemPlace.rowId: String
    get() = when (this) {
        is ItemPlace.OnShelf -> shelfId
        ItemPlace.Cart -> CART_ROW_ID
        ItemPlace.Crate -> CRATE_ROW_ID
    }

/** Returns the same objects for the rows and the books that didn't change, so React renders only the others. */
internal class BookcaseViews {
    private class CachedRow(val row: BookRow, val view: RowView, val books: Map<String, CachedBook>)
    private class CachedBook(val placed: PlacedBook, val view: PlacedBookView)

    private var rows = emptyMap<ItemPlace, CachedRow>()

    fun view(state: BookcaseState): BookcaseView {
        val old = rows
        rows = (state.shelves + state.cart).associate { row ->
            row.place to (old[row.place]?.takeIf { it.row === row } ?: cachedRow(row, old))
        }
        return BookcaseView(
            state,
            state.shelves.map { rows.getValue(it.place).view }.toTypedArray(),
            rows.getValue(ItemPlace.Cart).view,
        )
    }

    private fun cachedRow(row: BookRow, old: Map<ItemPlace, CachedRow>): CachedRow {
        val before = old[row.place]?.books.orEmpty()
        val books = row.books.map { placed ->
            val cached = before[placed.face.viewId]
            if (cached != null && cached.placed == placed) cached
            else {
                val book = cached?.takeIf { it.placed.face === placed.face }?.view?.book ?: BookView(placed.face)
                CachedBook(placed, PlacedBookView(placed, book))
            }
        }
        return CachedRow(row, RowView(row, books.map { it.view }.toTypedArray()), books.associateBy { it.placed.face.viewId })
    }
}
