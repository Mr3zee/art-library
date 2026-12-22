package io.github.mr3zee.artlibrary.api.library

import kotlinx.serialization.Serializable

/**
 * The part of the library that a request changed. Every change of the library returns it.
 *
 * Each entity and each list is complete, so it replaces the old one. A `null` or an empty list didn't
 * change. [Library.with] applies the change.
 */
@Serializable
data class LibraryChange(
    /** New items and changed items. */
    val items: List<LibraryItem> = emptyList(),
    val removedItemIds: List<String> = emptyList(),
    /** New shelves, and shelves with a changed name or changed items. */
    val shelves: List<Shelf> = emptyList(),
    /** The IDs of all shelves in the order of the bookcase. A shelf that isn't in it is deleted. */
    val shelfOrder: List<String>? = null,
    val cart: List<String>? = null,
    val customStatuses: List<CustomStatus>? = null,
)

/** Returns the library after [change]. The change must be the next change after this state. */
fun Library.with(change: LibraryChange): Library {
    val shelvesById = (shelves + change.shelves).associateBy { it.id }
    val changedItems = change.items.associateBy { it.id }
    val removed = change.removedItemIds.toSet()
    val oldItems = items.filter { it.id !in changedItems && it.id !in removed }
    return Library(
        shelves = (change.shelfOrder ?: shelves.map { it.id }).map(shelvesById::getValue),
        cart = change.cart ?: cart,
        items = oldItems + change.items,
        customStatuses = change.customStatuses ?: customStatuses,
    )
}
