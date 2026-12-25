package io.github.mr3zee.artlibrary.api.export

import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.valueOrNull
import io.github.mr3zee.artlibrary.domain.shelfRating
import io.github.mr3zee.artlibrary.domain.totalMinutes

// The words of these files are English in each language of the app, as the names in the JSON files: other programs read the columns by their names.

/** One item with its record and its place. */
private class Row(val item: ArchiveItem, val record: ArchiveRecord?, val place: String, val shelf: String?, val room: ArchiveRoom) {
    val title: String get() = record?.title.orEmpty()
    val people: String get() = record?.people.orEmpty().joinToString("; ")
    val finished: List<ArchiveExperience> get() = item.history.filter { it.season == null }

    val status: String?
        get() = item.status?.let { statusWord(item.kind, it) } ?: room.ownStatuses.find { it.id == item.ownStatus }?.name

    val rating: Rating? get() = shelfRating(finished.map { rating(it.ratingQuarters) }, rating(item.notFinished?.ratingQuarters))
    val minutes: Long? get() = totalMinutes(item.totalMinutes, finished.map { it.minutes })
}

private class Column(val name: String, val value: (Row) -> Any?)

private fun rating(quarters: Int?): Rating? = quarters?.let { Rating.ofQuarters(it).valueOrNull() }

/** The places are in the order of the room: the shelves, the wishlist, the crate. */
private fun ArchiveRoom.rows(): List<Row> {
    val itemsById = items.associateBy { it.id }
    val recordsById = records.associateBy { it.id }
    fun rows(ids: List<String>, place: String, shelf: String? = null) = ids.mapNotNull(itemsById::get)
        .map { Row(it, recordsById[it.record], place, shelf, this) }
    return shelves.flatMap { rows(it.items, "Shelf", it.name) } + rows(wishlist, "Wishlist") + rows(crate.map { it.item }, "Crate")
}

private val commonColumns = listOf(
    Column("Where") { it.place },
    Column("Shelf") { it.shelf },
    Column("Status") { it.status },
    Column("Rating") { it.rating },
    Column("Not finished: rating") { rating(it.item.notFinished?.ratingQuarters) },
    Column("Not finished: review") { it.item.notFinished?.review },
    Column("Hidden from friends") { if (it.item.hiddenFromFriends) "Yes" else "No" },
    Column("Added") { it.item.addedAt },
    Column("Private notes") { it.item.privateNotes },
)

private val bookColumns = listOf(
    Column("Title") { it.title },
    Column("Subtitle") { it.record?.book?.subtitle },
    Column("Authors") { it.people },
    Column("Publisher") { it.record?.publishers?.joinToString("; ") },
    Column("Published") { it.record?.published },
    Column("ISBN-13") { it.record?.book?.isbn13 },
    Column("Pages") { it.record?.book?.pages },
    Column("Language") { it.record?.language },
    Column("Format") { row -> row.item.format?.let(::formatWord) },
    Column("Times read") { it.finished.size },
    Column("Last read") { it.finished.firstOrNull()?.date },
) + commonColumns

private val filmColumns = listOf(
    Column("Title") { it.title },
    Column("Original title") { it.record?.originalTitle },
    Column("Directors") { it.people },
    Column("Year") { it.record?.published },
    Column("Language") { it.record?.language },
    Column("Minutes") { it.record?.film?.minutes },
    Column("Copies") { it.item.copies.joinToString("; ", transform = ::copyWords) },
    Column("Times watched") { it.finished.size },
    Column("Last watched") { it.finished.firstOrNull()?.date },
) + commonColumns

private val seriesColumns = listOf(
    Column("Title") { it.title },
    Column("Original title") { it.record?.originalTitle },
    Column("Creators") { it.people },
    Column("Year") { it.record?.published },
    Column("Language") { it.record?.language },
    Column("Copies") { it.item.copies.joinToString("; ", transform = ::copyWords) },
    Column("Episodes seen") { row -> row.item.seasons.sumOf { it.episodes } },
    Column("Times watched") { it.finished.size },
    Column("Last watched") { it.finished.firstOrNull()?.date },
) + commonColumns

private val gameColumns = listOf(
    Column("Title") { it.title },
    Column("Original title") { it.record?.originalTitle },
    Column("Developers") { it.people },
    Column("Publishers") { it.record?.publishers?.joinToString("; ") },
    Column("Year") { it.record?.published },
    Column("Language") { it.record?.language },
    Column("Copy on the shelf") { row -> row.item.copyOnShelf?.let(::copyWords) },
    Column("Other copies") { it.item.copies.joinToString("; ", transform = ::copyWords) },
    Column("Minutes played") { it.minutes },
    Column("Times finished") { it.finished.size },
    Column("Last finished") { it.finished.firstOrNull()?.date },
) + commonColumns

/** The files with one row for each item: one file for each kind that the room has. */
internal fun ArchiveRoom.itemFiles(): List<ArchiveFile> = rows().groupBy { it.item.kind }.map { (kind, rows) ->
    val (name, columns) = when (kind) {
        ItemKind.BOOK -> "books" to bookColumns
        ItemKind.FILM -> "films" to filmColumns
        ItemKind.SERIES -> "series" to seriesColumns
        ItemKind.GAME -> "games" to gameColumns
    }
    val file = CsvFile(columns.map { it.name })
    for (row in rows) file.add(columns.map { it.value(row) })
    ArchiveFile("csv/$name.csv", file.toString())
}

/** One row for each read, showing, and play of all rooms. */
internal class HistoryFile {
    private val file = CsvFile(listOf("Kind", "Title", "By", "Season", "Date", "Rating", "Review", "Place", "Story or everything", "Minutes"))

    fun add(room: ArchiveRoom) {
        for (row in room.rows()) for (line in row.item.history) {
            file.add(
                listOf(
                    kindWord(row.item.kind), row.title, row.people, line.season, line.date, rating(line.ratingQuarters), line.review,
                    line.venue?.let(::venueWord), line.extent?.let(::extentWord), line.minutes,
                ),
            )
        }
    }

    fun toFile() = ArchiveFile("csv/history.csv", file.toString())
}

/** One row for each season of a series that has a value of its own. */
internal fun ArchiveRoom.seasonFile(): ArchiveFile? {
    val rows = rows().filter { it.item.seasons.isNotEmpty() }.ifEmpty { return null }
    val file = CsvFile(listOf("Series", "Season", "Episodes seen", "Not finished: rating", "Not finished: review", "Private notes"))
    for (row in rows) for (season in row.item.seasons) {
        file.add(
            listOf(
                row.title, season.season, season.episodes, rating(season.notFinished?.ratingQuarters), season.notFinished?.review, season.privateNotes,
            ),
        )
    }
    return ArchiveFile("csv/seasons.csv", file.toString())
}

private fun kindWord(kind: ItemKind): String = when (kind) {
    ItemKind.BOOK -> "Book"
    ItemKind.FILM -> "Film"
    ItemKind.SERIES -> "Series"
    ItemKind.GAME -> "Game"
}

/** The words of the room (P-178). `ItemWordsTest` in `shared/client` compares them. */
fun statusWord(kind: ItemKind, status: BuiltInStatus): String = when (status) {
    BuiltInStatus.NOT_STARTED -> when (kind) {
        ItemKind.BOOK -> "Unread"
        ItemKind.FILM -> "Not watched"
        ItemKind.SERIES -> "Not started"
        ItemKind.GAME -> "Not played"
    }

    BuiltInStatus.IN_PROGRESS -> when (kind) {
        ItemKind.BOOK -> "Reading"
        ItemKind.FILM, ItemKind.SERIES -> "Watching"
        ItemKind.GAME -> "Playing"
    }

    BuiltInStatus.FINISHED -> when (kind) {
        ItemKind.BOOK -> "Read"
        ItemKind.FILM, ItemKind.SERIES -> "Watched"
        ItemKind.GAME -> "Finished"
    }

    BuiltInStatus.POSTPONED -> "Postponed"
    BuiltInStatus.DROPPED -> "Dropped"
    BuiltInStatus.WAITING -> "Waiting for the next season"
    BuiltInStatus.ENDLESS -> "No end"
}

private fun formatWord(format: BookFormat): String = when (format) {
    BookFormat.PAPER -> "Paper"
    BookFormat.EBOOK -> "E-book"
    BookFormat.AUDIOBOOK -> "Audiobook"
}

private fun venueWord(venue: Venue): String = when (venue) {
    Venue.CINEMA -> "Cinema"
    Venue.HOME -> "At home"
    Venue.ELSEWHERE -> "Elsewhere"
}

private fun extentWord(extent: PlayExtent): String = when (extent) {
    PlayExtent.STORY -> "Story"
    PlayExtent.EVERYTHING -> "Everything"
}

/** For example `Blu-ray`, `PlayStation 5`, `PC (Steam)`, or `App Store (digital)`. */
private fun copyWords(copy: ArchiveCopy): String {
    copy.medium?.let { return mediumWord(it) }
    val platform = copy.ownPlatform?.name ?: copy.platform?.title.orEmpty()
    val more = copy.store?.title ?: if (copy.case == GameCase.DIGITAL) "digital" else null
    return if (more == null) platform else "$platform ($more)"
}

private fun mediumWord(medium: VideoMedium): String = when (medium) {
    VideoMedium.VHS -> "VHS"
    VideoMedium.DVD -> "DVD"
    VideoMedium.BLU_RAY -> "Blu-ray"
    VideoMedium.UHD_BLU_RAY -> "UHD Blu-ray"
    VideoMedium.DIGITAL -> "Digital"
}
