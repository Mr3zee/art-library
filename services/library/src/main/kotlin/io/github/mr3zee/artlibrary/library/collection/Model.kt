package io.github.mr3zee.artlibrary.library.collection

import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.ItemStatus
import kotlin.time.Instant
import kotlin.uuid.Uuid

/** The list that an item is in. */
sealed interface Place {
    data object Cart : Place
    data class OnShelf(val shelfId: Uuid) : Place
}

/**
 * @property reads the newest read is first
 * @property hidden no friend sees the item
 * @property opinion always `null` for an item on the cart
 * @property privateNotes only the owner gets them
 */
data class Item(
    val id: Uuid,
    val editionId: Uuid,
    val place: Place,
    val status: ItemStatus?,
    val format: BookFormat?,
    val reads: List<Read>,
    val addedAt: Instant,
    val hidden: Boolean,
    val opinion: Opinion? = null,
    val privateNotes: String? = null,
)

/** The rating and the review of a book that the user didn't finish. At least one of them isn't `null`. */
data class Opinion(val ratingQuarters: Int?, val review: String?)

/** @property date `null` when the user doesn't know it */
data class Read(val id: Uuid, val date: String?, val ratingQuarters: Int?, val review: String?)

data class Shelf(val id: Uuid, val name: String, val itemIds: List<Uuid>)

data class CustomStatus(val id: Uuid, val name: String, val color: String)

data class Library(
    val accountId: Uuid,
    val shelves: List<Shelf>,
    val cart: List<Uuid>,
    val items: List<Item>,
    val customStatuses: List<CustomStatus>,
    val revision: Long,
)

/** The entities and the lists that one call changed. Each one is complete. `null` means no change. */
data class LibraryChange(
    val revision: Long,
    val items: List<Item> = emptyList(),
    val removedItemIds: List<Uuid> = emptyList(),
    val shelves: List<Shelf> = emptyList(),
    val shelfOrder: List<Uuid>? = null,
    val cart: List<Uuid>? = null,
    val customStatuses: List<CustomStatus>? = null,
)

/** @property id the new entity */
data class Created(val id: Uuid, val change: LibraryChange)

/** The place in a request. The shelf ID isn't checked. */
sealed interface TargetPlace {
    data object Cart : TargetPlace
    data class OnShelf(val shelfId: String) : TargetPlace
}

data class Target(val place: TargetPlace, val index: Int)

data class ReadValues(val date: String?, val ratingQuarters: Int?, val review: String?)

/** Without a rating and a review, the item has no opinion. */
data class OpinionValues(val ratingQuarters: Int?, val review: String?)
