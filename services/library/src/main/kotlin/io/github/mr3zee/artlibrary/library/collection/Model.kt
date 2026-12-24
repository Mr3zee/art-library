package io.github.mr3zee.artlibrary.library.collection

import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.time.Instant
import kotlin.uuid.Uuid

/** The list that an item is in. */
sealed interface Place {
    data object Cart : Place
    data class OnShelf(val shelfId: Uuid) : Place

    /** The item is out of the library until the user takes it back or empties the crate. */
    data object Crate : Place
}

/** The place of an item before the crate. @property index [Int.MAX_VALUE] is the end of the list */
data class OldPlace(val place: Place, val index: Int)

/**
 * @property recordId the ID in the catalog: of an edition for a book
 * @property reads the newest read is first
 * @property hidden no friend sees the item
 * @property opinion always `null` for an item on the cart
 * @property privateNotes only the owner gets them
 * @property crossedOut only the owner gets them. The reads are in the order of the card, and the opinions and the notes follow.
 * @property cratedFrom `null` for an item that isn't in the crate, and after the delete of its shelf
 * @property stackId `null`: the item stands. Items beside each other with the same value lie in one stack.
 */
data class Item(
    val id: Uuid,
    val kind: ItemKind,
    val recordId: Uuid,
    val place: Place,
    val status: ItemStatus?,
    val format: BookFormat?,
    val reads: List<Read>,
    val addedAt: Instant,
    val hidden: Boolean,
    val opinion: Opinion? = null,
    val privateNotes: String? = null,
    val cratedFrom: OldPlace? = null,
    val crossedOut: List<CrossedOutLine> = emptyList(),
    val stackId: Uuid? = null,
)

/** The rating and the review of a book that the user didn't finish. At least one of them isn't `null`. */
data class Opinion(val ratingQuarters: Int?, val review: String?)

/** @property date `null` when the user doesn't know it */
data class Read(val id: Uuid, val date: String?, val ratingQuarters: Int?, val review: String?)

enum class CrossedOutKind { READ, OPINION, NOTES }

/**
 * A line that the user crossed out, or a text that a save replaced and that the user never saw (P-125). It never changes: each crossing makes a new
 * [id]. It isn't a read, an opinion, or a note, so no rule counts it.
 *
 * @property text the review or the notes
 * @property readsAbove the number of the reads of the item above this line on the card. 0 for an opinion and for notes.
 */
data class CrossedOutLine(
    val id: Uuid,
    val kind: CrossedOutKind,
    val date: String? = null,
    val ratingQuarters: Int? = null,
    val text: String? = null,
    val readsAbove: Int = 0,
)

/** @property handOrder the order that the user made by hand, after a tidy-up. Empty: the present order is the one of the user. */
data class Shelf(val id: Uuid, val name: String, val itemIds: List<Uuid>, val handOrder: List<Uuid> = emptyList())

/**
 * The label of a deleted shelf that had books.
 *
 * @property id also the ID of the shelf when it comes back. It isn't the ID of the deleted shelf.
 * @property itemIds the books that come back with the shelf, in their old order
 * @property index the old place among the shelves
 */
data class OldShelf(val id: Uuid, val name: String, val itemIds: List<Uuid>, val index: Int)

data class CustomStatus(val id: Uuid, val name: String, val color: String)

/**
 * A deleted custom status.
 *
 * @property id also the ID of the status when it comes back. It isn't the ID of the deleted status.
 * @property itemIds the books that get the status back, in no order
 */
data class CutStatus(val id: Uuid, val name: String, val color: String, val itemIds: List<Uuid>)

/**
 * One wing of an account.
 *
 * @property crate the items in the crate, the oldest one first. [items] doesn't have them.
 * @property oldShelves the labels on the ring, the oldest one first
 * @property cutStatuses the oldest one is first
 */
data class Library(
    val accountId: Uuid,
    val wing: Wing,
    val shelves: List<Shelf>,
    val cart: List<Uuid>,
    val items: List<Item>,
    val customStatuses: List<CustomStatus>,
    val revision: Long,
    val crate: List<Item> = emptyList(),
    val oldShelves: List<OldShelf> = emptyList(),
    val cutStatuses: List<CutStatus> = emptyList(),
)

/** The entities and the lists that one call changed. Each one is complete. `null` means no change. */
data class LibraryChange(
    val wing: Wing,
    val revision: Long,
    val items: List<Item> = emptyList(),
    val removedItemIds: List<Uuid> = emptyList(),
    val shelves: List<Shelf> = emptyList(),
    val shelfOrder: List<Uuid>? = null,
    val cart: List<Uuid>? = null,
    val customStatuses: List<CustomStatus>? = null,
    val crate: List<Item>? = null,
    val oldShelves: List<OldShelf>? = null,
    val cutStatuses: List<CutStatus>? = null,
)

/** @property id the new entity */
data class Created(val id: Uuid, val change: LibraryChange)

/** The place in a request. The shelf ID isn't checked. */
sealed interface TargetPlace {
    data object Cart : TargetPlace
    data class OnShelf(val shelfId: String) : TargetPlace
}

/** @property pose `null`: an item keeps how it stands or lies, and a new item stands */
data class Target(val place: TargetPlace, val index: Int, val pose: Pose? = null)

/** How the user puts an item on a shelf. */
sealed interface Pose {
    data object Standing : Pose

    /** Flat on the board, also beside another stack. */
    data object NewStack : Pose

    /** @property itemId a lying item directly before or after the place. It isn't checked. */
    data class InStackOf(val itemId: String) : Pose
}

data class ReadValues(val date: String?, val ratingQuarters: Int?, val review: String?)

/** Without a rating and a review, the item has no opinion. */
data class OpinionValues(val ratingQuarters: Int?, val review: String?)
