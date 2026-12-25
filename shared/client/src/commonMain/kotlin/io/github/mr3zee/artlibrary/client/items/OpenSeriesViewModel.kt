package io.github.mr3zee.artlibrary.client.items

import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.SetEpisodesRequest
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.api.records.Season
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.friends.SharingApi
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.client.library.item
import io.github.mr3zee.artlibrary.client.library.opinionOf
import io.github.mr3zee.artlibrary.client.library.progressOf
import io.github.mr3zee.artlibrary.client.library.rating
import io.github.mr3zee.artlibrary.client.library.readsOf
import io.github.mr3zee.artlibrary.client.library.withEpisodes
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.RecordLimits
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.shelfRating
import io.github.mr3zee.artlibrary.domain.toWords
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers

/**
 * @property seasons the rows of the strip: the seasons by their numbers, then the specials. Empty when nobody wrote a season: the series then has only
 * its own card.
 * @property media see [FilmParts.media]
 */
data class SeriesParts(val seasons: List<SeasonRow>, val media: List<VideoMedium>, val venues: List<VenueOption> = venueOptions)

/**
 * One row of the strip, and one can in the case.
 *
 * @property number 0 is the specials
 * @property title the number in words. [name] is the name of the season, or `null`.
 * @property counter the episodes in words, for example "4 of 10", or `null` before the first one
 * @property latest the newest line on the card of the season, or `null`
 * @property rating the rating of the newest line, or of the line "Not finished"
 * @property hasReview a line of the card or the line "Not finished" has a review
 * @property isOpen the card of this season is open
 * @property offersFinish the user punched the last episode and can write the line now, see [OpenItemViewModel.finishToday]
 * @property offersWatchAgain the season is seen and has a line, so [OpenSeriesViewModel.watchAgain] makes sense
 */
data class SeasonRow(
    val number: Int,
    val title: Message,
    val name: String?,
    val year: Int?,
    val rings: EpisodeRings,
    val counter: Message?,
    val state: SeasonState,
    val latest: Experience?,
    val rating: Rating?,
    val hasReview: Boolean,
    val isOpen: Boolean,
    val offersFinish: Boolean,
    val offersWatchAgain: Boolean,
)

/**
 * The episodes of a season, one ring for each.
 *
 * @property count the number of episodes, or `null` when nobody knows it. Each punch then adds a ring.
 * @property seen the number of punched rings. The user sees the episodes in their order.
 * @property hasDial there are too many rings for the row, so it has a counter with a dial
 */
data class EpisodeRings(val count: Int?, val seen: Int, val hasDial: Boolean) {
    val isComplete: Boolean get() = count != null && count > 0 && seen >= count

    companion object {
        const val MAX_RINGS = 24
    }
}

/** A season with a line is [FINISHED], except when the user sees it again now. Only a line finishes a season: the last punch doesn't. */
enum class SeasonState { NOT_STARTED, IN_PROGRESS, FINISHED }

/**
 * An open case of a series: the strip with all seasons, the card of the series, and the card in the can of each season.
 *
 * After [pullOut], the card of the series is open. A punch changes only the number of episodes: the status and the lines stay. After the last episode
 * of a season, the state offers [finishToday] for its card. The line of a season never finishes the series.
 */
class OpenSeriesViewModel(
    store: LibraryStore,
    drafts: Drafts,
    dateOrder: DateOrder,
    sharing: SharingApi,
    dispatcher: CoroutineDispatcher = Dispatchers.Main.immediate,
    writeDate: (PartialDate) -> String = PartialDate::toWords,
) : OpenItemViewModel<SeriesParts>(ItemKind.SERIES, store, drafts, dateOrder, sharing, dispatcher, writeDate) {
    override fun partsOf(library: Library, item: LibraryItem) = SeriesParts(
        seasons = item.seasonsWith(library.recordOf(item)).map { season ->
            item.row(season, isOpen = season.number == openSeason, isJustSeen = cards.lastPunched == CardKey(item.id, season.number))
        },
        media = item.media,
    )

    override fun offersFinish(library: Library, item: LibraryItem, card: CardKey): Boolean {
        val season = item.seasonsWith(library.recordOf(item)).find { it.number == card.season } ?: return super.offersFinish(library, item, card)
        return super.offersFinish(library, item, card) || item.isSeen(season, isJustSeen = cards.lastPunched == card)
    }

    /** Opens the card of a season. */
    fun openSeason(number: Int) {
        itemOfAction() ?: return refuse()
        if (seasonOf(number) == null) return refuse(ClientMessages.seriesNoSeason())
        openCard(number)
    }

    /** Opens the card of the complete series. */
    fun openSeries() {
        itemOfAction() ?: return refuse()
        openCard(season = null)
    }

    /**
     * Presses one ring. The next ring is punched, and a later ring is punched together with all before it. The last punched ring closes again. An
     * earlier ring does nothing.
     *
     * @param episode from 1
     */
    fun pressEpisode(season: Int, episode: Int) {
        val seen = openItem()?.progressOf(season)?.episodes ?: 0
        if (episode < 1 || episode < seen) return
        setEpisodes(season, if (episode == seen) seen - 1 else episode)
    }

    fun punchNext(season: Int) = setEpisodes(season, (openItem()?.progressOf(season)?.episodes ?: 0) + 1)

    /** Takes the last punch back. */
    fun unpunchLast(season: Int) = setEpisodes(season, ((openItem()?.progressOf(season)?.episodes ?: 0) - 1).coerceAtLeast(0))

    /** Starts the rings of the season again. The lines of its card stay. */
    fun watchAgain(season: Int) = setEpisodes(season, 0)

    /** Sets the number on the dial. */
    fun setEpisodes(season: Int, episodes: Int) {
        val item = shelfItem() ?: return
        val known = seasonOf(season) ?: return refuse(ClientMessages.seriesNoSeason())
        val shown = item.progressOf(season).episodes
        if (episodes == shown || episodes < 0) return
        val max = known.episodes ?: RecordLimits.EPISODES.last
        // A corrected record can have fewer episodes than the user saw. Then only the way back is open.
        if (episodes > max && episodes > shown) return refuse(ClientMessages.seriesNoEpisode(max))
        val card = CardKey(item.id, season)
        if (known.episodes == episodes) cards.lastPunched = card else if (cards.lastPunched == card) cards.lastPunched = null
        show(problem = null)
        change(
            preview = { it.withEpisodes(item.id, season, episodes) },
            // The number that the user saw. When another change came between, the server refuses this one.
            send = { setEpisodesSeen(item.id, season, SetEpisodesRequest(episodes, shown)) },
            isSaved = { it.item(item.id)?.progressOf(season)?.episodes == episodes },
        )
    }

    fun chooseVenue(venue: Venue?) = setVenue(venue)

    fun setMedium(medium: VideoMedium, isOwned: Boolean) = changeMedium(medium, isOwned)

    /** `library` doesn't know the seasons of a series, so this check is here. */
    private fun seasonOf(number: Int): Season? {
        val item = openItem() ?: return null
        return item.seasonsWith(library()?.recordOf(item)).find { it.number == number }
    }
}

internal fun Library.recordOf(item: LibraryItem): MediaRecord? = records.find { it.id == item.recordId }

/**
 * The seasons of the record, and the ones that only the cards know: a corrected record can lose a season, and its texts must stay in reach. The
 * specials are the last ones.
 */
internal fun LibraryItem.seasonsWith(record: MediaRecord?): List<Season> {
    val known = (record?.details as? RecordDetails.Series)?.seasons.orEmpty()
    val written = seasons.map { it.season } + reads.mapNotNull { it.season } + crossedOut.mapNotNull { it.season }
    val lost = written.distinct() - known.map { it.number }.toSet()
    return (known + lost.map { Season(it) }).sortedWith(compareBy({ it.number == SPECIALS }, { it.number }))
}

internal fun LibraryItem.stateOf(season: Season): SeasonState {
    val seen = progressOf(season.number).episodes
    val count = season.episodes
    val hasLine = reads.any { it.season == season.number }
    return when {
        seen > 0 && count != null && seen < count -> SeasonState.IN_PROGRESS
        hasLine -> SeasonState.FINISHED
        seen > 0 || opinionOf(season.number) != null -> SeasonState.IN_PROGRESS
        else -> SeasonState.NOT_STARTED
    }
}

private fun LibraryItem.ringsOf(season: Season): EpisodeRings {
    val seen = progressOf(season.number).episodes
    return EpisodeRings(season.episodes, seen, hasDial = maxOf(season.episodes ?: 0, seen) > EpisodeRings.MAX_RINGS)
}

/** All episodes are punched, and no line says it yet. After [OpenSeriesViewModel.watchAgain], the old line isn't about these punches. */
private fun LibraryItem.isSeen(season: Season, isJustSeen: Boolean): Boolean =
    ringsOf(season).isComplete && (isJustSeen || reads.none { it.season == season.number })

internal fun LibraryItem.row(season: Season, isOpen: Boolean, isJustSeen: Boolean): SeasonRow {
    val lines = readsOf(season.number)
    val opinion = opinionOf(season.number)
    val rings = ringsOf(season)
    val isOnShelf = status != null
    val isSeen = isSeen(season, isJustSeen)
    return SeasonRow(
        number = season.number,
        title = seasonTitle(season.number),
        name = season.name,
        year = season.year,
        rings = rings,
        counter = when {
            rings.count != null -> ClientMessages.seriesSeenOf(rings.seen, rings.count)
            rings.seen > 0 -> ClientMessages.seriesSeen(rings.seen)
            else -> null
        },
        state = stateOf(season),
        latest = lines.firstOrNull(),
        rating = shelfRating(lines.map { it.rating }, opinion?.rating),
        hasReview = lines.any { it.review != null } || opinion?.review != null,
        isOpen = isOpen,
        offersFinish = isOnShelf && (isSeen || opinion != null),
        offersWatchAgain = isOnShelf && !isSeen && rings.isComplete && lines.isNotEmpty(),
    )
}
