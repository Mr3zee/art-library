package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.friends.VisitPage
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.friends.VisitedOpinion
import io.github.mr3zee.artlibrary.api.friends.VisitedRead
import io.github.mr3zee.artlibrary.api.friends.VisitedRoom
import io.github.mr3zee.artlibrary.api.friends.VisitedShelf
import io.github.mr3zee.artlibrary.domain.Wing

private const val MAX_ITEMS = 500
private const val MAX_READS = 2_500
private const val MAX_BYTES = 384 * 1024

/** More than the bytes of a read or an item without its longest texts. */
private const val ENTRY_BYTES = 200

/** The place of a page: the item with the index [item], without its first [reads]. */
internal data class MemoryPlace(val item: Int = 0, val reads: Int = 0) {
    /** The gateway encrypts this text. */
    fun toText(accountId: String, friendId: String, wing: Wing, version: String) =
        listOf(accountId, friendId, wing, version, item, reads).joinToString(SEPARATOR)

    companion object {
        private const val SEPARATOR = "/"

        /** Returns `null` for a text of another visit, another room, or another version. */
        fun parse(text: String, accountId: String, friendId: String, wing: Wing, version: String): MemoryPlace? {
            val parts = text.split(SEPARATOR)
            if (parts.size != 6 || parts.take(4) != listOf(accountId, friendId, wing.name, version)) return null
            return MemoryPlace(parts[4].toIntOrNull() ?: return null, parts[5].toIntOrNull() ?: return null)
        }
    }
}

/** Has the limits of the `federation` service for one page. */
internal fun VisitedLibrary.page(version: String, place: MemoryPlace, toText: (MemoryPlace) -> String): VisitPage {
    var bytes = 0
    var reads = 0
    fun take(all: List<VisitedRead>) = all.takeWhile { read ->
        val size = ENTRY_BYTES + (read.review?.encodeToByteArray()?.size ?: 0)
        val fits = reads < MAX_READS && (bytes + size <= MAX_BYTES || reads == 0)
        if (fits) {
            bytes += size
            reads++
        }
        fits
    }

    val continued = if (place.reads == 0) emptyList() else take(items[place.item].reads.drop(place.reads))
    val firstItem = if (place.reads == 0) place.item else place.item + 1
    var next = if (place.reads == 0) place else {
        val read = place.reads + continued.size
        if (read < items[place.item].reads.size) place.copy(reads = read) else MemoryPlace(firstItem)
    }
    val shown = mutableListOf<VisitedItem>()
    while (next.reads == 0 && next.item < items.size && shown.size < MAX_ITEMS) {
        val item = items[next.item]
        val size = ENTRY_BYTES + item.record.toString().encodeToByteArray().size + item.opinions.sumOf { it.review?.encodeToByteArray()?.size ?: 0 }
        val isFirst = shown.isEmpty() && continued.isEmpty()
        if (!isFirst && bytes + size > MAX_BYTES) break
        val some = take(item.reads)
        if (some.size < item.reads.size && !isFirst) break
        bytes += size
        shown += item.copy(reads = some)
        next = if (some.size < item.reads.size) next.copy(reads = some.size) else MemoryPlace(next.item + 1)
    }
    return VisitPage(
        version = version,
        room = if (place == MemoryPlace()) room() else null,
        firstItem = firstItem,
        continuedReads = continued,
        items = shown,
        nextPage = if (next.item < items.size) toText(next) else null,
    )
}

private val VisitedItem.opinions: List<VisitedOpinion> get() = seasons.mapNotNull { it.opinion } + listOfNotNull(opinion)

private fun VisitedLibrary.room() = VisitedRoom(
    ownerDisplayName = ownerDisplayName,
    wings = wings,
    shelves = shelves.map { VisitedShelf(it.id, it.name, it.itemIds.size) },
    cartItemCount = cart?.size,
    itemCount = items.size,
    customStatuses = customStatuses,
)
