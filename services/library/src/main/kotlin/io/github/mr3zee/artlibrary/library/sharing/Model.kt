package io.github.mr3zee.artlibrary.library.sharing

import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.CoverCrop
import io.github.mr3zee.artlibrary.domain.GameCopy
import io.github.mr3zee.artlibrary.domain.Holding
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.collection.CustomStatus
import io.github.mr3zee.artlibrary.library.collection.WingState
import kotlin.uuid.Uuid

data class SharingSwitches(
    val showRatings: Boolean,
    val showDates: Boolean,
    val showReviews: Boolean,
    val showWishlist: Boolean,
    val showProgress: Boolean,
)

/**
 * @property isReviewed the owner saved the switches at least one time
 * @property wings all opened wings in the order of the rooms, also the ones that friends don't see
 * @property reviewCount the reviews of all items that aren't hidden and not in the crate, in reads and in opinions, also of seasons, in all wings that
 *   friends see, also when [SharingSwitches.showReviews] is off
 * @property hasFriendsLetter the account is older than the friends of this app, and the owner didn't put the letter about them away
 */
data class SharingSettings(
    val switches: SharingSwitches,
    val isReviewed: Boolean,
    val wings: List<WingState>,
    val reviewCount: Int,
    val hasFriendsLetter: Boolean = false,
)

/**
 * One wing as each friend sees it, without its items. This type and [SharedItem] have no place for hidden data. "Hidden data" in
 * `docs/federation.md` has the rules. `SharedOutline` in `sharing.proto` has the format of the last four values.
 *
 * @property sharedWings all wings that friends see, in the order of the rooms
 * @property cartItemCount `null` when the owner doesn't show the wishlist
 * @property customStatuses only the statuses that a visible item has
 */
class SharedOutline(
    val ownerDisplayName: String,
    val sharedWings: List<Wing>,
    val shelves: List<SharedShelf>,
    val cartItemCount: Int?,
    val customStatuses: List<CustomStatus>,
    val recordIds: ByteArray,
    val customStatusNumbers: ByteArray,
    val itemHashes: ByteArray,
    val poses: List<SharedPose>,
)

data class SharedShelf(val id: Uuid, val name: String, val itemCount: Int)

/**
 * [VisibleFacts] has the rule for each fact. A value is `null`, or absent in its list, when it doesn't exist or when its switch is off.
 *
 * @property reads the reads, the watches, and the plays, also the ones of a season
 * @property edition only for a game: the copy whose case is on the shelf
 * @property copies the copies of a film or of a series, and the ones of a game beside [edition]
 * @property totalMinutes only for a game: the total that the owner wrote
 * @property tray only on the wishlist
 */
data class SharedItem(
    val id: Uuid,
    val kind: ItemKind,
    val recordId: Uuid,
    val pose: SharedPose,
    val status: ItemStatus?,
    val format: BookFormat?,
    val reads: List<SharedRead>,
    val opinion: SharedOpinion?,
    val edition: GameCopy?,
    val copies: List<Holding>,
    val seasons: List<SharedSeason>,
    val totalMinutes: Int?,
    val standingCrop: CoverCrop?,
    val lyingCrop: CoverCrop?,
    val tray: Int?,
)

/** What the owner saw of a season, and "Not finished". It has at least one visible value. */
data class SharedSeason(val season: Int, val episodes: Int, val opinion: SharedOpinion?)

/** A value is `null` when it doesn't exist or when its switch is off. With no value left, the item has no opinion. */
data class SharedOpinion(val ratingQuarters: Int?, val review: String?)

/** A value is `null` when it doesn't exist or when its switch is off. */
data class SharedRead(
    val date: String?,
    val ratingQuarters: Int?,
    val review: String?,
    val season: Int?,
    val venue: Venue?,
    val extent: PlayExtent?,
    val minutes: Int?,
)

/**
 * A part of the visible items.
 *
 * @property continuedReads the next reads of the item before this part
 * @property hasMoreReads the last item has more reads
 */
data class SharedItems(val continuedReads: List<SharedRead>, val items: List<SharedItem>, val hasMoreReads: Boolean)

/** @property sharingCounter the value at the moment of [content]. A friend never gets it. */
class SharedSnapshot<T>(val content: T, val sharingCounter: Long)

/** The record of an item that friends see. The [kind] tells which service of the catalog has it. */
data class SharedRecord(val id: Uuid, val kind: ItemKind)
