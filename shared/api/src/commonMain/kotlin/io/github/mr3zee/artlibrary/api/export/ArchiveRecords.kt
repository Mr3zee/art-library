package io.github.mr3zee.artlibrary.api.export

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.domain.ItemKind

/** @param coverOf returns the picture when it is in the archive */
internal fun BookEdition.toArchive(coverOf: (RecordCover?) -> ArchiveCover?): ArchiveRecord {
    val known = ArchiveRecord(
        id = id,
        kind = ItemKind.BOOK,
        typedByHand = source == BookSource.MANUAL,
        keys = if (source == BookSource.MANUAL) emptyList() else listOf(ArchiveKey(source.name.lowercase(), sourceKey)),
        title = title,
        people = authors,
        published = publishDate,
        publishers = emptyList(),
        book = ArchiveBook(subtitle = subtitle, isbn13 = isbn13),
        cover = coverOf(cover),
    )
    if (!known.typedByHand) return known
    return known.copy(
        language = language,
        publishers = listOfNotNull(publisher),
        book = ArchiveBook(subtitle, isbn13, pageCount, heightMm, widthMm, thicknessMm),
    )
}

/** See the function for [BookEdition]. */
internal fun MediaRecord.toArchive(keys: List<ArchiveKey>, coverOf: (RecordCover?) -> ArchiveCover?): ArchiveRecord {
    val known = ArchiveRecord(
        id = id,
        kind = details.kind,
        typedByHand = manual,
        keys = keys,
        title = title,
        people = details.people,
        published = year?.toString(),
        publishers = emptyList(),
        cover = coverOf(cover),
    )
    if (!manual) return known
    val typed = known.copy(originalTitle = originalTitle, language = originalLanguage)
    return when (val details = details) {
        is RecordDetails.Film -> typed.copy(film = ArchiveFilm(details.runtimeMinutes))
        is RecordDetails.Series -> typed.copy(
            series = ArchiveSeries(details.seasons.map { ArchiveSeason(it.number, it.name, it.episodes, it.year) }),
        )

        is RecordDetails.Game -> typed.copy(
            publishers = details.publishers,
            game = ArchiveGame(details.editions.map { it.toArchive() }, details.parts.map { ArchiveAddition(it.name, it.kind) }),
        )
    }
}

private val RecordDetails.kind: ItemKind
    get() = when (this) {
        is RecordDetails.Film -> ItemKind.FILM
        is RecordDetails.Series -> ItemKind.SERIES
        is RecordDetails.Game -> ItemKind.GAME
    }

private val RecordDetails.people: List<String>
    get() = when (this) {
        is RecordDetails.Film -> directors
        is RecordDetails.Series -> creators
        is RecordDetails.Game -> developers
    }

private fun GameEdition.toArchive() = ArchiveCopy(
    platform = platform,
    case = case,
    ownPlatform = ownPlatform?.let { ArchivePlatform(it.name, it.code) },
)

internal fun GameCopy.toArchive(): ArchiveCopy = edition.toArchive().copy(store = store)
