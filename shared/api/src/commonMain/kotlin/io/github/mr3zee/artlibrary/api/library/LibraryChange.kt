package io.github.mr3zee.artlibrary.api.library

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.serialization.Serializable

/**
 * The part of one wing that a request changed. Every change of the library returns it.
 *
 * Each entity and each list is complete, so it replaces the old one. A `null` or an empty list didn't
 * change. [Library.with] applies the change.
 */
@Serializable
data class LibraryChange(
    val wing: Wing,
    /** The revision of the wing after the change. */
    val revision: Long,
    /** New items and changed items, also an item that left the crate. */
    val items: List<LibraryItem> = emptyList(),
    /** The items that aren't on a shelf or on the cart any more: deleted, or in the crate. */
    val removedItemIds: List<String> = emptyList(),
    /** New shelves, and shelves with a changed name or changed items. */
    val shelves: List<Shelf> = emptyList(),
    /** The IDs of all shelves in the order of the bookcase. A shelf that isn't in it is deleted. */
    val shelfOrder: List<String>? = null,
    val cart: List<String>? = null,
    /** See [Library.cartTrays]. It comes with each [cart]. */
    val cartTrays: List<Int>? = null,
    val customStatuses: List<CustomStatus>? = null,
    /** The edition of a new item, or of a line of a delivery that the search found. A change of an old item has no edition. */
    val editions: List<BookEdition> = emptyList(),
    /** All books in the crate, the oldest one first. */
    val crate: List<CratedBook>? = null,
    /** All labels on the ring, the oldest one first. */
    val oldShelves: List<OldShelf>? = null,
    /** All cut statuses, the oldest one first. */
    val cutStatuses: List<CutStatus>? = null,
    /** The same as [editions] for a film, a series, or a game. */
    val records: List<MediaRecord> = emptyList(),
    /** New deliveries, and deliveries with a change. */
    val deliveries: List<Delivery> = emptyList(),
    /** The IDs of all deliveries in their order. A delivery that isn't in it is deleted. */
    val deliveryOrder: List<String>? = null,
)

sealed interface ApplyResult {
    data class Applied(val library: Library) : ApplyResult

    /**
     * The change isn't the next one after the revision of the library, or it is about another wing. Another device changed the library,
     * or the responses came in another order. Load the library again.
     */
    data object ReloadNeeded : ApplyResult
}

/**
 * Applies the next change. Send the changes one at a time: wait for the response before you send the next
 * change.
 */
fun Library.with(change: LibraryChange): ApplyResult {
    if (change.wing != wing || change.revision != revision + 1) return ApplyResult.ReloadNeeded

    val shelvesById = (shelves + change.shelves).associateBy { it.id }
    val changedItems = change.items.associateBy { it.id }
    val removed = change.removedItemIds.toSet()
    val newItems = items.filter { it.id !in changedItems && it.id !in removed } + change.items
    val newCrate = change.crate ?: crate
    val deliveriesById = (deliveries + change.deliveries).associateBy { it.id }
    val newDeliveries = change.deliveryOrder?.map(deliveriesById::getValue) ?: deliveries
    val waiting = newDeliveries.flatMap { it.lines }.mapNotNull { it.recordId }
    val recordIds = (newItems + newCrate.map { it.item }).map { it.recordId }.toSet() + waiting
    return ApplyResult.Applied(
        Library(
            wing = wing,
            shelves = (change.shelfOrder ?: shelves.map { it.id }).map(shelvesById::getValue),
            cart = change.cart ?: cart,
            items = newItems,
            customStatuses = change.customStatuses ?: customStatuses,
            editions = (editions + change.editions).associateBy { it.id }.values.filter { it.id in recordIds },
            revision = change.revision,
            accountId = accountId,
            crate = newCrate,
            oldShelves = change.oldShelves ?: oldShelves,
            cutStatuses = change.cutStatuses ?: cutStatuses,
            records = (records + change.records).associateBy { it.id }.values.filter { it.id in recordIds },
            cartTrays = change.cartTrays ?: cartTrays,
            deliveries = newDeliveries,
        ),
    )
}
