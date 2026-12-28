package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.friends.VisitedCover
import io.github.mr3zee.artlibrary.api.friends.VisitedEdition
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.friends.VisitedMedia
import io.github.mr3zee.artlibrary.api.friends.VisitedOpinion
import io.github.mr3zee.artlibrary.api.friends.VisitedPose
import io.github.mr3zee.artlibrary.api.library.CoverCrops
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.SeasonProgress
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import kotlin.time.Instant

/**
 * Gives the room of a friend the type of the own library, so that the same code computes the boards and the books. The result has no private note, no
 * hidden book, and no time of an addition, because [VisitedLibrary] has none. Nothing sends it to a server.
 *
 * It returns the same objects for the items that didn't change, so a new page computes only the new books.
 */
internal class VisitedRooms {
    /** One of [edition] and [record] is `null`. */
    private class Known(val visited: VisitedItem, place: ItemPlace, stackId: String?) {
        val item: LibraryItem = visited.toItem(place, stackId)
        val edition: BookEdition? = (visited.record as? VisitedEdition)?.toEdition(visited.id)
        val record: MediaRecord? = (visited.record as? VisitedMedia)?.toRecord(visited.id)
    }

    private var known = emptyMap<String, Known>()

    /** The addresses of all covers since the start of the visit. */
    val coverUrls = mutableSetOf<String>()

    fun item(itemId: String): VisitedItem? = known[itemId]?.visited

    fun toLibrary(room: VisitedLibrary): Library {
        val stacks = room.stacks()
        val places = room.shelves.flatMap { shelf -> shelf.itemIds.map { it to ItemPlace.OnShelf(shelf.id) } }.toMap()
        known = room.items.associate { visited ->
            val place = places[visited.id] ?: ItemPlace.Cart
            val old = known[visited.id]?.takeIf { it.visited == visited && it.item.place == place && it.item.stackId == stacks[visited.id] }
            visited.id to (old ?: Known(visited, place, stacks[visited.id]).also { visited.record.cover?.run { coverUrls += listOf(smallUrl, mediumUrl, largeUrl) } })
        }
        return Library(
            wing = room.wing,
            shelves = room.shelves,
            cart = room.cart.orEmpty(),
            items = known.values.map { it.item },
            customStatuses = room.customStatuses,
            editions = known.values.mapNotNull { it.edition },
            revision = 0,
            records = known.values.mapNotNull { it.record },
            cartTrays = room.trays(),
        )
    }
}

/** The trays of the friend's wheel. Empty when the friend's instance sends no numbers, or wrong ones: then the items fill the trays without a gap. */
private fun VisitedLibrary.trays(): List<Int> {
    val trays = items.associate { it.id to it.tray }
    val numbers = cart.orEmpty().mapNotNull(trays::get)
    return numbers.takeIf { it.size == cart?.size && it == it.sorted() }.orEmpty()
}

/** The own library has an ID for each stack. Here it is the ID of the item at the bottom, so it tells the visitor nothing new. */
private fun VisitedLibrary.stacks(): Map<String, String> = buildMap {
    val poses = items.associate { it.id to it.pose }
    for (list in shelves.map { it.itemIds } + listOf(cart.orEmpty())) {
        var bottom: String? = null
        for (id in list) {
            bottom = when (poses[id]) {
                VisitedPose.LYING -> id
                // The first item of a list lies on nothing, also when a hostile instance tells something else.
                VisitedPose.ON_ITEM_BEFORE -> bottom ?: id
                VisitedPose.STANDING, VisitedPose.FACE_OUT, null -> null
            }
            bottom?.let { put(id, it) }
        }
    }
}

private fun VisitedItem.toItem(place: ItemPlace, stackId: String?) = LibraryItem(
    id = id,
    kind = kind,
    recordId = id,
    place = place,
    status = status,
    format = format,
    reads = reads.mapIndexed { index, read ->
        Experience("$id-read-$index", read.date, read.ratingQuarters, read.review, read.season, read.venue, read.extent, read.minutes)
    },
    addedAt = Instant.DISTANT_PAST,
    opinion = opinion?.toOwn(),
    stackId = stackId,
    faceOut = pose == VisitedPose.FACE_OUT,
    coverCrops = toCoverCrops(),
    edition = copies.edition,
    holdings = copies.holdings,
    seasons = seasons.map { SeasonProgress(it.season, it.episodes, it.opinion?.toOwn()) },
    ownTotalMinutes = ownTotalMinutes,
)

/** The instance of the friend sends only the parts of the picture that it shows, so the key of each visited picture is enough. */
private fun VisitedItem.toCoverCrops(): CoverCrops? =
    CoverCrops(VISITED_COVER_KEY, standingCrop, lyingCrop, posterCrop, frontCrop).takeIf { it != CoverCrops(VISITED_COVER_KEY) }

private fun VisitedOpinion.toOwn() = Opinion(ratingQuarters, review)

private fun VisitedMedia.toRecord(id: String) = MediaRecord(id = id, title = title, year = year, cover = cover?.toOwn(), details = details)

private fun VisitedEdition.toEdition(id: String) = BookEdition(
    id = id,
    title = title,
    subtitle = subtitle,
    authors = authors,
    publisher = publisher,
    publishDate = publishDate,
    pageCount = pageCount,
    language = language,
    heightMm = heightMm,
    widthMm = widthMm,
    thicknessMm = thicknessMm,
    isbn13 = isbn13,
    cover = cover?.toOwn(),
    source = sourceKey?.source ?: BookSource.MANUAL,
    sourceKey = sourceKey?.key.orEmpty(),
)

/** The cover of a friend has no key in the own catalog. */
/** A visitor doesn't get the key of a picture. */
private const val VISITED_COVER_KEY = ""

private fun VisitedCover.toOwn() = RecordCover(key = VISITED_COVER_KEY, largeUrl, width, height, dominantColors, smallUrl, mediumUrl)
