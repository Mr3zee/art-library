package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.SeasonProgress
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.newestDateFirst

// A series has one card for the complete work and one in the can of each season. In each function, a season of `null` is the card of the work.

internal fun LibraryItem.opinionOf(season: Int?): Opinion? = if (season == null) opinion else progressOf(season).opinion

internal fun LibraryItem.privateNotesOf(season: Int?): String? = if (season == null) privateNotes else progressOf(season).privateNotes

internal fun LibraryItem.progressOf(season: Int): SeasonProgress = seasons.find { it.season == season } ?: SeasonProgress(season)

internal fun LibraryItem.withOpinion(season: Int?, value: Opinion?): LibraryItem =
    if (season == null) copy(opinion = value) else with(progressOf(season).copy(opinion = value))

internal fun LibraryItem.withPrivateNotes(season: Int?, value: String?): LibraryItem =
    if (season == null) copy(privateNotes = value) else with(progressOf(season).copy(privateNotes = value))

/** A season without a value isn't in the list. */
internal fun LibraryItem.with(progress: SeasonProgress): LibraryItem {
    val others = seasons.filter { it.season != progress.season }
    return copy(seasons = if (progress == SeasonProgress(progress.season)) others else (others + progress).sortedBy { it.season })
}

/** The lines of one card, from the newest date to the oldest. */
internal fun LibraryItem.readsOf(season: Int?): List<Experience> = reads.filter { it.season == season }

/**
 * Changes one card with [edit]. The function gets a library in which the item has only the texts of this card, so the previews in this package don't
 * need to know seasons. The card of a season never changes the status of the series.
 */
internal fun Library.onCard(itemId: String, season: Int?, edit: (Library) -> Library): Library {
    val item = item(itemId) ?: return this
    if (item.kind != ItemKind.SERIES) return edit(this)
    val edited = edit(withItem(itemId) { it.onlyCard(season) })
    val card = edited.item(itemId) ?: return this
    return (if (season == null) edited else this).withItem(itemId) { item.withCard(season, card) }
}

private fun LibraryItem.onlyCard(season: Int?): LibraryItem = copy(
    reads = readsOf(season),
    opinion = opinionOf(season),
    privateNotes = privateNotesOf(season),
    crossedOut = crossedOut.filter { it.season == season },
)

private fun LibraryItem.withCard(season: Int?, card: LibraryItem): LibraryItem = copy(
    reads = (reads.filter { it.season != season } + card.reads.map { it.copy(season = season) })
        .sortedWith { a, b -> newestDateFirst.compare(a.partialDate, b.partialDate) },
    crossedOut = crossedOut.filter { it.season != season } + card.crossedOut.map { it.copy(season = season) },
    status = if (season == null) card.status else status,
).withOpinion(season, card.opinion).withPrivateNotes(season, card.privateNotes)

internal fun Library.withEpisodes(itemId: String, season: Int, episodes: Int): Library =
    withItem(itemId) { it.with(it.progressOf(season).copy(episodes = episodes)) }
