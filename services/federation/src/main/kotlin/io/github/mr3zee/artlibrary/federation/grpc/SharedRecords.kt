@file:OptIn(ExperimentalRpcApi::class)

package io.github.mr3zee.artlibrary.federation.grpc

import io.github.mr3zee.artlibrary.catalog.v1.Cover
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.EditionSource
import io.github.mr3zee.artlibrary.catalog.v1.Record
import io.github.mr3zee.artlibrary.catalog.v1.Season
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.VisitLimits
import io.github.mr3zee.artlibrary.federation.v1.SharedCover
import io.github.mr3zee.artlibrary.federation.v1.SharedEdition
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionKey
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionSource
import io.github.mr3zee.artlibrary.federation.v1.SharedFilm
import io.github.mr3zee.artlibrary.federation.v1.SharedGame
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedSeries
import io.github.mr3zee.artlibrary.federation.v1.SharedSeriesSeason
import io.github.mr3zee.artlibrary.federation.v1.SharedWork
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.presence
import java.security.MessageDigest
import kotlinx.io.readByteArray
import kotlinx.rpc.grpc.marshaller.grpcMarshallerOf
import kotlinx.rpc.internal.utils.ExperimentalRpcApi

// What a friend gets of a record of the catalog: `SharedItem.record` of the contract. Only this file reads a record of the catalog for a friend.

internal val SharedItem.Record.kind: ItemKind
    get() = when (this) {
        is SharedItem.Record.Edition -> ItemKind.BOOK
        is SharedItem.Record.Film -> ItemKind.FILM
        is SharedItem.Record.Series -> ItemKind.SERIES
        is SharedItem.Record.Game -> ItemKind.GAME
    }

internal val SharedItem.Record.seasons: List<SharedSeriesSeason> get() = (this as? SharedItem.Record.Series)?.value?.seasons.orEmpty()

/** The size by the rules of [VisitLimits]. */
internal fun SharedItem.Record.visitSize(): Long {
    val texts = when (this) {
        is SharedItem.Record.Edition -> value.run {
            listOf(title, subtitle, publisher, publishDate, isbn13, language, sourceKey.key) + authors + cover.dominantColors
        }
        is SharedItem.Record.Film -> value.work.texts()
        is SharedItem.Record.Series -> value.work.texts() + value.seasons.map { it.name }
        is SharedItem.Record.Game -> value.work.texts()
    }
    return texts.sumOf { it.length.toLong() } + seasons.size * VisitLimits.READ_SIZE
}

private fun SharedWork.texts(): List<String> = people + cover.dominantColors + title

private val itemMarshaller = grpcMarshallerOf<SharedItem>()

/**
 * A record of the catalog for an answer to a friend.
 *
 * @property shown what the friend gets
 * @property coverKey stays on this instance: it is a hash of the picture. `null` for a record without a cover.
 */
internal class RecordForFriend(val shown: SharedItem.Record, val coverKey: String?) {
    /** The key is in it, because a new picture can change which parts of the cover the friend gets. */
    fun hash(): ByteArray {
        // The record is a part of a message, because its type alone isn't one.
        val bytes = itemMarshaller.encode(SharedItem { record = shown }).readByteArray()
        val digest = MessageDigest.getInstance("SHA-256")
        digest.update(bytes)
        coverKey?.let { digest.update(it.encodeToByteArray()) }
        return digest.digest()
    }
}

// Books.

internal fun Edition.toShared() = SharedItem.Record.Edition(SharedEdition {
    val edition = this@toShared
    edition.toSourceKey()?.let { sourceKey = it }
    title = edition.title
    if (edition.presence.hasSubtitle) subtitle = edition.subtitle
    authors = edition.authors
    if (edition.presence.hasPublisher) publisher = edition.publisher
    if (edition.presence.hasPublishDate) publishDate = edition.publishDate
    if (edition.presence.hasIsbn13) isbn13 = edition.isbn13
    if (edition.presence.hasPageCount) pageCount = edition.pageCount
    if (edition.presence.hasHeightMm) heightMm = edition.heightMm
    if (edition.presence.hasWidthMm) widthMm = edition.widthMm
    if (edition.presence.hasThicknessMm) thicknessMm = edition.thicknessMm
    if (edition.presence.hasLanguage) language = edition.language
    if (edition.presence.hasCover) cover = edition.cover.toShared()
})

/** A manual edition has no key, because its key is the ID of the edition. */
private fun Edition.toSourceKey(): SharedEditionKey? {
    val shared = when (source) {
        EditionSource.OPEN_LIBRARY -> SharedEditionSource.OPEN_LIBRARY
        EditionSource.GOOGLE_BOOKS -> SharedEditionSource.GOOGLE_BOOKS
        EditionSource.MANUAL, EditionSource.UNSPECIFIED, is EditionSource.UNRECOGNIZED -> return null
    }
    return SharedEditionKey {
        source = shared
        key = sourceKey
    }
}

/** Without the key: it is a hash of the image. */
private fun Cover.toShared() = SharedCover {
    width = this@toShared.width
    height = this@toShared.height
    dominantColors = this@toShared.dominantColors
}

// Films, series, and games. A friend gets only what the room draws. So the original title, the publishers, the additions of a game, "a user typed it",
// and the keys of outside databases stay here. The platforms of a game are in the copies of the item: a record can name platforms that the owner doesn't
// have.

/** Returns `null` for a record without a known kind. It is absent, as one that the catalog doesn't have. */
internal fun Record.toShared(): SharedItem.Record? = when (val details = details) {
    is Record.Details.Film -> SharedItem.Record.Film(SharedFilm {
        work = toWork(details.value.directors)
        if (details.value.presence.hasRuntimeMinutes) runtimeMinutes = details.value.runtimeMinutes
    })
    is Record.Details.Series -> SharedItem.Record.Series(SharedSeries {
        work = toWork(details.value.creators)
        seasons = details.value.seasons.map { it.toShared() }
    })
    is Record.Details.Game -> SharedItem.Record.Game(SharedGame { work = toWork(details.value.developers) })
    null -> null
}

private fun Record.toWork(shownPeople: List<String>) = SharedWork {
    val record = this@toWork
    title = record.title
    people = shownPeople
    if (record.presence.hasYear) year = record.year
    if (record.presence.hasCover) cover = record.cover.toShared()
}

private fun Season.toShared() = SharedSeriesSeason {
    val season = this@toShared
    number = season.number
    if (season.presence.hasName) name = season.name
    if (season.presence.hasEpisodes) episodes = season.episodes
    if (season.presence.hasYear) year = season.year
}
