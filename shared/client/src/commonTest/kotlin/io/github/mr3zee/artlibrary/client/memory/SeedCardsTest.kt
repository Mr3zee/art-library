package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.client.items.SeasonState
import io.github.mr3zee.artlibrary.client.items.recordOf
import io.github.mr3zee.artlibrary.client.items.row
import io.github.mr3zee.artlibrary.client.items.seasonsWith
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.PlatformGroup
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.test.runTest

/** The demo has each state that the rooms and the cards must show. */
class SeedCardsTest {
    private val gateway = InMemoryGateway(openWings = Wing.entries.toSet())

    @Test
    fun theFilmsHaveEachPlaceAndEachPartOfTheCard() = runTest {
        val films = gateway.library(Wing.VIDEO).getLibrary().items.filter { it.kind == ItemKind.FILM }
        assertEquals(Venue.entries.toSet() + null, films.flatMap { it.reads }.map { it.venue }.toSet())
        assertTrue(films.any { it.opinion != null } && films.any { it.privateNotes != null } && films.any { it.crossedOut.isNotEmpty() })
        assertTrue(films.any { it.holdings.size > 2 })
    }

    @Test
    fun theSeriesHaveSeasonsInEachState() = runTest {
        val library = gateway.library(Wing.VIDEO).getLibrary()
        val series = library.items.filter { it.kind == ItemKind.SERIES }
        val counts = series.mapNotNull { item -> library.records.find { it.id == item.recordId }?.details as? RecordDetails.Series }
            .map { details -> details.seasons.count { it.number > 0 } }
        assertTrue(counts.containsAll(listOf(1, 5, 20, 40)), "$counts")
        val rows = series.flatMap { item -> item.seasonsWith(library.recordOf(item)).map { item.row(it, isOpen = false, isJustSeen = false) } }
        assertEquals(SeasonState.entries.toSet(), rows.map { it.state }.toSet())
        assertTrue(rows.any { it.offersFinish } && rows.any { it.offersWatchAgain } && rows.any { it.number == 0 } && rows.any { it.hasReview })
        assertTrue(rows.any { it.rings.hasDial })
    }

    @Test
    fun theGamesAreOnEachGroupOfPlatforms() = runTest {
        val library = gateway.library(Wing.GAMES).getLibrary()
        val onShelves = library.items.filter { it.id !in library.cart }
        assertEquals(PlatformGroup.entries.toSet(), onShelves.mapNotNull { it.edition?.edition?.platform?.group }.toSet())
        assertTrue(onShelves.any { it.edition == null } && onShelves.any { it.holdings.size > 1 } && onShelves.any { it.ownTotalMinutes != null })
        assertEquals(PlayExtent.entries.toSet(), onShelves.flatMap { it.reads }.mapNotNull { it.extent }.toSet())
        val records = library.records.map { it.details as RecordDetails.Game }
        assertTrue(records.any { it.parts.isNotEmpty() })
    }

    @Test
    fun theDemoKeepsTheRulesOfTheServer() = runTest {
        for (wing in listOf(Wing.VIDEO, Wing.GAMES)) {
            val api = gateway.library(wing)
            val library = api.getLibrary()
            assertTrue(library.records.any { it.manual })
            // Each crossed-out line comes back, also a line of a season.
            for (line in library.items.flatMap { it.crossedOut }) api.restoreLine(line.id)
            assertEquals(0, api.getLibrary().items.sumOf { it.crossedOut.size })
        }
    }
}
