package io.github.mr3zee.artlibrary.client.items

import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.client.library.BookcaseShape
import io.github.mr3zee.artlibrary.client.library.bookFace
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.GameStore
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.PlatformGroup
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest

@OptIn(ExperimentalCoroutinesApi::class)
class ItemFacesTest {
    private fun TestScope.faces(room: ItemRoom) = ItemFacesViewModel(room.store, UnconfinedTestDispatcher(testScheduler)).apply { subscribe {} }

    @Test
    fun aFilmShowsItsBand() = runTest {
        val room = ItemRoom(this, ItemKind.FILM)
        room.add(RecordDetails.Film(runtimeMinutes = 100))
        val model = faces(room)
        fun face() = model.state.value.faces.getValue(room.itemId) as FilmFace
        assertEquals(listOf<Any?>("Moth Lantern", 1998, null, 100), face().run { listOf(facts.title, facts.year, facts.rating, runtimeMinutes) })
        assertEquals("client.film.status.not-started", face().facts.status?.name?.id)
        val others = model.state.value.faces - room.itemId
        room.other.addRead(room.itemId, ReadRequest("2020", 33))
        val own = room.other.createCustomStatus(CustomStatusRequest("Borrowed", "#112233")).statusId
        room.other.setStatus(room.itemId, StatusRef.Custom(own))
        room.store.refresh()
        assertEquals(33, face().facts.rating?.quarters)
        assertEquals(listOf<Any?>(null, null, "Borrowed", "#112233"), face().facts.status?.run { listOf(builtIn, name, ownName, color.toString()) })
        assertEquals(others.keys, model.state.value.faces.keys - room.itemId)
        val before = face()
        hide(room)
        assertEquals(before.copy(facts = before.facts.copy(isHidden = true)), face())
        // The other faces are the same objects, so the room draws only one can again.
        val unchanged = model.state.value.faces - room.itemId
        room.other.setStatus(room.itemId, StatusRef.BuiltIn(BuiltInStatus.DROPPED))
        room.store.refresh()
        for ((id, face) in unchanged) assertSame(face, model.state.value.faces[id])
    }

    private suspend fun hide(room: ItemRoom) {
        room.server.sharing.setHidden(room.itemId, true)
        room.store.refresh()
    }

    @Test
    fun aSeriesCountsItsSeasonsAndNeverTheirRatings() = runTest {
        val room = ItemRoom(this, ItemKind.SERIES)
        room.add(seriesOf(0 to 3, 1 to 10, 2 to 10))
        room.other.addRead(room.itemId, ReadRequest("2020", 40), season = 1)
        room.other.addRead(room.itemId, ReadRequest("2021", 36), season = 0)
        room.other.setOpinion(room.itemId, OpinionRequest(8), season = 2)
        room.store.refresh()
        val library = checkNotNull(room.store.state.value.library)
        val face = library.itemFace(room.saved(), library.records.single { it.id == room.saved().recordId }) as SeriesFace
        assertEquals(listOf<Any?>(2, 1, null), listOf(face.seasonCount, face.seenCount, face.facts.rating))
        val case = face.cases.single()
        assertEquals(listOf<Int?>(1, 2, 0), case.cans.map { it.number })
        assertEquals(1 to 2, case.firstSeason to case.lastSeason)
        assertEquals(70.2, case.widthMm, 1e-9)
        // The face that the room has today doesn't take a season for the series either.
        val today = checkNotNull(library.bookFace(room.itemId, BookcaseShape()))
        assertEquals(emptyList(), today.reads)
        assertNull(today.shelfRating)
        assertNull(today.latestRead)

        room.other.setOpinion(room.itemId, OpinionRequest(30))
        room.store.refresh()
        assertEquals(30, checkNotNull(room.store.state.value.library).bookFace(room.itemId, BookcaseShape())?.shelfRating?.quarters)
    }

    @Test
    fun aLongSeriesHasSeveralCases() = runTest {
        for ((details, expected) in listOf(
            seriesOf(*(1..20).map { it to 10 }.toTypedArray()) to listOf(1 to 20),
            seriesOf(*(0..40).map { it to 10 }.toTypedArray()) to listOf(1 to 20, 21 to 40, null to null),
            seriesOf() to listOf(null to null),
        )) {
            val room = ItemRoom(this, ItemKind.SERIES)
            room.add(details)
            val face = faces(room).state.value.faces.getValue(room.itemId) as SeriesFace
            assertEquals(expected, face.cases.map { it.firstSeason to it.lastSeason })
        }
    }

    @Test
    fun aGameHasTheMarkOfItsMainCopy() = runTest {
        val room = ItemRoom(this, ItemKind.GAME)
        room.add(RecordDetails.Game())
        val model = faces(room)
        val game = room.game().apply { pullOut(room.itemId) }
        fun face() = model.state.value.faces.getValue(room.itemId) as GameFace
        fun look() = face().run { listOf(code, platform, case, copyCount) }
        assertEquals(listOf<Any?>(null, null, null, 0), look())
        game.addCopy(GameCopy(GameEdition(GamePlatform.PC, GameCase.BIG_BOX), GameStore.GOG))
        assertEquals(listOf<Any?>("GOG", PlatformGroup.PC, GameCase.BIG_BOX, 1), look())
        game.chooseMainCopy(GameCopy(GameEdition(GamePlatform.SUPER_NES, GameCase.CARTRIDGE_BOX)))
        assertEquals(listOf<Any?>("SNES", PlatformGroup.NINTENDO_TELEVISION, GameCase.CARTRIDGE_BOX, 1), look())
    }
}
