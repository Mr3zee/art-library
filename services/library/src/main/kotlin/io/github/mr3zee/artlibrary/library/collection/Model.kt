package io.github.mr3zee.artlibrary.library.collection

import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.CoverCrops
import io.github.mr3zee.artlibrary.domain.GameCopy
import io.github.mr3zee.artlibrary.domain.Holding
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Venue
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
 * @property experiences the newest experience is first. A series has the ones of its seasons here too.
 * @property hidden no friend sees the item
 * @property opinion always `null` for an item on the cart
 * @property privateNotes only the owner gets them
 * @property crossedOut only the owner gets them. The experiences are in the order of the card, and the opinions and the notes follow.
 * @property cratedFrom `null` for an item that isn't in the crate, and after the delete of its shelf
 * @property stackId `null`: the item stands, or it is face-out. Items beside each other with the same value lie in one stack.
 * @property edition only for a game: the edition whose case is on the shelf
 * @property holdings the copies of a film or of a series, and the ones of a game beside [edition]. Only the owner gets them.
 * @property seasons only for a series: the seasons with a value, in the order of their numbers
 * @property totalMinutes only for a game: the total that the user wrote. `null`: the total is the sum of the plays.
 */
data class Item(
    val id: Uuid,
    val kind: ItemKind,
    val recordId: Uuid,
    val place: Place,
    val status: ItemStatus?,
    val format: BookFormat?,
    val experiences: List<Experience>,
    val addedAt: Instant,
    val hidden: Boolean,
    val opinion: Opinion? = null,
    val privateNotes: String? = null,
    val cratedFrom: OldPlace? = null,
    val crossedOut: List<CrossedOutLine> = emptyList(),
    val stackId: Uuid? = null,
    val faceOut: Boolean = false,
    val edition: GameCopy? = null,
    val holdings: List<Holding> = emptyList(),
    val seasons: List<SeasonProgress> = emptyList(),
    val totalMinutes: Int? = null,
    val coverCrops: CoverCrops? = null,
    /** Only on the wishlist: the tray of the reading wheel, from 0. */
    val tray: Int? = null,
) {
    /** @param number `null` for the complete work */
    fun opinionOf(number: Int?): Opinion? = if (number == null) opinion else season(number)?.opinion

    /** @param number `null` for the complete work */
    fun privateNotesOf(number: Int?): String? = if (number == null) privateNotes else season(number)?.privateNotes

    fun episodesSeen(number: Int): Int = season(number)?.episodes ?: 0

    private fun season(number: Int) = seasons.find { it.season == number }
}

/**
 * @property season 0 is the specials
 * @property episodes how many the user saw
 * @property opinion "Not finished": the rating and the review of a season that isn't finished
 * @property privateNotes only the owner gets them
 */
data class SeasonProgress(val season: Int, val episodes: Int = 0, val opinion: Opinion? = null, val privateNotes: String? = null)

/** The rating and the review of a book that the user didn't finish. At least one of them isn't `null`. */
data class Opinion(val ratingQuarters: Int?, val review: String?)

/**
 * One complete time through a work: a read, a watch, or a play.
 *
 * @property season only for a series. `null`: the complete work. It never changes.
 */
data class Experience(val id: Uuid, val season: Int?, val values: ExperienceValues)

enum class CrossedOutKind { EXPERIENCE, OPINION, NOTES }

/**
 * A line that the user crossed out, or a text that a save replaced and that the user never saw (P-125). It never changes: each crossing makes a new
 * [id]. It isn't an experience, an opinion, or a note, so no rule counts it.
 *
 * @property season `null`: a line of the complete work
 * @property text the review or the notes
 * @property experiencesAbove the number of the experiences of the same card above this line. 0 for an opinion and for notes.
 */
data class CrossedOutLine(
    val id: Uuid,
    val kind: CrossedOutKind,
    val season: Int? = null,
    val date: String? = null,
    val ratingQuarters: Int? = null,
    val text: String? = null,
    val venue: Venue? = null,
    val extent: PlayExtent? = null,
    val minutes: Int? = null,
    val experiencesAbove: Int = 0,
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

enum class DeliveryLineState {
    /** The search didn't answer yet. */
    OPEN,

    /** It waits for a place. */
    FOUND,
    NOT_FOUND,

    /** The sources of the catalog didn't answer. */
    NOT_AVAILABLE,

    /** The user ended the search before the answer. */
    STOPPED,

    /** Another line of a delivery has the same record. */
    TWICE,

    /** It has a place, and the user can still take the step back. */
    TAKEN,
}

/**
 * @property text what the user wrote
 * @property kind `null` without a [recordId]
 * @property recordId for the states `FOUND`, `TWICE`, and `TAKEN`
 * @property itemId only for the state `TAKEN`
 */
data class DeliveryLine(val id: Uuid, val text: String, val state: DeliveryLineState, val kind: ItemKind?, val recordId: Uuid?, val itemId: Uuid?)

/**
 * A list of new things that waits until the user gives each thing its place. Only the owner gets it.
 *
 * @property ready the first search is complete, or the user ended it. Before that, nothing can be taken.
 * @property lines at least one, in the order of the list
 */
data class Delivery(val id: Uuid, val ready: Boolean, val createdAt: Instant, val lines: List<DeliveryLine>)

/** What a client says about one line. */
sealed interface LineChange {
    val lineId: String

    /** The user corrected the text, or wants to look for the same text again. */
    data class Correction(override val lineId: String, val text: String) : LineChange

    /** @property text the text that the client looked for */
    data class Result(override val lineId: String, val text: String, val outcome: LineOutcome) : LineChange
}

sealed interface LineOutcome {
    /** @property recordId the caller checked it with the catalog */
    data class Found(val kind: ItemKind, val recordId: String) : LineOutcome
    data object NotFound : LineOutcome
    data object NotAvailable : LineOutcome
}

/** @property skippedLineIds the lines whose record the library has already. They stay. */
data class Taken(val skippedLineIds: List<Uuid>, val change: LibraryChange)

/**
 * One wing of an account.
 *
 * @property crate the items in the crate, the oldest one first. [items] doesn't have them.
 * @property oldShelves the labels on the ring, the oldest one first
 * @property cutStatuses the oldest one is first
 * @property deliveries in the order in which they come to the user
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
    /** The tray of each item of [cart], in the same order. */
    val cartTrays: List<Int> = emptyList(),
    val deliveries: List<Delivery> = emptyList(),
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
    /** The tray of each item of [cart], in the same order. It isn't `null` when [cart] isn't. */
    val cartTrays: List<Int>? = null,
    val deliveries: List<Delivery> = emptyList(),
    /** All deliveries in their order. A delivery that isn't in it is gone. */
    val deliveryOrder: List<Uuid>? = null,
)

/** @property id the new entity */
data class Created(val id: Uuid, val change: LibraryChange)

/** The place in a request. The shelf ID isn't checked. */
sealed interface TargetPlace {
    data object Cart : TargetPlace
    data class OnShelf(val shelfId: String) : TargetPlace

    /** Only for a line of a delivery. */
    data object Crate : TargetPlace
}

/** @property pose `null`: an item keeps how it stands or lies, and a new item stands */
data class Target(val place: TargetPlace, val index: Int, val pose: Pose? = null, val tray: TargetTray? = null)

/**
 * The tray of the wishlist for an item, and what the change does with the other trays. All numbers are the ones after the change.
 *
 * @property opened an empty tray comes in with this number, and all trays from there on get the next number
 * @property crossingItemIds the last items of the tray. They go to the start of the next one. They aren't checked.
 */
data class TargetTray(val number: Int, val opened: Int? = null, val crossingItemIds: List<String> = emptyList())

/** How the user puts an item on a shelf. The item stores it as a stack or as `faceOut`, and never as both. */
sealed interface Pose {
    data object Standing : Pose

    /** Flat on the board, also beside another stack. */
    data object NewStack : Pose

    /** @property itemId a lying item directly before or after the place. It isn't checked. */
    data class InStackOf(val itemId: String) : Pose

    /** The front cover is to the reader. */
    data object FaceOut : Pose
}

/**
 * @property date the day of the end. `null` when the user doesn't know it.
 * @property venue only for a film and for a series
 * @property extent only for a game
 * @property minutes the time of this play. Only for a game.
 */
data class ExperienceValues(
    val date: String?,
    val ratingQuarters: Int?,
    val review: String?,
    val venue: Venue? = null,
    val extent: PlayExtent? = null,
    val minutes: Int? = null,
)

/** Without a rating and a review, the item has no opinion. */
data class OpinionValues(val ratingQuarters: Int?, val review: String?)
