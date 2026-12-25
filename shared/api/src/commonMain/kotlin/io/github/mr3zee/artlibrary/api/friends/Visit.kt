package io.github.mr3zee.artlibrary.api.friends

import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.library.CoverCrop
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.domain.BookFormat
import kotlinx.serialization.Serializable

/**
 * One page of the room of a friend: the response of `GET /api/v1/friends/{friendId}/library`. A library of any size comes in pages.
 *
 * - The request for the first page can have `version`: the version that the client shows. The answer has no [room] and no [nextPage] when the room is
 *   the same.
 * - The request for a later page has `page`: the [nextPage] of the page before. All pages of one visit have the same [version].
 * - After [io.github.mr3zee.artlibrary.api.ApiErrorCode.FRIEND_LIBRARY_CHANGED], start again with the first page.
 *
 * The items of all pages come in one order: the first shelf from left to right, the next shelves, and then the wishlist. The numbers in [room] tell
 * where each item is.
 */
@Serializable
data class VisitPage(
    /** An opaque text. Send it with the next request for the first page of the same room. */
    val version: String,
    /** Only in the first page. */
    val room: VisitedRoom? = null,
    /** The number of items in the pages before. */
    val firstItem: Int = 0,
    /** More reads of the last item before this page. They follow the reads that the client has. */
    val continuedReads: List<VisitedRead> = emptyList(),
    val items: List<VisitedItem> = emptyList(),
    /**
     * The places in this page, from 0 and in order, of the items with a kind that the own instance doesn't know. They aren't in [items], but [firstItem]
     * and the numbers in [room] count them. More reads of such an item are still in [continuedReads]. The client removes the places and
     * shows no number of them.
     */
    val unknownItems: List<Int> = emptyList(),
    /** An opaque text. It works only for this visitor and this friend. `null`: this is the last page. */
    val nextPage: String? = null,
)

/** The bookcase without its books. */
@Serializable
data class VisitedRoom(
    val ownerDisplayName: String,
    /** In the order of the bookcase. */
    val shelves: List<VisitedShelf>,
    /** The number of items on the wishlist. `null`: the friend doesn't show the wishlist. */
    val cartItemCount: Int? = null,
    /** The number of items in all pages. */
    val itemCount: Int,
    val customStatuses: List<CustomStatus> = emptyList(),
)

@Serializable
data class VisitedShelf(val id: String, val name: String, val itemCount: Int)

/** A complete visit. The client puts it together from each [VisitPage]. */
@Serializable
data class VisitResponse(
    val version: String,
    /** `null`: the room is the same as in the version of the request. */
    val library: VisitedLibrary? = null,
)

/**
 * The room of a friend, as the friend shows it. It has no revision and no change, so a client can only read it.
 *
 * The type has no field for hidden data. A hidden book is absent, and nothing shows that it exists. The IDs are valid
 * only for this friend.
 */
@Serializable
data class VisitedLibrary(
    val ownerDisplayName: String,
    /** In the order of the bookcase. */
    val shelves: List<Shelf>,
    /** The IDs of the wishlist items. `null`: the friend doesn't show the wishlist. */
    val cart: List<String>? = null,
    /** Each item is on one shelf or on the cart. */
    val items: List<VisitedItem>,
    /** Only the statuses that an item has. */
    val customStatuses: List<CustomStatus> = emptyList(),
)

@Serializable
data class VisitedItem(
    val id: String,
    val edition: VisitedEdition,
    /** `null` on the cart. On a shelf, `null` is a status that the own instance doesn't know: show no ribbon. */
    val status: StatusRef? = null,
    val format: BookFormat? = null,
    /** Newest first, also when the dates are hidden. */
    val reads: List<VisitedRead> = emptyList(),
    /** `null`: the friend has none, or hides all its values. */
    val opinion: VisitedOpinion? = null,
    val pose: VisitedPose = VisitedPose.STANDING,
    /** The part of the cover on a standing item. `null`: the friend chose none. */
    val standingCrop: CoverCrop? = null,
    /** The same for a lying item. */
    val lyingCrop: CoverCrop? = null,
)

/** How an item stands or lies in the room of a friend. A stack has no ID, because the ID can show that a hidden item is in it. */
@Serializable
enum class VisitedPose {
    STANDING,

    /** The front cover is to the reader. */
    FACE_OUT,

    /** On the board. It starts a stack. */
    LYING,

    /** On the item before it in the same list. */
    ON_ITEM_BEFORE,
}

/**
 * The rating and the review of a book that the friend didn't finish. At least one of them isn't `null`.
 *
 * @property ratingQuarters 4 to 40: the rating times 4
 */
@Serializable
data class VisitedOpinion(val ratingQuarters: Int? = null, val review: String? = null)

/**
 * An absent value isn't set, or the friend hides it. The client can't tell which.
 *
 * @property ratingQuarters 4 to 40: the rating times 4
 */
@Serializable
data class VisitedRead(val date: String? = null, val ratingQuarters: Int? = null, val review: String? = null)

/** The edition of a friend. It has no ID, because it isn't in the catalog of the own instance. */
@Serializable
data class VisitedEdition(
    val title: String,
    val subtitle: String? = null,
    val authors: List<String> = emptyList(),
    val publisher: String? = null,
    /** `2015`, `2015-03`, or `2015-03-14`. */
    val publishDate: String? = null,
    val pageCount: Int? = null,
    val language: String? = null,
    val heightMm: Int? = null,
    val widthMm: Int? = null,
    val thicknessMm: Int? = null,
    /** 13 digits without separators. */
    val isbn13: String? = null,
    val cover: VisitedCover? = null,
    /** The edition at a public source. `null` for a manual edition. */
    val sourceKey: VisitedSourceKey? = null,
)

/** @property source [BookSource.OPEN_LIBRARY] or [BookSource.GOOGLE_BOOKS] */
@Serializable
data class VisitedSourceKey(val source: BookSource = BookSource.UNKNOWN, val key: String)

/**
 * The addresses are paths on the origin of the own gateway. They work only while the friendship is active. The type has
 * no key of the image.
 */
@Serializable
data class VisitedCover(
    /** The size of the largest image in pixels. */
    val width: Int,
    val height: Int,
    /** 1 to 5 colors as `#rrggbb`, most dominant first. The room draws the spine from them without the image. */
    val dominantColors: List<String>,
    /** At most 256 pixels. */
    val smallUrl: String,
    /** At most 768 pixels. */
    val mediumUrl: String,
    val largeUrl: String,
)
