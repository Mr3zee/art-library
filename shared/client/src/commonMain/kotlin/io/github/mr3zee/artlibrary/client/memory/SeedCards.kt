package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.library.CrossedOutKind
import io.github.mr3zee.artlibrary.api.library.CrossedOutLine
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.Holding
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.SeasonProgress
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.records.toApi
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GameEdition
import io.github.mr3zee.artlibrary.domain.GamePart
import io.github.mr3zee.artlibrary.domain.GamePartKind
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.GameStore
import io.github.mr3zee.artlibrary.domain.ManualRecord
import io.github.mr3zee.artlibrary.domain.OwnPlatform
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.RecordDetails
import io.github.mr3zee.artlibrary.domain.Season
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.time.Instant

// The records that the demo reader wrote by hand, and what is on the cards of the demo wings. All of it is invented.

internal const val OWN_FILM = "film-by-hand"
internal const val OWN_SERIES = "series-by-hand"
internal const val OWN_GAME = "game-by-hand"

private val ownRecords = mapOf(
    OWN_FILM to ManualRecord("Our Summer at Pebble Quay", year = 2021, details = RecordDetails.Film(listOf("Demo Reader"), 23)),
    // A season without a number of episodes, a season with a year as its number, and the specials.
    OWN_SERIES to ManualRecord(
        "Grandmother's Weather Report",
        originalTitle = "Großmutters Wetterbericht",
        originalLanguage = "de",
        year = 1998,
        details = RecordDetails.Series(listOf("Demo Reader"), listOf(Season(0, "The lost tapes"), Season(1), Season(1998, episodes = 52, year = 1998))),
    ),
    OWN_GAME to ManualRecord(
        "Marble Post Office",
        year = 1992,
        details = RecordDetails.Game(
            developers = listOf("Demo Reader"),
            editions = listOf(GameEdition(GamePlatform.OTHER, GameCase.CARTRIDGE_BOX, OwnPlatform("Dozen Box", "DZB")), GameEdition(GamePlatform.PC, GameCase.DIGITAL)),
            parts = listOf(GamePart("Marble Post Office: Night Shift", GamePartKind.EXPANSION)),
        ),
    ),
)

/** The demo reader can correct these records. The ones from [addDemoRecords] are as from a source. */
internal fun MemoryState.addOwnRecords(account: MemoryAccount, wing: Wing) {
    for (id in if (wing == Wing.VIDEO) listOf(OWN_FILM, OWN_SERIES) else listOf(OWN_GAME)) {
        val colors = listOf("#5b4636", "#efe6d2")
        val cover = RecordCover("cover-$id", generatedCoverUrl(colors), 400, 600, colors).also { covers[it.key] = it }
        records[id] = StoredRecord(id, ownRecords.getValue(id), cover, createdBy = account.account.id, createdAt = Instant.DISTANT_PAST)
    }
}

/** Fills the card of an item on a shelf. The reads that it has stay. */
internal fun MemoryState.withDemoCard(wing: MemoryWing, item: LibraryItem): LibraryItem {
    val card = DemoCard(this, wing, item)
    val details = records.getValue(item.recordId).data.details
    when (details) {
        is RecordDetails.Film -> card.film()
        is RecordDetails.Series -> card.series(details)
        is RecordDetails.Game -> card.game(details)
    }
    return wing.inCardOrder(card.item)
}

private class DemoCard(private val state: MemoryState, private val wing: MemoryWing, var item: LibraryItem) {
    private fun line(
        date: String?, quarters: Int? = null, review: String? = null, season: Int? = null, venue: Venue? = null, extent: PlayExtent? = null, minutes: Int? = null,
    ) {
        val read = Experience(state.nextId("read"), date, quarters, review, season, venue, extent, minutes)
        wing.readNumbers[read.id] = state.nextNumber()
        item = item.copy(reads = item.reads + read)
    }

    private fun crossedOut(line: CrossedOutLine) {
        val id = state.nextId("line")
        wing.lineNumbers[id] = LineNumbers(if (line.kind == CrossedOutKind.READ) state.nextNumber() else null, state.nextNumber())
        item = item.copy(crossedOut = item.crossedOut + line.copy(id = id))
    }

    private fun status(status: BuiltInStatus) {
        item = item.copy(status = StatusRef.BuiltIn(status))
    }

    fun film() {
        val venues = listOf(Venue.CINEMA, Venue.HOME, null, Venue.ELSEWHERE)
        item = item.copy(reads = item.reads.mapIndexed { index, read -> read.copy(venue = venues[(read.date.orEmpty().last().code + index) % venues.size]) })
        when (item.recordId) {
            "film-1" -> {
                line("1999-12-31", 31, "The whole row laughed at the wrong place.", venue = Venue.CINEMA)
                crossedOut(CrossedOutLine("", CrossedOutKind.READ, "1998", ratingQuarters = 12, text = "It was another film.", venue = Venue.CINEMA))
                item = item.copy(
                    privateNotes = "Lend it to the neighbour first.",
                    holdings = listOf(VideoMedium.VHS, VideoMedium.DVD, VideoMedium.UHD_BLU_RAY).map(Holding::Video),
                )
            }
            "film-2" -> {
                status(BuiltInStatus.IN_PROGRESS)
                line("2011", 22, "In a tent, with the wrong subtitles.", venue = Venue.ELSEWHERE)
                item = item.copy(opinion = Opinion(26, "Good until the storm. I fell asleep."), holdings = listOf(Holding.Video(VideoMedium.BLU_RAY)))
            }
            "film-3" -> status(BuiltInStatus.DROPPED)
            OWN_FILM -> item = item.copy(holdings = listOf(Holding.Video(VideoMedium.DIGITAL)))
        }
    }

    private fun season(details: RecordDetails.Series, number: Int, seen: Int? = null, opinion: Opinion? = null, notes: String? = null) {
        val episodes = seen ?: checkNotNull(details.seasons.single { it.number == number }.episodes)
        item = item.copy(seasons = (item.seasons + SeasonProgress(number, episodes, opinion, notes)).sortedBy { it.season })
    }

    private fun finished(details: RecordDetails.Series, number: Int, date: String?, quarters: Int? = null, review: String? = null) {
        season(details, number)
        line(date, quarters, review, season = number, venue = Venue.HOME)
    }

    fun series(details: RecordDetails.Series) {
        when (item.recordId) {
            "series-2" -> for (number in 1..2) finished(details, number, "${2016 + number}", 28 + number * 4)
            // A finished season, one in progress with "Not finished", one that isn't started, and the specials.
            "series-3" -> {
                status(BuiltInStatus.IN_PROGRESS)
                finished(details, 1, "2024-11", 36, "The night bus is the best episode.")
                season(details, 2, seen = 4, opinion = Opinion(30, "Slower, but the choir is back."), notes = "Stop before the finale.")
                season(details, 0, seen = 1)
                item = item.copy(holdings = listOf(Holding.Video(VideoMedium.DVD)))
            }
            "series-5" -> {
                for (number in 1..5) finished(details, number, "${2012 + number}", listOf(null, 40, 33, 21, 38)[number - 1])
                crossedOut(CrossedOutLine("", CrossedOutKind.READ, "2013", ratingQuarters = 8, text = "Too many turnips.", season = 1))
            }
            // All episodes of the fifth season are punched, and the line isn't written yet.
            "series-8" -> {
                status(BuiltInStatus.IN_PROGRESS)
                for (number in 1..4) finished(details, number, "2025-0$number", 30 + number)
                season(details, 5)
            }
            "series-11" -> {
                status(BuiltInStatus.WAITING)
                for (number in 1..19) finished(details, number, date = null)
                // The second time, so the season is finished and in progress.
                finished(details, 20, "2019", 24)
                item = item.copy(seasons = item.seasons.map { if (it.season == 20) it.copy(episodes = 3) else it }, opinion = Opinion(34, "It became a part of the week."))
            }
            "series-12" -> {
                status(BuiltInStatus.DROPPED)
                for (number in 1..12) finished(details, number, "${1970 + number}")
                season(details, 13, seen = 2)
            }
            OWN_SERIES -> {
                status(BuiltInStatus.IN_PROGRESS)
                season(details, 1, seen = 7)
                season(details, 1998, seen = 30)
            }
        }
    }

    fun game(details: RecordDetails.Game) {
        val copies = details.editions.map { it.toApi() }.map { edition -> GameCopy(edition, GameStore.GOG.takeIf { edition.platform == GamePlatform.PC }) }
        // Every fifth game has no main copy yet, and every second one has all its editions.
        val number = item.recordId.substringAfter('-').toIntOrNull() ?: 0
        if (number % 5 != 4) {
            val others = if (number % 2 == 0) copies.drop(1).map(Holding::Game) else emptyList()
            item = item.copy(edition = copies.firstOrNull(), holdings = others)
        }
        item = item.copy(reads = item.reads.map { it.copy(extent = PlayExtent.STORY, minutes = 600 + number * 35) })
        when (item.recordId) {
            "game-1" -> {
                line("2024", 37, "Every moth has a name.", extent = PlayExtent.EVERYTHING, minutes = 2_745)
                crossedOut(CrossedOutLine("", CrossedOutKind.READ, "2023", text = "I gave up at the last door.", minutes = 90))
            }
            "game-2" -> {
                status(BuiltInStatus.ENDLESS)
                item = item.copy(ownTotalMinutes = 31_200, opinion = Opinion(33, "One more round."))
            }
            "game-3" -> status(BuiltInStatus.POSTPONED)
            "game-5" -> {
                status(BuiltInStatus.IN_PROGRESS)
                item = item.copy(opinion = Opinion(null, "The third cup is hard."), ownTotalMinutes = 540, privateNotes = "The code of the garage is 0412.")
            }
            // The own total wins against the longer play.
            "game-7" -> item = item.copy(ownTotalMinutes = 300)
            OWN_GAME -> line("1993", 40, "With my brother, on the floor.", extent = PlayExtent.EVERYTHING)
        }
    }
}
