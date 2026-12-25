package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.client.library.BookcaseShape
import io.github.mr3zee.artlibrary.client.library.CrateShape
import io.github.mr3zee.artlibrary.client.library.bookFace
import io.github.mr3zee.artlibrary.client.library.withItemInCrate
import io.github.mr3zee.artlibrary.domain.Wing

/** With less free space than this, the thickest book that fits goes in. So a crate with many books is really full. */
private const val LAST_PLACE_MM = 45

/**
 * Puts books of the demo account into its crate: the last book of each shelf in turn, then the one before it, and so on. It ends when no book of
 * the shelves fits.
 */
internal fun MemoryState.fillCrate(count: Int) {
    if (count <= 0) return
    val account = accounts.getValue(InMemoryGateway.DEMO_USER_NAME)
    val room = account.wing(Wing.BOOKS)
    val old = room.library
    val bookcase = BookcaseShape()
    val editions = old.items.mapNotNull { editions[it.recordId]?.edition }
    val shelves = old.shelves.map { it.itemIds.asReversed() }
    val candidates = List(shelves.maxOf { it.size }) { index -> shelves.mapNotNull { it.getOrNull(index) } }.flatten()
        .associateWith { id -> old.copy(editions = editions).bookFace(id, bookcase)!! }.toMutableMap()
    var library = old
    val crated = mutableListOf<String>()
    var layout = CrateShape().arrange(emptyList())
    val faces = candidates.toMap()
    while (crated.size < count) {
        val fitting = candidates.values.filter(layout::fits)
        val next = (if (layout.freeMm < LAST_PLACE_MM) fitting.maxByOrNull { it.look.thicknessMm } else fitting.firstOrNull()) ?: break
        candidates -= next.itemId
        crated += next.itemId
        library = library.withItemInCrate(next.itemId)
        layout = CrateShape().arrange(crated.map(faces::getValue))
    }
    room.apply(
        MemoryChange(shelves = library.shelves, removedItemIds = crated.toList(), crate = library.crate),
    )
}
