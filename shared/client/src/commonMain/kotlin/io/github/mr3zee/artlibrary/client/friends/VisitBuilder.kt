package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.friends.VisitPage
import io.github.mr3zee.artlibrary.api.friends.VisitResponse
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.friends.VisitedRead
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.domain.VisitLimits

/**
 * Puts the pages of one visit together. The gateway checks each page alone and stores nothing about a visit. So only this class sees all pages of an
 * instance that can be hostile.
 */
internal class VisitBuilder(private val first: VisitPage) {
    private val items = first.items.toMutableList()
    private var pages = 1
    private var size = first.size()

    /** All pages together have more than the first page allows. */
    val isTooLarge: Boolean get() = size > VisitLimits.maxSize(first.room?.itemCount ?: 0)
    val allowsNextPage: Boolean get() = VisitLimits.allowsNextPage(pages, size)

    /** Returns `false` for a page that doesn't follow the pages before. */
    fun add(page: VisitPage): Boolean {
        if (page.version != first.version || page.firstItem != items.size) return false
        if (page.items.isEmpty() && page.continuedReads.isEmpty()) return false
        if (page.continuedReads.isNotEmpty()) {
            val last = items.removeLastOrNull() ?: return false
            items += last.copy(reads = last.reads + page.continuedReads)
        }
        items += page.items
        pages++
        size += page.size()
        return true
    }

    /** Returns `null` when the items don't fill the shelves and the wishlist. */
    fun build(): VisitResponse? {
        val room = first.room ?: return VisitResponse(first.version)
        val counts = room.shelves.map { it.itemCount } + (room.cartItemCount ?: 0)
        if (items.size != room.itemCount || counts.any { it < 0 } || counts.sumOf { it.toLong() } != items.size.toLong()) return null
        // An item with the ID of an earlier one is absent. The user interface needs different IDs.
        val seen = mutableSetOf<String>()
        val shown = mutableListOf<VisitedItem>()
        var next = 0
        val lists = counts.map { count ->
            val list = items.subList(next, next + count).filter { seen.add(it.id) }
            next += count
            shown += list
            list.map { it.id }
        }
        val statuses = room.customStatuses.map { it.id }.toSet()
        val library = VisitedLibrary(
            ownerDisplayName = room.ownerDisplayName,
            shelves = room.shelves.mapIndexed { index, shelf -> Shelf(shelf.id, shelf.name, lists[index]) },
            cart = if (room.cartItemCount == null) null else lists.last(),
            items = shown.map { it.withKnownStatus(statuses) },
            customStatuses = room.customStatuses,
        )
        return VisitResponse(first.version, library)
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

    private fun VisitedItem.withKnownStatus(statuses: Set<String>): VisitedItem {
        val custom = status as? StatusRef.Custom ?: return this
        return if (custom.statusId in statuses) this else copy(status = null)
    }
}
