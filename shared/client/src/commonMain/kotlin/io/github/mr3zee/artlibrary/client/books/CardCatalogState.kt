package io.github.mr3zee.artlibrary.client.books

import io.github.mr3zee.artlibrary.api.books.BookCandidate
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.library.DeliveryLineState
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.library.BookFace
import io.github.mr3zee.artlibrary.domain.CatalogText

/**
 * @property text the text on the index card
 * @property meaning what the app understood
 * @property isBusy a search, a lookup, or an import runs
 * @property cards the search results. No picture belongs to them.
 * @property problem the reason why there is no result
 * @property offersManual the user can write the card by hand, because the sources don't have the book or don't answer
 * @property manual the card that the user writes by hand, or `null`
 * @property inHand the book that came out of the drawer, or `null`
 * @property lastPlaced the last book that the user put into the room, or `null`
 * @property listText the ISBNs that the user wrote and didn't order yet
 */
data class CardCatalogState(
    val text: String = "",
    val meaning: CatalogText = CatalogText.Blank,
    val isBusy: Boolean = false,
    val cards: List<ResultCard> = emptyList(),
    val problem: Problem? = null,
    val offersManual: Boolean = false,
    val manual: ManualCard? = null,
    val inHand: BookInHand? = null,
    val lastPlaced: NewItem? = null,
    val listText: String = "",
)

/**
 * @property owned the place of the book when the library has the same ISBN, or `null`
 * @property isInDelivery the book waits for a place in a list of new books. A place on this card takes it from there.
 */
data class ResultCard(val candidate: BookCandidate, val owned: OwnedBook?, val isInDelivery: Boolean = false)

/** @property text the place in words */
data class OwnedBook(val itemId: String, val place: ItemPlace, val message: Message)

/**
 * @property face the book. Its `itemId` is the ID of the edition, because the book isn't an item yet.
 * @property owned the library has this book already, so the user can't add it
 * @property isInDelivery see [ResultCard.isInDelivery]
 * @property problem the reason why the book isn't in the library yet
 */
data class BookInHand(
    val edition: BookEdition,
    val face: BookFace,
    val owned: OwnedBook? = null,
    val isInDelivery: Boolean = false,
    val isPlacing: Boolean = false,
    val problem: Problem? = null,
)

/**
 * The place of a new item. `BookcaseState.lastPlaced` also has its board.
 *
 * @property index the position on the shelf or on the cart
 * @property number is different for each new item
 */
data class NewItem(val itemId: String, val place: ItemPlace, val index: Int, val number: Int)

/**
 * The card that the user writes by hand.
 *
 * @property editionId the edition that the card corrects, or `null` for a new book
 * @property itemId the book in the room that the card corrects, or `null`
 * @property problems the problems of the fields that the user left. After a try to save, all fields can have one.
 * @property problem the reason why the server didn't save the card
 * @property understoodAuthors the names that the app reads in the text
 * @property understoodDate the date in words, or `null` when the text isn't a date
 */
data class ManualCard(
    val texts: Map<ManualField, String>,
    val understoodAuthors: List<String>,
    val understoodDate: String?,
    val problems: Map<ManualField, Message>,
    val cover: CoverState,
    val isSaving: Boolean,
    val problem: Problem?,
    val editionId: String? = null,
    val itemId: String? = null,
)

/** `parseAuthors` in `shared/domain` reads the [AUTHORS]. The sizes are in millimeters. */
enum class ManualField { TITLE, SUBTITLE, AUTHORS, PUBLISHER, PUBLISH_DATE, PAGE_COUNT, LANGUAGE, ISBN, HEIGHT, WIDTH, THICKNESS }

/** The bytes of a picture that the user added. */
internal class Picture(val content: ByteArray, val contentType: String)

sealed interface CoverState {
    data object None : CoverState

    /** The client doesn't know how much of the picture is sent. */
    data object Uploading : CoverState
    data class Ready(val cover: RecordCover) : CoverState

    /** @property canRetry the same picture can work later */
    data class Failed(val message: Message, val canRetry: Boolean) : CoverState
}

internal fun Library.ownedBook(isSame: (BookEdition) -> Boolean): OwnedBook? {
    val editionIds = editions.filter(isSame).map { it.id }.toSet()
    return owned { it in editionIds }
}

internal fun Library.isInDelivery(isEdition: (String) -> Boolean): Boolean =
    deliveries.any { delivery -> delivery.lines.any { line -> line.state == DeliveryLineState.FOUND && line.recordId?.let(isEdition) == true } }

internal fun Library.owned(isEdition: (String) -> Boolean): OwnedBook? {
    val item = (items + crate.map { it.item }).find { isEdition(it.recordId) } ?: return null
    val message = when (val place = item.place) {
        ItemPlace.Crate -> ClientMessages.catalogInCrateBook()
        ItemPlace.Cart -> ClientMessages.catalogOnCartBook()
        is ItemPlace.OnShelf -> ClientMessages.catalogOnShelfBook(shelves.find { it.id == place.shelfId }?.name.orEmpty())
    }
    return OwnedBook(item.id, item.place, message)
}
