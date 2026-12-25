package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.friends.VisitedEdition
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.time.Instant

/**
 * Gives the room of a friend the type of the own library, so that the same code computes the boards and the books. The result has no private note, no
 * hidden book, and no time of an addition, because [VisitedLibrary] has none. Nothing sends it to a server.
 *
 * It returns the same objects for the items that didn't change, so a new page computes only the new books.
 */
internal class VisitedRooms {
    private class Known(val visited: VisitedItem, val item: LibraryItem, val edition: BookEdition)

    private var known = emptyMap<String, Known>()

    /** The addresses of all covers since the start of the visit. */
    val coverUrls = mutableSetOf<String>()

    fun item(itemId: String): VisitedItem? = known[itemId]?.visited

    fun toLibrary(room: VisitedLibrary): Library {
        val places = room.shelves.flatMap { shelf -> shelf.itemIds.map { it to ItemPlace.OnShelf(shelf.id) } }.toMap()
        known = room.items.associate { visited ->
            val place = places[visited.id] ?: ItemPlace.Cart
            val old = known[visited.id]?.takeIf { it.visited == visited && it.item.place == place }
            visited.id to (old ?: Known(visited, visited.toItem(place), visited.edition.toEdition(visited.id)).also { new ->
                new.edition.cover?.run { coverUrls += listOf(smallUrl, mediumUrl, coverUrl) }
            })
        }
        return Library(
            wing = Wing.BOOKS,
            shelves = room.shelves,
            cart = room.cart.orEmpty(),
            items = known.values.map { it.item },
            customStatuses = room.customStatuses,
            editions = known.values.map { it.edition },
            revision = 0,
        )
    }
}

private fun VisitedItem.toItem(place: ItemPlace) = LibraryItem(
    id = id,
    // A visit shows only the books.
    kind = ItemKind.BOOK,
    recordId = id,
    place = place,
    status = status,
    format = format,
    reads = reads.mapIndexed { index, read -> Experience("$id-read-$index", read.date, read.ratingQuarters, read.review) },
    addedAt = Instant.DISTANT_PAST,
    opinion = opinion?.let { Opinion(it.ratingQuarters, it.review) },
)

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
    // The cover of a friend has no key in the own catalog.
    cover = cover?.let { RecordCover(key = "", it.largeUrl, it.width, it.height, it.dominantColors, it.smallUrl, it.mediumUrl) },
    source = sourceKey?.source ?: BookSource.MANUAL,
    sourceKey = sourceKey?.key.orEmpty(),
)
