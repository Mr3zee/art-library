package io.github.mr3zee.artlibrary.client.items

import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.SetEpisodesRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.api.records.Season
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.RecordLimits
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest

internal fun seriesOf(vararg seasons: Pair<Int, Int?>) = RecordDetails.Series(seasons = seasons.map { (number, episodes) -> Season(number, episodes = episodes) })

class OpenSeriesViewModelTest {
    private class Case(val room: ItemRoom, val model: OpenSeriesViewModel) {
        val state get() = model.state.value
        val rows get() = checkNotNull(state.parts).seasons
        fun row(number: Int) = rows.single { it.number == number }
        suspend fun seen(season: Int) = room.saved().seasons.find { it.season == season }?.episodes ?: 0
    }

    private suspend fun TestScope.case(vararg seasons: Pair<Int, Int?>, onCart: Boolean = false): Case {
        val room = ItemRoom(this, ItemKind.SERIES)
        room.add(seriesOf(*seasons), onCart)
        return Case(room, room.series().apply { pullOut(room.itemId) })
    }

    @Test
    fun theStripHasTheSeasonsAndThenTheSpecials() = runTest {
        val case = case(0 to 2, 1 to 10, 2 to null, 1998 to 40)
        assertEquals(listOf(1, 2, 1998, 0), case.rows.map { it.number })
        assertEquals(listOf("client.series.season", "client.series.season", "client.series.season", "client.series.specials"), case.rows.map { it.title.id })
        // A year is no quantity, so it is a text.
        assertEquals<Any?>("1998", case.row(1998).title.args["number"])
        assertEquals(listOf(false, false, true, false), case.rows.map { it.rings.hasDial })
        assertNull(case.row(2).counter)
        assertEquals("client.series.seen-of", case.row(1).counter?.id)
        assertTrue(case.rows.all { it.state == SeasonState.NOT_STARTED })
        assertEquals(emptyList(), case().rows)
    }

    @Test
    fun aPressPunchesTheRingsUpToItAndTheLastOneCloses() = runTest {
        val case = case(1 to 10)
        case.model.pressEpisode(1, 1)
        case.model.pressEpisode(1, 6)
        assertEquals(6, case.seen(1))
        case.model.pressEpisode(1, 3)
        assertEquals(6, case.seen(1))
        case.model.pressEpisode(1, 6)
        case.model.punchNext(1)
        case.model.unpunchLast(1)
        assertEquals(5, case.seen(1))
        assertEquals(SeasonState.IN_PROGRESS, case.row(1).state)
        assertEquals<Any?>(mapOf("seen" to 5, "count" to 10), case.row(1).counter?.args)
        case.model.setEpisodes(1, 0)
        case.model.unpunchLast(1)
        assertEquals(0, case.seen(1))
        assertEquals(emptyList(), case.room.saved().seasons)
        case.model.pressEpisode(1, 11)
        assertEquals("client.series.no-episode", case.state.problem?.message?.id)
        case.model.punchNext(7)
        assertEquals("client.series.no-season", case.state.problem?.message?.id)
        case.model.openSeason(7)
        assertEquals("client.series.no-season", case.state.problem?.message?.id)
    }

    @Test
    fun fastPunchesArriveOneAfterTheOther() = runTest {
        val case = case(1 to 10)
        val gate = case.room.api.stop("setEpisodesSeen")
        repeat(3) { case.model.punchNext(1) }
        assertEquals(3, case.row(1).rings.seen)
        gate.complete(Unit)
        assertEquals(3, case.seen(1))
        assertNull(case.state.problem)
    }

    @Test
    fun aPunchNeverOverwritesTheNumberOfAnotherDevice() = runTest {
        val case = case(1 to 10)
        case.room.other.setEpisodesSeen(case.room.itemId, 1, SetEpisodesRequest(8, 0))
        case.model.punchNext(1)
        assertEquals("client.item.changed", case.state.problem?.message?.id)
        assertEquals(8 to 8, case.seen(1) to case.row(1).rings.seen)
        case.model.punchNext(1)
        assertEquals(9, case.seen(1))
        // The answer is lost, but the library shows the punch.
        case.room.api.lose("setEpisodesSeen", noConnection)
        case.model.punchNext(1)
        assertNull(case.state.problem)
        assertEquals(10, case.seen(1))
    }

    @Test
    fun theLastPunchOffersALineAndWritesNothing() = runTest {
        val case = case(1 to 2, 2 to 2)
        case.model.openSeason(1)
        case.model.punchNext(1)
        assertFalse(case.row(1).offersFinish)
        case.model.punchNext(1)
        assertTrue(case.row(1).offersFinish)
        assertEquals(true, case.state.card?.offersFinish)
        assertEquals(emptyList(), case.room.saved().reads)
        assertEquals(StatusRef.BuiltIn(BuiltInStatus.NOT_STARTED), case.room.saved().status)
        assertEquals(SeasonState.IN_PROGRESS, case.row(1).state)

        case.model.finishToday("2026")
        assertEquals(listOf<Int?>(1), case.room.saved().reads.map { it.season })
        assertEquals(SeasonState.FINISHED, case.row(1).state)
        assertFalse(case.row(1).offersFinish)
        assertTrue(case.row(1).offersWatchAgain)
        // All seasons are seen, and the series still waits for the user.
        case.model.setEpisodes(2, 2)
        case.model.openSeason(2)
        case.model.finishToday("2026")
        assertEquals(StatusRef.BuiltIn(BuiltInStatus.NOT_STARTED), case.room.saved().status)
        assertNull(case.state.item?.rating)
    }

    @Test
    fun watchAgainStartsTheRingsAndKeepsTheLine() = runTest {
        val case = case(1 to 2)
        case.model.setEpisodes(1, 2)
        assertFalse(case.row(1).offersWatchAgain)
        case.model.openSeason(1)
        case.model.finishToday("2020")
        case.model.watchAgain(1)
        assertEquals(0 to 1, case.seen(1) to case.room.saved().reads.size)
        assertEquals(SeasonState.FINISHED, case.row(1).state)
        case.model.punchNext(1)
        assertEquals(SeasonState.IN_PROGRESS, case.row(1).state)
        case.model.punchNext(1)
        assertTrue(case.row(1).offersFinish)
        case.model.unpunchLast(1)
        assertFalse(case.row(1).offersFinish)
        case.model.punchNext(1)
        case.model.finishToday("2024")
        assertEquals(listOf<String?>("2024", "2020"), case.room.saved().reads.map { it.date })
        assertFalse(case.row(1).offersFinish)
    }

    @Test
    fun aSeasonOfUnknownLengthTakesEachPunch() = runTest {
        val case = case(1 to null)
        repeat(3) { case.model.punchNext(1) }
        assertEquals("client.series.seen", case.row(1).counter?.id)
        assertFalse(case.row(1).offersFinish)
        case.model.setEpisodes(1, 300)
        assertTrue(case.row(1).rings.hasDial)
        case.model.setEpisodes(1, RecordLimits.EPISODES.last + 1)
        assertEquals("client.series.no-episode", case.state.problem?.message?.id)
        assertEquals(300, case.seen(1))
    }

    @Test
    fun anOpinionOfASeasonIsOnItsRowAndNotOnTheSeries() = runTest {
        val case = case(1 to 10, 2 to 10)
        case.room.other.setOpinion(case.room.itemId, OpinionRequest(28, "Not finished"), 2)
        case.room.other.addRead(case.room.itemId, ReadRequest("2020", 40, null), 1)
        case.room.store.refresh()
        assertEquals(listOf(40, 28), case.rows.map { it.rating?.quarters })
        assertEquals(listOf(false, true), case.rows.map { it.hasReview })
        assertEquals(SeasonState.IN_PROGRESS, case.row(2).state)
        assertTrue(case.row(2).offersFinish)
        // The card of the series is empty: it has its own lines.
        assertEquals(emptyList(), case.state.card?.lines)
        assertNull(case.state.card?.opinion)
        assertNull(case.state.item?.rating)
        case.model.openSeason(2)
        assertEquals(listOf(2), case.rows.filter { it.isOpen }.map { it.number })
        assertEquals(28, case.state.card?.opinion?.ratingQuarters)
        case.model.openSeries()
        assertNull(case.state.card?.season)
    }

    @Test
    fun aSeasonThatTheRecordLostStaysInReach() = runTest {
        val case = case(1 to 10, 2 to 10)
        case.room.other.addRead(case.room.itemId, ReadRequest("2020"), 2)
        case.room.other.setEpisodesSeen(case.room.itemId, 1, SetEpisodesRequest(9, 0))
        case.room.server.records.updateManual(case.room.saved().recordId, ManualRecordRequest("Moth Lantern", details = seriesOf(1 to 6)))
        case.room.store.refresh()
        assertEquals(listOf(1, 2), case.rows.map { it.number })
        // The season has fewer episodes now than the user saw.
        case.model.punchNext(1)
        assertEquals("client.series.no-episode", case.state.problem?.message?.id)
        case.model.unpunchLast(1)
        assertEquals(8, case.seen(1))
    }

    @Test
    fun aSeriesOnTheCartHasNoRingsToPress() = runTest {
        val case = case(1 to 10, onCart = true)
        case.model.punchNext(1)
        assertEquals("client.series.shelf-first", case.state.problem?.message?.id)
        assertEquals(0, case.seen(1))
        assertFalse(case.row(1).offersFinish)
    }
}
