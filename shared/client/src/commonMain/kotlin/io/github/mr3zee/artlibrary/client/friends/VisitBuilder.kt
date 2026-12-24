package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.friends.VisitPage
import io.github.mr3zee.artlibrary.api.friends.VisitResponse
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.friends.VisitedRead
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.domain.VisitLimits

/**
 * Puts the pages of one visit together. The gateway checks each page alone and stores nothing about a visit. So only this class sees all pages of an
 * instance that can be hostile.
 */
internal class VisitBuilder(private val first: VisitPage) {
    private val statuses = first.room?.customStatuses.orEmpty().map { it.id }.toSet()
    private val items = first.items.mapTo(mutableListOf()) { it.withKnownStatus() }
    private var hasMore = first.nextPage != null
    private var size = first.size()

    /** The number of items on each shelf, and then on the wishlist. */
    private val counts = first.room?.run { shelves.map { it.itemCount } + (cartItemCount ?: 0) }.orEmpty()

    var pages = 1
        private set
    val itemCount: Int get() = items.size
    val bookCount: Int = first.room?.itemCount ?: 0

    /** The numbers in the room fit together. */
    val isValid: Boolean = first.room == null || counts.all { it >= 0 } && counts.sumOf { it.toLong() } == bookCount.toLong()

    /** All pages together have more than the first page allows. */
    val isTooLarge: Boolean get() = size > VisitLimits.maxSize(bookCount)
    val allowsNextPage: Boolean get() = VisitLimits.allowsNextPage(pages, size)

    /** Returns `false` for a page that doesn't follow the pages before. */
    fun add(page: VisitPage): Boolean {
        if (page.version != first.version || page.firstItem != items.size) return false
        if (page.items.isEmpty() && page.continuedReads.isEmpty()) return false
        if (page.continuedReads.isNotEmpty()) {
            val last = items.removeLastOrNull() ?: return false
            items += last.copy(reads = last.reads + page.continuedReads)
        }
        page.items.mapTo(items) { it.withKnownStatus() }
        hasMore = page.nextPage != null
        pages++
        size += page.size()
        return true
    }

    /** Returns `null` when the items don't fill the shelves and the wishlist. */
    fun build(): VisitResponse? {
        if (first.room == null) return VisitResponse(first.version)
        if (!isValid || items.size != bookCount) return null
        return VisitResponse(first.version, part()?.library)
    }

    /** The room so far. Each part has the books of the part before at the same positions. */
    fun part(): VisitPart? {
        val room = first.room ?: return null
        // The next page can have more reads of the last item.
        val complete = if (hasMore) items.dropLast(1) else items
        // An item with the ID of an earlier one is absent. The user interface needs different IDs.
        val seen = mutableSetOf<String>()
        val shown = mutableListOf<VisitedItem>()
        val lists = mutableListOf<List<String>>()
        var next = 0
        for (count in counts) {
            val end = next + count
            val list = complete.subList(minOf(next, complete.size), minOf(end, complete.size)).filter { seen.add(it.id) }
            shown += list
            lists += list.map { it.id }
            next = end
            // The lists after this one have no item yet.
            if (end > complete.size) break
        }
        val isCartReached = lists.size == counts.size
        val growing = if (next <= complete.size) null else room.shelves.getOrNull(lists.size - 1)?.let { ItemPlace.OnShelf(it.id) } ?: ItemPlace.Cart
        val library = VisitedLibrary(
            ownerDisplayName = room.ownerDisplayName,
            shelves = room.shelves.zip(lists) { shelf, ids -> Shelf(shelf.id, shelf.name, ids) },
            cart = if (room.cartItemCount == null) null else if (isCartReached) lists.last() else emptyList(),
            items = shown,
            customStatuses = room.customStatuses,
        )
        return VisitPart(library, growing)
    }

    private fun VisitPage.size(): Long = items.sumOf { it.size() } + continuedReads.sumOf { it.size() }

    private fun VisitedItem.size(): Long {
        val texts = edition.run {
            listOfNotNull(title, subtitle, publisher, publishDate, isbn13, language, sourceKey?.key) + authors + cover?.dominantColors.orEmpty()
        }
        return VisitLimits.ITEM_SIZE + id.length + texts.sumOf { it.length.toLong() } + reads.sumOf { it.size() } +
            (opinion?.let { VisitLimits.READ_SIZE + (it.review?.length ?: 0) } ?: 0)
    }

    private fun VisitedRead.size(): Long = 0L + VisitLimits.READ_SIZE + (date?.length ?: 0) + (review?.length ?: 0)

    private fun VisitedItem.withKnownStatus(): VisitedItem {
        val custom = status as? StatusRef.Custom ?: return this
        return if (custom.statusId in statuses) this else copy(status = null)
    }
}

/**
 * The part of a room that is loaded.
 *
 * @property library the shelves up to the one of the last book, with their books so far. The later shelves are absent, because they would move when an
 * earlier one gets more books. The cart is empty until all shelves are complete.
 * @property growing the place that gets more books with the next page, or `null` when the room is complete
 */
class VisitPart internal constructor(val library: VisitedLibrary, val growing: ItemPlace?)
