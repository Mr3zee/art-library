package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.domain.ShelfSort

/**
 * The bookcase, the cart next to it, and the feather duster.
 *
 * @property shape the size of the furniture
 * @property hasCart false: a friend doesn't show the wishlist, so no cart stands there
 * @property held the book in the hand of the user, or `null`
 * @property lastTidyUp the last use of the duster, or `null`
 * @property refusedTurn the last turn that had no space, until the next action with a book
 * @property problem the reason why the last turn wasn't saved. The book has its old position again.
 * @property canTryAgain [BookcaseViewModel.tryAgain] can do this turn again
 * @property lastPlaced the last book that the user dropped or added, at the place where it is now, or `null`
 */
data class BookcaseState(
    val loading: Loading = Loading.NotStarted,
    val shelves: List<BookRow> = emptyList(),
    val cart: BookRow = BookRow(ItemPlace.Cart, name = "", books = emptyList(), boards = 1),
    val shape: BookcaseShape = BookcaseShape(),
    val hasCart: Boolean = true,
    val held: HeldBook? = null,
    val duster: Duster = Duster.OnHook,
    val lastTidyUp: TidyUp? = null,
    val refusedTurn: RefusedTurn? = null,
    val problem: Problem? = null,
    val canTryAgain: Boolean = false,
    val lastPlaced: BookLocation? = null,
    val notice: Notice? = null,
    val libraryNumber: Int = 0,
) {
    fun row(place: ItemPlace): BookRow? = if (place == ItemPlace.Cart) cart else shelves.find { it.place == place }
}

/**
 * The size of the bookcase and of the cart in millimeters. The furniture is a physical object: its shape doesn't depend
 * on a screen, so a book has the same place on each device. Only the user changes the place of a book (P-037).
 *
 * @property bays the named shelves fill the bays in turn
 * @property boardMm the inner width of a board
 * @property visibleBoards the boards between the cornice and the base
 * @property spaceMm the height between two boards
 * @property canSpaceMm the same height in the film room. Its cans are lower than the books, so it has lower rows in furniture of the same size.
 */
data class BookcaseShape(
    val bays: Int = 2,
    val boardMm: Double = 440.0,
    val visibleBoards: Int = 2,
    val spaceMm: Int = 268,
    val canSpaceMm: Int = 205,
    val cartBoardMm: Double = 186.0,
) {
    /** A book needs some free space above it, so that a hand can take it out. */
    val tallestBookMm: Int get() = spaceMm - HAND_MM

    /** The height that a stack of books or of film cans can have between two boards. */
    fun tallestStackMm(isCan: Boolean): Int = (if (isCan) canSpaceMm else spaceMm) - STACK_AIR_MM

    private companion object {
        const val HAND_MM = 6
    }
}

/**
 * The books of a named shelf or of the cart, on one or more boards.
 *
 * @property books in the order of the list. While the user holds a book, the held book is at the place
 * where it would land. When it can't land anywhere, no row has it.
 * @property hasHandOrder [BookcaseViewModel.restoreOrder] can bring back the order that the user made by hand
 */
data class BookRow(
    val place: ItemPlace,
    val name: String,
    val books: List<PlacedBook>,
    val boards: Int,
    val hasHandOrder: Boolean = false,
)

/**
 * @property index the position in the row
 * @property number is different for each time that the user puts a book somewhere
 */
data class BookLocation(val itemId: String, val place: ItemPlace, val board: Int, val index: Int, val number: Int)

data class PlacedBook(val face: BookFace, val slot: BookSlot)

/**
 * @property origin the place where the user took the book
 * @property target the place where the book lands, or `null` when the book goes back to [origin]
 * @property position the user turned the book in the hand to this position. `null`: the book keeps its position, or goes on the stack below it.
 * @property isRefused the hand is over the cart, but a book with a line on its card can't be on the cart: a read or an opinion
 */
data class HeldBook(
    val face: BookFace,
    val origin: ItemTarget,
    val target: ItemTarget?,
    val isRefused: Boolean = false,
    val position: ItemPosition? = null,
)

/**
 * A book kept its position, because its board has too little free space for the new one (P-158).
 *
 * @property position the position that the book didn't get
 * @property board the number of the board in the shelf, from 0 at the top
 * @property missingMm `null`: a long travel case is too deep to show its front, so no free space helps
 * @property number is different for each refusal
 */
data class RefusedTurn(val itemId: String, val shelfId: String, val board: Int, val position: ItemPosition, val missingMm: Int?, val number: Int)

sealed interface Duster {
    data object OnHook : Duster
    data object InHand : Duster

    /** The duster offers the sort orders for this shelf. */
    data class OverShelf(val shelfId: String) : Duster
}

/**
 * @property sort `null`: the shelf got the order back that the user made by hand
 * @property number is different for each tidy-up
 * @property isSaved the server has the new order
 */
data class TidyUp(val shelfId: String, val sort: ShelfSort?, val number: Int, val isSaved: Boolean = false)

/** A message that stays in the room until [BookcaseViewModel.dismissNotice] or the next action. */
sealed interface Notice {
    val text: String

    /** The cart didn't take a book that has reads or an opinion. */
    data class CartRefused(val title: String) : Notice {
        override val text: String get() = "This book has a line on its card, so it stays in the library."
    }

    data class NotSaved(override val text: String) : Notice
}

enum class CarryDirection { LEFT, RIGHT, UP, DOWN }
