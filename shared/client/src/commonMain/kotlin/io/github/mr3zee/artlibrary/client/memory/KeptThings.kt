package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.CutStatus
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.OldShelf

/**
 * What the user removed or changed and can still bring back. `library.proto` has the rules.
 *
 * @property oldShelves the oldest one is first
 * @property cutStatuses the oldest one is first
 * @property handOrders the order that the user made by hand, by the ID of a tidied shelf
 */
internal data class KeptThings(
    val oldShelves: List<KeptShelf> = emptyList(),
    val cutStatuses: List<KeptStatus> = emptyList(),
    val handOrders: Map<String, List<String>> = emptyMap(),
) {
    /** The user moved the book. */
    fun withoutOldShelvesOf(itemId: String) = copy(oldShelves = oldShelves.map { it.copy(books = it.books - itemId) })

    /** The book has a new status. */
    fun withoutCutStatusOf(itemId: String) = copy(cutStatuses = cutStatuses.map { it.copy(itemIds = it.itemIds - itemId) })

    /** The books on these places changed, so their present order is the one of the user. */
    fun withoutHandOrders(places: Collection<ItemPlace>) =
        copy(handOrders = handOrders - places.mapNotNull { (it as? ItemPlace.OnShelf)?.shelfId }.toSet())

    /** The books of [shelf] are at home, so they don't stand any more where a later removal put them. */
    fun afterReturnOf(shelf: KeptShelf): KeptThings {
        val index = oldShelves.indexOf(shelf)
        val later = oldShelves.drop(index + 1).map { it.copy(books = it.books - shelf.books.keys) }
        return copy(oldShelves = oldShelves.take(index) + later)
    }
}

/** @property books the old position of each book, also of the books in the crate */
internal data class KeptShelf(val id: String, val name: String, val index: Int, val books: Map<String, Int>) {
    fun toApi(cratedIds: Set<String>) = OldShelf(id, name, (books - cratedIds).entries.sortedBy { it.value }.map { it.key }, index)
}

/** @property status has the ID of the cut status */
internal data class KeptStatus(val status: CustomStatus, val number: Int, val itemIds: Set<String>) {
    fun toApi() = CutStatus(status.id, status.name, status.color, itemIds.toList())
}
