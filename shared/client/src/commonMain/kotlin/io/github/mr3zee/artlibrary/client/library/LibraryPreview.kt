package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.CratedBook
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.toApi
import io.github.mr3zee.artlibrary.domain.ItemStatus

/** Doesn't find a book in the crate, because it isn't in the library. */
internal fun Library.item(id: String): LibraryItem? = items.find { it.id == id }

internal fun Library.cratedBook(id: String): CratedBook? = crate.find { it.item.id == id }

internal fun Library.itemIds(place: ItemPlace): List<String>? = when (place) {
    ItemPlace.Cart -> cart
    is ItemPlace.OnShelf -> shelves.find { it.id == place.shelfId }?.itemIds
    ItemPlace.Crate -> crate.map { it.item.id }
}

internal fun Library.withItemIds(place: ItemPlace, ids: List<String>): Library = when (place) {
    ItemPlace.Cart -> copy(cart = ids)
    is ItemPlace.OnShelf ->
        copy(shelves = shelves.map { if (it.id == place.shelfId) it.copy(itemIds = ids) else it })

    ItemPlace.Crate -> copy(crate = ids.mapNotNull(::cratedBook))
}

/** @param before the status at the old place, or `null` without one */
internal fun statusAt(place: ItemPlace, before: StatusRef?): StatusRef? =
    if (place is ItemPlace.OnShelf) before ?: ItemStatus.INITIAL.toApi() else null

/** Returns the library after [LibraryApi.moveItem], or the same library when the item or the place is unknown. */
internal fun Library.withMovedItem(itemId: String, target: ItemTarget): Library {
    val item = item(itemId) ?: cratedBook(itemId)?.item ?: return this
    if (target.place == ItemPlace.Crate || itemIds(target.place) == null) return this
    val moved = item.copy(place = target.place, status = statusAt(target.place, item.status))
    val without = withItemIds(item.place, itemIds(item.place).orEmpty() - itemId)
    val rest = without.itemIds(target.place).orEmpty()
    val index = target.index.coerceIn(0, rest.size)
    return without
        .withItemIds(target.place, rest.take(index) + itemId + rest.drop(index))
        .copy(items = if (item.place == ItemPlace.Crate) items + moved else items.map { if (it.id == itemId) moved else it })
}

/** Returns the library after [LibraryApi.putInCrate], or the same library when the item isn't in the library any more. */
internal fun Library.withItemInCrate(itemId: String): Library {
    val item = item(itemId) ?: return this
    val from = ItemTarget(item.place, itemIds(item.place).orEmpty().indexOf(itemId))
    return withoutItem(itemId).copy(crate = crate + CratedBook(item.copy(place = ItemPlace.Crate), from))
}

/** @param moveItemsToShelfId the shelf that got the books, or `null` */
internal fun CratedBook.afterDeleteOf(shelfId: String, moveItemsToShelfId: String?): CratedBook =
    if (from?.place != ItemPlace.OnShelf(shelfId)) this
    else copy(from = moveItemsToShelfId?.let { ItemTarget(ItemPlace.OnShelf(it), index = Int.MAX_VALUE) })
