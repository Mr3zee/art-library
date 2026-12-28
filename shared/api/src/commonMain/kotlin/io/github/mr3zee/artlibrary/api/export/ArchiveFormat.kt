package io.github.mr3zee.artlibrary.api.export

import io.github.mr3zee.artlibrary.api.library.DeliveryLineState
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.GameStore
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.time.Instant
import kotlinx.serialization.Serializable

// The JSON files of an export. They are a file format and not a part of the HTTP API, so they have their own types: a change of the API changes no
// file. A property that is `null` is absent in the JSON, and each list is present. `docs/media-model.md` describes each file.

/** Increase it with each change of the format after the first release. An import skips and counts what a newer version has. */
const val ARCHIVE_VERSION = 1

const val ARCHIVE_FORMAT = "art-library-export"

/** `manifest.json`. It is the last file, so an archive without it isn't complete. */
@Serializable
data class ArchiveManifest(
    val format: String,
    val version: Int,
    /** The version of the software of the instance. */
    val software: String,
    val createdAt: Instant,
    val options: ArchiveOptions,
    /** In the order of the rooms. */
    val rooms: List<ArchiveRoomFile>,
    /** The number of the pictures in `covers/`. */
    val covers: Int,
)

/** What the owner chose for this export. */
@Serializable
data class ArchiveOptions(val privateNotes: Boolean)

@Serializable
data class ArchiveRoomFile(val wing: Wing, val file: String, val items: Int)

/** `account.json`: what belongs to the owner and to no room. */
@Serializable
data class ArchiveAccount(
    val userName: String,
    val displayName: String,
    val friendsSee: ArchiveSharing,
    /** In the order of the rooms. */
    val rooms: List<ArchiveRoomSharing>,
)

/** The switches of the card "What friends see". */
@Serializable
data class ArchiveSharing(val ratings: Boolean, val dates: Boolean, val reviews: Boolean, val wishlist: Boolean, val progress: Boolean)

@Serializable
data class ArchiveRoomSharing(val wing: Wing, val friendsSeeIt: Boolean)

/** `rooms/books.json`, `rooms/video.json`, or `rooms/games.json`. An ID is valid only inside the archive. */
@Serializable
data class ArchiveRoom(
    val wing: Wing,
    /** In the order of the bookcase. */
    val shelves: List<ArchiveShelf>,
    /** The IDs of the items, in the order of the cart. */
    val wishlist: List<String>,
    /** The number of the tray of each item of the wishlist, in the same order, from 0. */
    val wishlistTrays: List<Int>,
    /** The oldest one is first. */
    val crate: List<ArchiveCrated>,
    /** The oldest one is first. */
    val ownStatuses: List<ArchiveStatus>,
    /** The labels of the deleted shelves. The oldest one is first. */
    val oldShelves: List<ArchiveOldShelf>,
    /** The deleted own statuses. The oldest one is first. */
    val cutStatuses: List<ArchiveCutStatus>,
    /** The lists of new things without a place. The next one is first. */
    val deliveries: List<ArchiveDelivery>,
    /** Shelf by shelf, then the wishlist, and then the crate. */
    val items: List<ArchiveItem>,
    /** What the items are about, in the order of the items, and then the records of the deliveries. */
    val records: List<ArchiveRecord>,
)

/** @property handOrder the order that the owner made by hand, after a tidy-up. Empty: [items] has it. */
@Serializable
data class ArchiveShelf(val id: String, val name: String, val items: List<String>, val handOrder: List<String>)

/**
 * An item in the crate.
 *
 * @property fromWishlist it was on the wishlist before
 * @property fromShelf the shelf where it was before. Absent when the shelf doesn't exist any more.
 * @property fromIndex its old place in the list
 */
@Serializable
data class ArchiveCrated(val item: String, val fromWishlist: Boolean, val fromShelf: String? = null, val fromIndex: Int? = null)

/** @property color `#rrggbb` */
@Serializable
data class ArchiveStatus(val id: String, val name: String, val color: String)

/**
 * @property items the ones that come back with the shelf
 * @property index the old place among the shelves
 */
@Serializable
data class ArchiveOldShelf(val id: String, val name: String, val items: List<String>, val index: Int)

/** @property items the ones that get the status back */
@Serializable
data class ArchiveCutStatus(val id: String, val name: String, val color: String, val items: List<String>)

/** A list of new things that waits until the owner gives each one its place. */
@Serializable
data class ArchiveDelivery(val createdAt: Instant, val lines: List<ArchiveDeliveryLine>)

/**
 * @property text what the owner wrote
 * @property kind present as [record]
 * @property record the ID of an [ArchiveRecord] of the same file, when the search found one
 */
@Serializable
data class ArchiveDeliveryLine(val text: String, val state: DeliveryLineState, val kind: ItemKind? = null, val record: String? = null)

@Serializable
data class ArchiveItem(
    val id: String,
    val kind: ItemKind,
    /** The ID of an [ArchiveRecord] of the same file. */
    val record: String,
    val addedAt: Instant,
    val hiddenFromFriends: Boolean,
    /** An item has this status, or [ownStatus], or none on the wishlist. */
    val status: BuiltInStatus? = null,
    /** The ID of an [ArchiveStatus] of the same file. */
    val ownStatus: String? = null,
    /** Only for a book. */
    val format: BookFormat? = null,
    /** The reads, the showings, and the plays. The newest one is first. */
    val history: List<ArchiveExperience>,
    /** "Not finished": a rating and a review without an end. */
    val notFinished: ArchiveOpinion? = null,
    val privateNotes: String? = null,
    val crossedOut: List<ArchiveCrossedOut>,
    /** Items beside each other with the same value lie in one stack. The first one is at the bottom. */
    val stack: String? = null,
    val faceOut: Boolean,
    /** Only for a game: the copy whose case is on the shelf. */
    val copyOnShelf: ArchiveCopy? = null,
    /** The other copies that the owner has. */
    val copies: List<ArchiveCopy>,
    /** Only for a series. */
    val seasons: List<ArchiveSeasonProgress>,
    /** Only for a game: the total that the owner wrote. Without it, the total is the sum of the plays. */
    val totalMinutes: Int? = null,
    val coverCrops: ArchiveCrops? = null,
)

/**
 * @property date `2015`, `2015-03`, or `2015-03-14`
 * @property ratingQuarters the rating from 1 to 10, times 4
 * @property season only for a series: the line is about this season. 0 is the specials.
 */
@Serializable
data class ArchiveExperience(
    val date: String? = null,
    val ratingQuarters: Int? = null,
    val review: String? = null,
    val season: Int? = null,
    val venue: Venue? = null,
    val extent: PlayExtent? = null,
    val minutes: Int? = null,
)

@Serializable
data class ArchiveOpinion(val ratingQuarters: Int? = null, val review: String? = null)

enum class ArchiveLineKind { HISTORY, NOT_FINISHED, PRIVATE_NOTES }

/**
 * A line that the owner crossed out.
 *
 * @property linesAbove the number of the lines of [ArchiveItem.history] with the same season above this one
 */
@Serializable
data class ArchiveCrossedOut(
    val kind: ArchiveLineKind,
    val date: String? = null,
    val ratingQuarters: Int? = null,
    val text: String? = null,
    val season: Int? = null,
    val venue: Venue? = null,
    val extent: PlayExtent? = null,
    val minutes: Int? = null,
    val linesAbove: Int,
)

/** A copy of a film or of a series has a [medium], and a copy of a game has all other properties. */
@Serializable
data class ArchiveCopy(
    val medium: VideoMedium? = null,
    val platform: GamePlatform? = null,
    val case: GameCase? = null,
    val store: GameStore? = null,
    val ownPlatform: ArchivePlatform? = null,
)

/** A platform that the owner named. */
@Serializable
data class ArchivePlatform(val name: String, val code: String)

/** @property episodes how many the owner saw */
@Serializable
data class ArchiveSeasonProgress(
    val season: Int,
    val episodes: Int,
    val notFinished: ArchiveOpinion? = null,
    val privateNotes: String? = null,
)

/**
 * The parts of a picture that the item shows.
 *
 * @property cover the key of the picture. A file in `covers/` has it as its name. The record can have another picture now: then the parts don't show.
 * @property standing on the spine of a standing item
 * @property lying on the spine of a lying item
 * @property poster only for a film and a series: on the lid of the can
 * @property front only for a series: on the front of a standing case. Without it, the front follows [poster].
 */
@Serializable
data class ArchiveCrops(
    val cover: String,
    val standing: ArchiveCrop? = null,
    val lying: ArchiveCrop? = null,
    val poster: ArchiveCrop? = null,
    val front: ArchiveFrontCrop? = null,
)

/** The middle of the part, in units of 1/10,000 of the cover. The size is in units of 1/10,000 of the largest part with the shape of the front. */
@Serializable
data class ArchiveFrontCrop(val middleX: Int, val middleY: Int, val size: Int)

/** One part, in units of 1/10,000 of the cover. */
@Serializable
data class ArchiveCrop(val left: Int, val top: Int, val height: Int)

/**
 * An edition of a book, a film, a series, or a game.
 *
 * A record that a user typed has all values. A record of an outside source has only its keys, and what a reader needs to know it: a source doesn't
 * allow that a file gives its data away, and another instance finds the rest with the keys.
 */
@Serializable
data class ArchiveRecord(
    val id: String,
    val kind: ItemKind,
    val typedByHand: Boolean,
    val keys: List<ArchiveKey>,
    val title: String,
    /** The authors, the directors, the creators, or the developers. */
    val people: List<String>,
    val originalTitle: String? = null,
    /** An ISO 639 code. For a book, the language of the edition. */
    val language: String? = null,
    /** `2015`, `2015-03`, or `2015-03-14` for a book. The year for each other kind. */
    val published: String? = null,
    val publishers: List<String>,
    /** Present only when the owner uploaded the picture or copied it from a friend. */
    val cover: ArchiveCover? = null,
    val book: ArchiveBook? = null,
    val film: ArchiveFilm? = null,
    val series: ArchiveSeries? = null,
    val game: ArchiveGame? = null,
)

/** The key of a record at an outside source. */
@Serializable
data class ArchiveKey(val source: String, val key: String)

/** @property file the name of the picture in the archive */
@Serializable
data class ArchiveCover(val file: String, val width: Int, val height: Int, val colors: List<String>)

@Serializable
data class ArchiveBook(
    val subtitle: String? = null,
    val isbn13: String? = null,
    val pages: Int? = null,
    val heightMm: Int? = null,
    val widthMm: Int? = null,
    val thicknessMm: Int? = null,
)

@Serializable
data class ArchiveFilm(val minutes: Int? = null)

@Serializable
data class ArchiveSeries(val seasons: List<ArchiveSeason>)

/** @property number 0 is the specials */
@Serializable
data class ArchiveSeason(val number: Int, val name: String? = null, val episodes: Int? = null, val year: Int? = null)

@Serializable
data class ArchiveGame(val editions: List<ArchiveCopy>, val additions: List<ArchiveAddition>)

@Serializable
data class ArchiveAddition(val name: String, val kind: GamePartKind)

/** `records-without-item.json`: what the owner typed by hand, and what no room has any more. */
@Serializable
data class ArchiveLooseRecords(val records: List<ArchiveRecord>)
