package io.github.mr3zee.artlibrary.library.sharing

import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.library.collection.CustomStatus
import kotlin.uuid.Uuid

data class SharingSwitches(
    val showRatings: Boolean,
    val showDates: Boolean,
    val showReviews: Boolean,
    val showWishlist: Boolean,
)

/**
 * @property isReviewed the owner saved the switches at least one time
 * @property reviewCount the reviews of all items that aren't hidden, also when [SharingSwitches.showReviews] is off
 */
data class SharingSettings(val switches: SharingSwitches, val isReviewed: Boolean, val reviewCount: Int)

/**
 * The library as each friend sees it. These types have no place for hidden data. "Hidden data" in
 * `docs/federation.md` has the rules.
 *
 * @property cart `null` when the owner doesn't show the wishlist
 * @property customStatuses only the statuses that a visible item has
 */
data class SharedLibrary(
    val ownerDisplayName: String,
    val shelves: List<SharedShelf>,
    val cart: List<SharedItem>?,
    val customStatuses: List<CustomStatus>,
)

data class SharedShelf(val id: Uuid, val name: String, val items: List<SharedItem>)

data class SharedItem(
    val id: Uuid,
    val editionId: Uuid,
    val status: ItemStatus?,
    val format: BookFormat?,
    val reads: List<SharedRead>,
)

/** A value is `null` when it doesn't exist or when its switch is off. */
data class SharedRead(val date: String?, val rating: Int?, val review: String?)

/** @property sharingCounter the value at the moment of [library]. A friend never gets it. */
data class SharedSnapshot(val library: SharedLibrary, val sharingCounter: Long)
