package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.toApi
import io.github.mr3zee.artlibrary.domain.ItemStatus

internal fun Library.item(id: String): LibraryItem? = items.find { it.id == id }

internal fun Library.itemIds(place: ItemPlace): List<String>? = when (place) {
    ItemPlace.Cart -> cart
    is ItemPlace.OnShelf -> shelves.find { it.id == place.shelfId }?.itemIds
}

internal fun Library.withItemIds(place: ItemPlace, ids: List<String>): Library = when (place) {
    ItemPlace.Cart -> copy(cart = ids)
    is ItemPlace.OnShelf ->
        copy(shelves = shelves.map { if (it.id == place.shelfId) it.copy(itemIds = ids) else it })
}

/** Returns the library after [LibraryApi.moveItem], or the same library when the item or the place is unknown. */
internal fun Library.withMovedItem(itemId: String, target: ItemTarget): Library {
    val item = item(itemId) ?: return this
    if (itemIds(target.place) == null) return this
    val status = when {
        target.place == ItemPlace.Cart -> null
        item.place == ItemPlace.Cart -> ItemStatus.INITIAL.toApi()
        else -> item.status
    }
    val without = withItemIds(item.place, itemIds(item.place).orEmpty() - itemId)
    val rest = without.itemIds(target.place).orEmpty()
    val index = target.index.coerceIn(0, rest.size)
    return without
        .withItemIds(target.place, rest.take(index) + itemId + rest.drop(index))
        .copy(items = items.map { if (it.id == itemId) it.copy(place = target.place, status = status) else it })
}
