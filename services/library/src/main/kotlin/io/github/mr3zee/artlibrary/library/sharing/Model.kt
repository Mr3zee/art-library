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
 * @property reviewCount the reviews of all items that aren't hidden and not in the crate, in reads and in opinions, in all wings that friends see,
 *   also when [SharingSwitches.showReviews] is off
 * @property hasFriendsLetter the account is older than the friends of this app, and the owner didn't put the letter about them away
 */
data class SharingSettings(
    val switches: SharingSwitches,
    val isReviewed: Boolean,
    val reviewCount: Int,
    val hasFriendsLetter: Boolean = false,
)

/**
 * One wing as each friend sees it, without its items. This type and [SharedItem] have no place for hidden data. "Hidden data" in
 * `docs/federation.md` has the rules. `SharedOutline` in `sharing.proto` has the format of the last three values.
 *
 * @property cartItemCount `null` when the owner doesn't show the wishlist
 * @property customStatuses only the statuses that a visible item has
 */
class SharedOutline(
    val ownerDisplayName: String,
    val shelves: List<SharedShelf>,
    val cartItemCount: Int?,
    val customStatuses: List<CustomStatus>,
    val recordIds: ByteArray,
    val customStatusNumbers: ByteArray,
    val itemHashes: ByteArray,
)

data class SharedShelf(val id: Uuid, val name: String, val itemCount: Int)

data class SharedItem(
    val id: Uuid,
    val recordId: Uuid,
    val status: ItemStatus?,
    val format: BookFormat?,
    val reads: List<SharedRead>,
    val opinion: SharedOpinion?,
)

/** A value is `null` when it doesn't exist or when its switch is off. With no value left, the item has no opinion. */
data class SharedOpinion(val ratingQuarters: Int?, val review: String?)

/** A value is `null` when it doesn't exist or when its switch is off. */
data class SharedRead(val date: String?, val ratingQuarters: Int?, val review: String?)

/**
 * A part of the visible items.
 *
 * @property continuedReads the next reads of the item before this part
 * @property hasMoreReads the last item has more reads
 */
data class SharedItems(val continuedReads: List<SharedRead>, val items: List<SharedItem>, val hasMoreReads: Boolean)

/** @property sharingCounter the value at the moment of [content]. A friend never gets it. */
class SharedSnapshot<T>(val content: T, val sharingCounter: Long)
