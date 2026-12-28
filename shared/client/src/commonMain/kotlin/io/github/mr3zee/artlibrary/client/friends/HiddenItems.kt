package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.items.SPECIALS
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing

/**
 * The hidden items of one own room.
 *
 * @property items in the order of the library. `null`: the library of the room isn't there yet, or its load failed.
 * @property failure why the load failed, or `null`
 */
data class HiddenRoom(val wing: Wing, val items: List<HiddenItem>?, val failure: Message? = null)

/**
 * An own item that no friend sees, with the facts that name it on a list.
 *
 * @property title `null` when the catalog doesn't have the record
 * @property people the authors of a book, the directors of a film, or the developers of a game. Always empty for a series: its years name it.
 * @property firstYear `null` for a book, and when nobody knows it
 * @property lastYear only for a series with seasons of several years
 */
data class HiddenItem(val itemId: String, val kind: ItemKind, val title: String?, val people: List<String>, val firstYear: Int?, val lastYear: Int?)

/** The items of the shelves and of the cart that no friend sees. An item in the crate isn't a part of them: friends never see the crate. */
internal fun Library.hiddenItems(): List<HiddenItem> {
    val hidden = items.filter { it.hidden }
    val ids = hidden.mapTo(mutableSetOf()) { it.recordId }
    val editions = editions.filter { it.id in ids }.associateBy { it.id }
    val records = records.filter { it.id in ids }.associateBy { it.id }
    return hidden.map { it.toHiddenItem(editions[it.recordId], records[it.recordId]) }
}

private fun LibraryItem.toHiddenItem(edition: BookEdition?, record: MediaRecord?): HiddenItem {
    val details = record?.details
    val seasonYears = (details as? RecordDetails.Series)?.seasons.orEmpty().filter { it.number != SPECIALS }.mapNotNull { it.year }
    val firstYear = record?.year ?: seasonYears.minOrNull()
    return HiddenItem(
        itemId = id,
        kind = kind,
        title = edition?.title ?: record?.title,
        people = when (details) {
            is RecordDetails.Film -> details.directors
            is RecordDetails.Game -> details.developers
            is RecordDetails.Series -> emptyList()
            null -> edition?.authors.orEmpty()
        },
        firstYear = firstYear,
        lastYear = seasonYears.maxOrNull()?.takeIf { firstYear != null && it > firstYear },
    )
}
