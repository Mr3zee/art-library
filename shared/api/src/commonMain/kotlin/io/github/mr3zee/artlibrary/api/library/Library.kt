package io.github.mr3zee.artlibrary.api.library

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlin.time.Instant

/** The response of `GET /api/v1/library?wing=BOOKS`: everything that one room of the account needs. */
@Serializable
data class Library(
    val wing: Wing,
    /** In the order of the bookcase. At least one. */
    val shelves: List<Shelf>,
    /** The IDs of the wishlist items, in the order of the cart. */
    val cart: List<String>,
    /** All items of the shelves and the cart, in no specific order. */
    val items: List<LibraryItem>,
    /** The oldest is first. */
    val customStatuses: List<CustomStatus>,
    /**
     * The editions of the books, of the crate, and of [deliveries], in no order. Empty in the other wings. An edition that the catalog doesn't have is absent: show a
     * placeholder for its items.
     */
    val editions: List<BookEdition>,
    /** The number of the last change of this wing. */
    val revision: Long,
    /**
     * The ID of the account that owns the library. Another tab of the browser can sign in another account, so compare it
     * with the account that the client shows. `null` only in the response of an older server.
     */
    val accountId: String? = null,
    /** The books in the crate, the oldest one first. [items] and all lists don't have them. */
    val crate: List<CratedBook> = emptyList(),
    /** The labels on the ring, the oldest one first. */
    val oldShelves: List<OldShelf> = emptyList(),
    /** The oldest one is first. */
    val cutStatuses: List<CutStatus> = emptyList(),
    /** The same as [editions] for the films, the series, and the games. */
    val records: List<MediaRecord> = emptyList(),
    /**
     * The number of the tray of each item of [cart], in the same order (P-235). The first tray is 0, and the numbers never go down. A tray without an
     * item is empty.
     */
    val cartTrays: List<Int> = emptyList(),
    /** The lists of new things that wait for a place. The first one is on the trolley, and the others come after it (P-267). */
    val deliveries: List<Delivery> = emptyList(),
)

/**
 * The label of a deleted shelf that had books. The shelf can come back.
 *
 * @property id also the ID of the shelf when it comes back. It isn't the ID of the deleted shelf.
 * @property itemIds the books that come back with the shelf, in their old order: the ones that nobody moved since
 * @property index the old place in the bookcase
 */
@Serializable
data class OldShelf(val id: String, val name: String, val itemIds: List<String>, val index: Int)

/**
 * A deleted status of the user. It can come back.
 *
 * @property id also the ID of the status when it comes back. It isn't the ID of the deleted status.
 * @property color `#rrggbb` in lowercase
 * @property itemIds the books that get the status back, also in the crate: the ones that have no other status since
 */
@Serializable
data class CutStatus(val id: String, val name: String, val color: String, val itemIds: List<String>)

/**
 * A book in the crate. It is out of the library, also for friends, until the user takes it back or empties the crate.
 *
 * @property item complete, with its status, reads, opinion, private notes, and crossed-out lines. Its place is [ItemPlace.Crate].
 * @property from the old place, as a target for a move back. `null`: its shelf is deleted, and the user chooses a place.
 */
@Serializable
data class CratedBook(val item: LibraryItem, val from: ItemTarget? = null)

@Serializable
data class Shelf(
    val id: String,
    val name: String,
    /** From left to right. */
    val itemIds: List<String>,
    /** The order that the user made by hand, after a tidy-up. It can come back. Empty: the present order is the one of the user. */
    val handOrder: List<String> = emptyList(),
)

@Serializable
data class CustomStatus(
    val id: String,
    val name: String,
    /** `#rrggbb` in lowercase. */
    val color: String,
)

@Serializable
data class LibraryItem(
    val id: String,
    /** A client needs it when the catalog doesn't have the record. */
    val kind: ItemKind,
    /** What the item is about. For a book, the ID of an edition in [Library.editions]. For another kind, the ID of a record in [Library.records]. */
    val recordId: String,
    val place: ItemPlace,
    /** `null` for each item on the cart, and for an item in the crate that was on the cart. */
    val status: StatusRef? = null,
    val format: BookFormat? = null,
    /**
     * Newest date first, and the reads without a date after all others. For equal dates and for reads without a date, the read
     * that was added last is first.
     */
    val reads: List<Experience> = emptyList(),
    val addedAt: Instant,
    /** No friend sees the item. */
    val hidden: Boolean = false,
    /** Always `null` for an item from the cart. */
    val opinion: Opinion? = null,
    /** Only the owner gets them. An item on the cart can have notes too. */
    val privateNotes: String? = null,
    /** The crossed-out reads in the order of the card, then the opinions and the private notes, the last crossed-out one first. Only the owner gets them. */
    val crossedOut: List<CrossedOutLine> = emptyList(),
    /** Items beside each other on a shelf with the same value lie in one stack, and the first one is at the bottom. `null`: the item doesn't lie. */
    val stackId: String? = null,
    /** The front cover is to the reader. Never together with [stackId]. Without both, the item stands. */
    val faceOut: Boolean = false,
    /** See [Copies.edition]. */
    val edition: GameCopy? = null,
    /** See [Copies.holdings]. */
    val holdings: List<Holding> = emptyList(),
    /** Only for a series: the seasons with a value, in the order of their numbers. */
    val seasons: List<SeasonProgress> = emptyList(),
    /** Only for a game: the total that the user wrote. [shownMinutes] is the time on the card. */
    val ownTotalMinutes: Int? = null,
    /** Maybe for a picture that the record doesn't have any more, see [cropsOf]. */
    val coverCrops: CoverCrops? = null,
) {
    /** The first read of the complete work. The function `shelfRating` in `shared/domain` tells which rating the shelf shows. */
    val latestRead: Experience? get() = reads.firstOrNull { it.season == null }
}

/**
 * The rating and the review of a book that the user didn't finish. At least one of them isn't `null`.
 *
 * @property ratingQuarters 4 to 40: the rating times 4
 */
@Serializable
data class Opinion(val ratingQuarters: Int? = null, val review: String? = null)

/** One complete time through a work or a season: a read, a showing, or a play. It has the day when it ended. No kind has a start date. */
@Serializable
data class Experience(
    val id: String,
    /** `2015`, `2015-03`, or `2015-03-14`. `null`: the user doesn't know the date. */
    val date: String? = null,
    /** 4 to 40: the rating times 4. */
    val ratingQuarters: Int? = null,
    val review: String? = null,
    /** Only for a series: the line is about one season. 0 is the specials. `null`: the complete series. */
    val season: Int? = null,
    /** Only for a film and a series. */
    val venue: Venue? = null,
    /** Only for a game. */
    val extent: PlayExtent? = null,
    /** Only for a game: the time of this play. */
    val minutes: Int? = null,
)

enum class CrossedOutKind { READ, OPINION, NOTES }

/**
 * A line of the library card or a private note that the user crossed out, or a text from another device that a save replaced. It isn't a read, an
 * opinion, or a note any more, so no rating and no number counts it. No friend sees it.
 *
 * It never changes, and each crossing makes a new [id]. So the ID names exactly the text that a client shows.
 *
 * @property date only for a read with a date
 * @property ratingQuarters 4 to 40: the rating times 4. Always `null` for private notes.
 * @property text the review or the private notes
 * @property readsAbove the number of [LibraryItem.reads] above this line on the card. 0 for an opinion and for private notes.
 * @property season the season of the card. `null`: the card of the item. Each season has its own card.
 */
@Serializable
data class CrossedOutLine(
    val id: String,
    val kind: CrossedOutKind,
    val date: String? = null,
    val ratingQuarters: Int? = null,
    val text: String? = null,
    val readsAbove: Int = 0,
    val season: Int? = null,
    val venue: Venue? = null,
    val extent: PlayExtent? = null,
    val minutes: Int? = null,
)

/** The list that an item is in. */
@Serializable
sealed interface ItemPlace {
    @Serializable
    @SerialName("CART")
    data object Cart : ItemPlace

    @Serializable
    @SerialName("SHELF")
    data class OnShelf(val shelfId: String) : ItemPlace

    /** Only [CratedBook.item] has this place. [PutInCrateRequest] puts an item into the crate. As a target, only [TakeFromDeliveryRequest] can have it. */
    @Serializable
    @SerialName("CRATE")
    data object Crate : ItemPlace
}

/** The JSON form of [ItemStatus]. */
@Serializable
sealed interface StatusRef {
    @Serializable
    @SerialName("BUILT_IN")
    data class BuiltIn(val status: BuiltInStatus) : StatusRef

    @Serializable
    @SerialName("CUSTOM")
    data class Custom(val statusId: String) : StatusRef
}

fun StatusRef.toDomain(): ItemStatus = when (this) {
    is StatusRef.BuiltIn -> ItemStatus.BuiltIn(status)
    is StatusRef.Custom -> ItemStatus.Custom(statusId)
}

fun ItemStatus.toApi(): StatusRef = when (this) {
    is ItemStatus.BuiltIn -> StatusRef.BuiltIn(status)
    is ItemStatus.Custom -> StatusRef.Custom(id)
}
