package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.CratedBook
import io.github.mr3zee.artlibrary.api.library.Delivery
import io.github.mr3zee.artlibrary.api.library.DeliveryLine
import io.github.mr3zee.artlibrary.api.library.DeliveryLineState
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemPose
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.linesHereAlready
import io.github.mr3zee.artlibrary.api.library.toApi
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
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
    ItemPlace.Cart -> copy(cart = ids, cartTrays = trays?.let { trays -> ids.mapNotNull(trays::get) } ?: cartTrays)
    is ItemPlace.OnShelf ->
        copy(shelves = shelves.map { if (it.id == place.shelfId && it.itemIds != ids) it.copy(itemIds = ids, handOrder = emptyList()) else it })

    ItemPlace.Crate -> copy(crate = ids.mapNotNull(::cratedBook))
}

/** @param before the status at the old place, or `null` without one */
internal fun statusAt(place: ItemPlace, before: StatusRef?): StatusRef? =
    if (place is ItemPlace.OnShelf) before ?: ItemStatus.INITIAL.toApi() else null

/** Returns the library after [LibraryApi.moveItem], or the same library when the item or the place is unknown. */
internal fun Library.withMovedItem(itemId: String, target: ItemTarget): Library {
    val item = item(itemId) ?: cratedBook(itemId)?.item ?: return this
    if (target.place == ItemPlace.Crate || itemIds(target.place) == null) return this
    val without = withItemIds(item.place, itemIds(item.place).orEmpty() - itemId)
    val rest = without.itemIds(target.place).orEmpty()
    val index = target.index.coerceIn(0, rest.size)
    val ids = rest.take(index) + itemId + rest.drop(index)
    val moved = posed(item, target.pose, ids).copy(place = target.place, status = statusAt(target.place, item.status))
    val nextItems = if (item.place == ItemPlace.Crate) items + moved else items.map { if (it.id == itemId) moved else it }
    // At its old place, the book didn't move, and the shelf keeps everything. It can still turn there.
    // On the wishlist, the same place in the list can be another tray.
    val newTrays = trays?.takeIf { target.place == ItemPlace.Cart }?.let { traysAfter(it, ids, itemId, target.tray) ?: traysAfter(it, ids, itemId, null) }
    if (ids == itemIds(target.place) && (newTrays == null || newTrays == cartTrays)) return if (moved == item) this else copy(items = nextItems)
    return without
        .withItemIds(target.place, ids)
        .let { if (newTrays == null) it else it.copy(cartTrays = newTrays) }
        .withoutOldShelvesOf(itemId)
        .let { if (moved.status == item.status) it else it.withoutCutStatusOf(itemId) }
        .copy(items = nextItems)
}

/** @param ids the list with the item at its new place */
private fun Library.posed(item: LibraryItem, pose: ItemPose?, ids: List<String>): LibraryItem = when (pose) {
    null -> item
    ItemPose.Standing -> item.copy(stackId = null, faceOut = false)
    ItemPose.FaceOut -> item.copy(stackId = null, faceOut = true)
    // The server chooses the real ID.
    ItemPose.NewStack -> item.copy(stackId = "new stack of ${item.id}", faceOut = false)
    is ItemPose.StackOf -> {
        val index = ids.indexOf(item.id)
        val stack = pose.itemId.takeIf { it == ids.getOrNull(index - 1) || it == ids.getOrNull(index + 1) }?.let { item(it)?.stackId }
        // The server refuses the move then, so the item only keeps what it has.
        if (stack == null) item else item.copy(stackId = stack, faceOut = false)
    }
}

/** A line of a delivery that waits for a place, as the item that it becomes. The item keeps the ID of the line. */
internal fun Delivery.waitingItem(line: DeliveryLine): LibraryItem =
    LibraryItem(line.id, checkNotNull(line.kind), checkNotNull(line.recordId), ItemPlace.Cart, addedAt = createdAt)

/** The delivery that has this waiting line, or `null` when the book has a place, or when its search still runs. */
internal fun Library.deliveryOfWaiting(lineId: String): Delivery? = deliveries.find { delivery ->
    delivery.ready && delivery.lines.any { it.id == lineId && it.state == DeliveryLineState.FOUND } && lineId !in linesHereAlready(delivery)
}

/** Adds a waiting book to the items, but to no shelf. Then the user can hold it as any other book. */
internal fun Library.withWaitingItem(lineId: String): Library {
    val delivery = deliveryOfWaiting(lineId) ?: return this
    return copy(items = items + delivery.waitingItem(delivery.lines.first { it.id == lineId }))
}

/** Returns the library after [DeliveryApi.takeFromDelivery] for one line, or the same library when the line doesn't wait any more. */
internal fun Library.withTakenBook(lineId: String, target: ItemTarget): Library {
    val delivery = deliveryOfWaiting(lineId) ?: return this
    if (itemIds(target.place) == null) return this
    val placed = if (target.place == ItemPlace.Crate) {
        val item = delivery.waitingItem(delivery.lines.first { it.id == lineId })
        copy(crate = crate + CratedBook(item.copy(place = ItemPlace.Crate, status = StatusRef.BuiltIn(BuiltInStatus.NOT_STARTED))))
    } else withWaitingItem(lineId).withMovedItem(lineId, target)
    // The delivery stays without its last line, because only the server ends it.
    return placed.copy(deliveries = deliveries.map { if (it.id == delivery.id) it.copy(lines = it.lines.filter { line -> line.id != lineId }) else it })
}

/** Returns the library after [LibraryApi.putInCrate], or the same library when the item isn't in the library any more. */
internal fun Library.withItemInCrate(itemId: String): Library {
    val item = item(itemId) ?: return this
    val from = ItemTarget(item.place, itemIds(item.place).orEmpty().indexOf(itemId))
    return withoutItem(itemId).copy(cutStatuses = cutStatuses, crate = crate + CratedBook(item.copy(place = ItemPlace.Crate), from))
}

/** The library after [LibraryApi.reorderShelf]. The first tidy-up keeps the order that the user made by hand. */
internal fun Library.tidied(shelfId: String, order: List<String>): Library = copy(
    shelves = shelves.map { shelf ->
        val hand = shelf.handOrder.ifEmpty { shelf.itemIds }
        if (shelf.id == shelfId) shelf.copy(itemIds = order, handOrder = if (order == hand) emptyList() else hand) else shelf
    },
)

/** The library after [LibraryApi.restoreShelfOrder]. */
internal fun Library.withHandOrder(shelfId: String): Library {
    val shelf = shelves.find { it.id == shelfId && it.handOrder.isNotEmpty() } ?: return this
    return withItemIds(ItemPlace.OnShelf(shelfId), shelf.handOrder)
}

/** The user moved the book, so it doesn't come back with a shelf any more. */
internal fun Library.withoutOldShelvesOf(itemId: String): Library = copy(oldShelves = oldShelves.map { it.copy(itemIds = it.itemIds - itemId) })

/** The book has another status, so it doesn't get a cut one back any more. */
internal fun Library.withoutCutStatusOf(itemId: String): Library = copy(cutStatuses = cutStatuses.map { it.copy(itemIds = it.itemIds - itemId) })

/** @param moveItemsToShelfId the shelf that got the books, or `null` */
internal fun CratedBook.afterDeleteOf(shelfId: String, moveItemsToShelfId: String?): CratedBook =
    if (from?.place != ItemPlace.OnShelf(shelfId)) this
    else copy(from = moveItemsToShelfId?.let { ItemTarget(ItemPlace.OnShelf(it), index = Int.MAX_VALUE) })
