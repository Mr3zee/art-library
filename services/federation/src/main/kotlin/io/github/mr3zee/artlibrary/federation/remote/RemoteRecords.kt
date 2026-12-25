package io.github.mr3zee.artlibrary.federation.remote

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

// The checks of the records of another instance, which can be hostile. `RemoteRoom.kt` has the checks of everything else in a page.

// The frozen limits of `artlibrary.federation.v1`. They don't follow `shared/domain`, because the other instance can have another release.
private const val MAX_TITLE = 500
private const val MAX_PEOPLE = 50
private const val MAX_PERSON = 200
private const val MAX_PUBLISHER = 200
private const val MAX_COLORS = 5
private const val MAX_SEASONS_OF_SERIES = 200
private const val MAX_SEASON_NAME = 100
private val PAGES = 1..100_000
private val MILLIMETERS = 1..2_000
private val YEARS = 1_000..9_999
private val RUNTIME_MINUTES = 1..60_000

private val ISBN_13 = Regex("[0-9]{13}")
private val LANGUAGE = Regex("[a-z]{2,3}")
private val SOURCE_KEY = Regex("[A-Za-z0-9_-]{1,40}")

/** Returns the record with clean texts and only known values. */
internal fun SharedItem.Record.cleaned(): SharedItem.Record = when (this) {
    is SharedItem.Record.Edition -> SharedItem.Record.Edition(value.cleaned())
    is SharedItem.Record.Film -> SharedItem.Record.Film(value.cleaned())
    is SharedItem.Record.Series -> SharedItem.Record.Series(value.cleaned())
    is SharedItem.Record.Game -> SharedItem.Record.Game(SharedGame { work = value.work.cleaned() })
}

private fun SharedEdition.cleaned() = SharedEdition {
    val edition = this@cleaned
    if (edition.presence.hasSourceKey) edition.sourceKey.takeIf { it.isKnown() }?.let { sourceKey = it }
    title = line(edition.title, MAX_TITLE) ?: NO_NAME
    if (edition.presence.hasSubtitle) line(edition.subtitle, MAX_TITLE)?.let { subtitle = it }
    authors = names(edition.authors)
    if (edition.presence.hasPublisher) line(edition.publisher, MAX_PUBLISHER)?.let { publisher = it }
    if (edition.presence.hasPublishDate && isDate(edition.publishDate)) publishDate = edition.publishDate
    if (edition.presence.hasIsbn13 && ISBN_13.matches(edition.isbn13)) isbn13 = edition.isbn13
    if (edition.presence.hasPageCount && edition.pageCount in PAGES) pageCount = edition.pageCount
    if (edition.presence.hasHeightMm && edition.heightMm in MILLIMETERS) heightMm = edition.heightMm
    if (edition.presence.hasWidthMm && edition.widthMm in MILLIMETERS) widthMm = edition.widthMm
    if (edition.presence.hasThicknessMm && edition.thicknessMm in MILLIMETERS) thicknessMm = edition.thicknessMm
    if (edition.presence.hasLanguage && LANGUAGE.matches(edition.language)) language = edition.language
    if (edition.presence.hasCover) edition.cover.cleaned()?.let { cover = it }
}

private fun SharedEditionKey.isKnown(): Boolean =
    (source == SharedEditionSource.OPEN_LIBRARY || source == SharedEditionSource.GOOGLE_BOOKS) && SOURCE_KEY.matches(key)

private fun SharedFilm.cleaned() = SharedFilm {
    val film = this@cleaned
    work = film.work.cleaned()
    if (film.presence.hasRuntimeMinutes && film.runtimeMinutes in RUNTIME_MINUTES) runtimeMinutes = film.runtimeMinutes
}

private fun SharedSeries.cleaned() = SharedSeries {
    val series = this@cleaned
    work = series.work.cleaned()
    seasons = series.seasons.take(MAX_SEASONS_OF_SERIES).filter { it.number in SEASON_NUMBERS }.distinctBy { it.number }.sortedBy { it.number }
        .map { it.cleaned() }
}

private fun SharedSeriesSeason.cleaned() = SharedSeriesSeason {
    val season = this@cleaned
    number = season.number
    if (season.presence.hasName) line(season.name, MAX_SEASON_NAME)?.let { name = it }
    if (season.presence.hasEpisodes && season.episodes in EPISODES) episodes = season.episodes
    if (season.presence.hasYear && season.year in YEARS) year = season.year
}

private fun SharedWork.cleaned() = SharedWork {
    val shown = this@cleaned
    title = line(shown.title, MAX_TITLE) ?: NO_NAME
    people = names(shown.people)
    if (shown.presence.hasYear && shown.year in YEARS) year = shown.year
    if (shown.presence.hasCover) shown.cover.cleaned()?.let { cover = it }
}

private fun names(all: List<String>): List<String> = all.take(MAX_PEOPLE).mapNotNull { line(it, MAX_PERSON) }

/** Returns `null` for a cover with a wrong size. */
private fun SharedCover.cleaned(): SharedCover? {
    val shown = this
    if (shown.width !in COVER_SIDE || shown.height !in COVER_SIDE) return null
    return SharedCover {
        width = shown.width
        height = shown.height
        dominantColors = shown.dominantColors.take(MAX_COLORS).filter(COLOR::matches).ifEmpty { listOf(NO_COLOR) }
    }
}
