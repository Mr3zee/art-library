package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.DeliveryLineState
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.Problem

/**
 * The lists of new books that wait for a place (P-239).
 *
 * @property searches the lists whose first search runs, the oldest first. They have no card yet (P-271).
 * @property card `null` when nothing waits
 * @property slip the list that comes first on the trolley (P-267), or the one that the user unpacks. `null` when nothing waits and nothing can come back.
 * @property isUnpacking the user called the trolley with [DeliveryViewModel.open]
 * @property isChanging a call is on its way
 * @property searchProblem the search stopped. [DeliveryViewModel.searchAgain] goes on.
 * @property unsent the lists that the server doesn't have, because a call failed. [DeliveryViewModel.sendAgain] sends them.
 */
data class DeliveryState(
    val searches: List<DeliverySearch> = emptyList(),
    val card: DeliveryCard? = null,
    val slip: PackingSlip? = null,
    val isUnpacking: Boolean = false,
    val isChanging: Boolean = false,
    val searchProblem: Problem? = null,
    val unsent: UnsentLists? = null,
    val notice: DeliveryNotice? = null,
)

/** @property done the lines with a result */
data class DeliverySearch(val deliveryId: String, val done: Int, val total: Int)

/**
 * The folded card on the bookcase. It has the sum of all lists that are ready.
 *
 * @property books the books that wait for a place. 0: the lists have only lines without a book.
 */
data class DeliveryCard(val books: Int, val linesWithoutBook: Int, val lists: Int)

/**
 * @property trips the loads of the trolley, for the books that wait now. While the user unpacks, the first one is the load in the room. It keeps its
 *   bundles until its last book has a place, so a bundle can be empty.
 * @property tripsDone the loads that got their places since the user called the trolley
 * @property hereAlready the books that the library has already
 * @property twice the lines with the same book as another line
 * @property linesWithoutBook the user can correct them, look for them again, write their cards by hand, or strike them out
 * @property canBringBack the number of books that "Bring them back" returns (P-269)
 */
data class PackingSlip(
    val deliveryId: String,
    val trips: List<Trip>,
    val tripsDone: Int,
    val hereAlready: Int,
    val twice: Int,
    val linesWithoutBook: List<LineWithoutBook>,
    val canBringBack: Int,
) {
    /** The books that wait, in the order of the list. [BookFace.itemId] has the ID of the line, because a waiting book is no item. */
    val books: List<BookFace> get() = trips.flatMap { it.books }
}

/** @property state never one that has a book. [DeliveryLineState.OPEN]: the user corrected the line, and the search runs. */
data class LineWithoutBook(val lineId: String, val text: String, val state: DeliveryLineState)

data class UnsentLists(val lines: List<String>, val problem: Problem)

sealed interface DeliveryNotice {
    val message: Message

    /** Nothing was sent. The book is still on the trolley. */
    data class NoSpaceInCrate(val lineId: String, override val message: Message) : DeliveryNotice

    /** The list had other lines than the user saw, so nothing changed. The state has the lines of now. */
    data object ChangedElsewhere : DeliveryNotice {
        override val message get() = ClientMessages.refusalDeliveryChanged()
    }

    data class NotSaved(val problem: Problem) : DeliveryNotice {
        override val message get() = problem.message
    }
}
