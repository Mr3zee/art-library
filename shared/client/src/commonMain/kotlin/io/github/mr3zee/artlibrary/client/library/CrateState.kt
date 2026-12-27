package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.client.items.ItemCard
import io.github.mr3zee.artlibrary.client.items.SeasonRow
import io.github.mr3zee.artlibrary.api.library.CrossedOutLine
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.client.Problem

/**
 * The crate with the books that are out of the library. They wait there without a time limit, until the user takes them back or lets them fall.
 *
 * @property books the oldest one first. It stands at the right wall.
 * @property isFull not even the thinnest book fits. [CrateViewModel.fits] has the answer for one book.
 * @property lastFall the last books that the server deleted, or `null`
 * @property libraryNumber the [StoredLibrary.number] of the library that has these books
 */
data class CrateState(
    val shape: CrateShape = CrateShape(),
    val books: List<CrateBook> = emptyList(),
    val isFull: Boolean = false,
    val floor: CrateFloor = CrateFloor.Closed,
    val lastFall: CrateFall? = null,
    val notice: CrateNotice? = null,
    val libraryNumber: Int = 0,
)

/**
 * @property face as thick as the crate shows it, see [CrateSlot.thicknessMm]
 * @property origin the place where [CrateViewModel.takeBack] puts the book, or `null` when its shelf is gone
 * @property privateNotes only the owner sees them, so [BookFace] doesn't have them
 * @property crossedOutNotes the last crossed-out one is first
 * @property seasons the strip and the cards of a series. Empty for the other kinds.
 */
data class CrateBook(
    val face: BookFace,
    val slot: CrateSlot,
    val origin: CrateOrigin?,
    val privateNotes: String?,
    val crossedOutNotes: List<CrossedOutLine> = emptyList(),
    val seasons: List<CratedSeason> = emptyList(),
)

/** A season of a series in the crate. The user can only read its [card]. */
data class CratedSeason(val row: SeasonRow, val card: ItemCard)

/**
 * @property target the index is the old one. A shelf that has fewer books now puts the book at its end.
 * @property shelfName `null` for the cart
 */
data class CrateOrigin(val target: ItemTarget, val shelfName: String?) {
    val isFromCart: Boolean get() = target.place == ItemPlace.Cart
}

/** The boards under the books. Only a second, separate action of the user deletes the books. */
sealed interface CrateFloor {
    data object Closed : CrateFloor

    /** The room shows what will fall. There is no time limit. @property itemIds all books of the crate, or one of them */
    data class Ajar(val itemIds: List<String>) : CrateFloor

    /** The server has the call and didn't answer yet. The books are still in [CrateState.books]. */
    data class Falling(val itemIds: List<String>) : CrateFloor
}

/** @property number is different for each fall */
data class CrateFall(val itemIds: List<String>, val number: Int)

/** Something that the crate tells the user. */
sealed interface CrateNotice {
    val message: Message

    /** Nothing was sent, and the book is at its old place. */
    data class NoSpace(val itemId: String, val kind: ItemKind, val isFull: Boolean) : CrateNotice {
        override val message get() = when (kind) {
            ItemKind.BOOK -> if (isFull) ClientMessages.crateFull() else ClientMessages.crateNoSpace()
            ItemKind.FILM -> if (isFull) ClientMessages.crateFullCans() else ClientMessages.crateNoSpaceCan()
            ItemKind.SERIES -> if (isFull) ClientMessages.crateFullCans() else ClientMessages.crateNoSpaceCase()
            ItemKind.GAME -> if (isFull) ClientMessages.crateFullGames() else ClientMessages.crateNoSpaceGame()
        }
    }

    /** The crate had other books than the user saw, so nothing changed. The state has the books of now. */
    data object ChangedElsewhere : CrateNotice {
        override val message get() = ClientMessages.crateChanged()
    }

    /** The user must choose a shelf for this book. */
    data class ShelfIsGone(val itemId: String) : CrateNotice {
        override val message get() = ClientMessages.crateShelfIsGone()
    }

    data class NotSaved(val problem: Problem) : CrateNotice {
        override val message get() = Message.ofText(problem.text)
    }
}
