package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.api.records.Season
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runCurrent

private val ALL = setOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES)

internal fun SharingViewModel.hiddenIds(wing: Wing): List<String>? = state.value.hidden.single { it.wing == wing }.items?.map { it.itemId }

/** The lists of the hidden items in the address book (P-189). */
@OptIn(ExperimentalCoroutinesApi::class)
class HiddenItemsTest {
    private suspend fun FriendsRoom.itemOf(kind: ItemKind, wing: Wing): LibraryItem =
        server.library(wing).getLibrary().items.first { it.kind == kind }

    /** Two books, a film, and a series. The room of the books is there already, and it learns it. */
    private suspend fun FriendsRoom.hideSomeItems() {
        server.hideSomeItems()
        session.catchUp()
    }

    private suspend fun FriendsRoom.isHidden(wing: Wing, itemId: String) = server.library(wing).getLibrary().items.single { it.id == itemId }.hidden

    /** One list for each room, in the order of the rooms, and each kind can be shown again. */
    @Test
    fun listsEachKindAndShowsItAgain() = roomTest(openWings = ALL) { room ->
        room.server.wings.reorderWings(listOf(Wing.VIDEO, Wing.BOOKS, Wing.GAMES))
        room.session.wings.refresh()
        val model = room.sharing()
        model.refresh()
        assertEquals(listOf(Wing.VIDEO, Wing.BOOKS, Wing.GAMES), model.state.value.hidden.map { it.wing })
        assertTrue(model.state.value.hidden.all { it.items == emptyList<HiddenItem>() })
        val kinds = listOf(ItemKind.BOOK to Wing.BOOKS, ItemKind.FILM to Wing.VIDEO, ItemKind.SERIES to Wing.VIDEO, ItemKind.GAME to Wing.GAMES)
        for ((kind, wing) in kinds) {
            val item = room.itemOf(kind, wing)
            model.setHidden(item.id, true)
            assertEquals(listOf(item.id), model.hiddenIds(wing), "$kind")
            assertEquals(kind, model.state.value.hidden.single { it.wing == wing }.items?.single()?.kind)
            assertTrue(room.isHidden(wing, item.id))
            model.setHidden(item.id, false)
            assertEquals(emptyList(), model.hiddenIds(wing), "$kind")
            assertFalse(room.isHidden(wing, item.id))
        }
        assertEquals(8, room.api.count("setHidden"))
    }

    @Test
    fun namesEachKindWithItsOwnFacts() = roomTest(openWings = ALL) { room ->
        val model = room.sharing()
        val books = room.server.library(Wing.BOOKS).getLibrary()
        val book = books.items.first()
        val edition = books.editions.single { it.id == book.recordId }
        model.refresh()
        model.setHidden(book.id, true)
        assertEquals(HiddenItem(book.id, ItemKind.BOOK, edition.title, edition.authors, null, null), model.state.value.hidden.first().items?.single())

        fun factsOf(details: RecordDetails, year: Int?, kind: ItemKind): HiddenItem {
            val record = MediaRecord("record", "Title", year = year, details = details)
            return books.copy(items = listOf(book.copy(kind = kind, recordId = "record", hidden = true)), records = listOf(record)).hiddenItems().single()
        }

        fun series(year: Int?, vararg years: Int?) =
            factsOf(RecordDetails.Series(listOf("Creator"), years.mapIndexed { index, each -> Season(index, year = each) }), year, ItemKind.SERIES)
        assertEquals(HiddenItem(book.id, ItemKind.FILM, "Title", listOf("Director"), 1999, null), factsOf(RecordDetails.Film(listOf("Director")), 1999, ItemKind.FILM))
        assertEquals(HiddenItem(book.id, ItemKind.GAME, "Title", listOf("Studio"), 2004, null), factsOf(RecordDetails.Game(listOf("Studio")), 2004, ItemKind.GAME))
        // The first season of the list is the specials, and their year doesn't count.
        assertEquals(HiddenItem(book.id, ItemKind.SERIES, "Title", emptyList(), 2008, 2013), series(2008, 2020, 2008, null, 2013))
        assertEquals(2008 to null, series(2008, null, 2008).run { firstYear to lastYear })
        assertEquals(2009 to 2010, series(null, null, 2009, 2010).run { firstYear to lastYear })
        assertEquals(null to null, series(null).run { firstYear to lastYear })
    }

    @Test
    fun anItemWithoutARecordHasOnlyItsKind() = roomTest { room ->
        val library = room.server.library(Wing.BOOKS).getLibrary()
        val item = library.items.first().copy(kind = ItemKind.FILM, hidden = true)
        assertEquals(HiddenItem(item.id, ItemKind.FILM, null, emptyList(), null, null), library.copy(items = listOf(item), editions = emptyList()).hiddenItems().single())
    }

    /** Friends never see the crate, so a hidden book in it has no line. */
    @Test
    fun anItemInTheCrateHasNoLine() = roomTest { room ->
        room.hideSomeItems()
        val model = room.sharing()
        model.refresh()
        val (first, second) = assertNotNull(model.hiddenIds(Wing.BOOKS))
        room.server.library(Wing.BOOKS).putInCrate(first, emptyList())
        room.session.catchUp()
        assertEquals(listOf(second), model.hiddenIds(Wing.BOOKS))
    }

    @Test
    fun aReaderWithOneRoomHasOneList() = roomTest(openWings = setOf(Wing.VIDEO)) { room ->
        val model = room.sharing()
        model.refresh()
        val film = room.itemOf(ItemKind.FILM, Wing.VIDEO)
        model.setHidden(film.id, true)
        assertEquals(listOf(Wing.VIDEO), model.state.value.hidden.map { it.wing })
        assertEquals(listOf(film.id), model.hiddenIds(Wing.VIDEO))
    }

    /** The address book opens before a room was there: its list is still coming, and the others don't wait for it. */
    @Test
    fun loadsEachRoomWhenTheBookOpens() = roomTest(openWings = setOf(Wing.BOOKS, Wing.VIDEO)) { room ->
        room.hideSomeItems()
        val model = room.sharing()
        val loads = room.api.count("getLibrary")
        assertEquals(HiddenRoom(Wing.VIDEO, items = null), model.state.value.hidden.last())
        val gate = room.api.stop("getLibrary")
        model.refresh()
        assertEquals(2, model.hiddenIds(Wing.BOOKS)?.size)
        assertEquals(HiddenRoom(Wing.VIDEO, items = null), model.state.value.hidden.last())
        gate.complete(Unit)
        runCurrent()
        assertEquals(setOf(ItemKind.FILM, ItemKind.SERIES), model.state.value.hidden.last().items?.map { it.kind }?.toSet())
        // Each room loads one time.
        model.refresh()
        assertEquals(loads + 1, room.api.count("getLibrary"))
    }

    @Test
    fun aRoomThatDoesNotLoadSaysWhyAndLoadsLater() = roomTest(openWings = setOf(Wing.BOOKS, Wing.VIDEO)) { room ->
        room.hideSomeItems()
        room.server.failingRooms += Wing.VIDEO
        val model = room.sharing()
        model.refresh()
        assertEquals(2, model.hiddenIds(Wing.BOOKS)?.size)
        assertEquals(HiddenRoom(Wing.VIDEO, items = null, ClientMessages.problemNoAnswer()), model.state.value.hidden.last())
        // The slip is for a refused change.
        assertNull(model.state.value.problem)
        room.server.failingRooms.clear()
        model.refresh()
        assertNotNull(model.state.value.hidden.last().items)
        assertNull(model.state.value.hidden.last().failure)
    }

    /** An item that looks shown while the server still hides it is wrong, and so is the other way. */
    @Test
    fun aRefusedChangeGoesBackForEachKind() = roomTest(openWings = ALL) { room ->
        room.hideSomeItems()
        val model = room.sharing()
        model.refresh()
        for (wing in ALL) {
            val before = model.hiddenIds(wing)
            val id = assertNotNull(before).last()
            room.api.reject("setHidden", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
            model.setHidden(id, false)
            assertEquals(before, model.hiddenIds(wing))
            assertTrue(room.isHidden(wing, id))
            assertEquals(ProblemKind.UNCONFIRMED to true, model.state.value.run { problem?.kind to canTryAgain })
            model.tryAgain()
            assertEquals(before - id, model.hiddenIds(wing))
            assertNull(model.state.value.problem)
        }
    }

    /** Another device hides an item and shows another one. The open page learns it with the next look at the server. */
    @Test
    fun followsAnotherDevice() = roomTest(openWings = setOf(Wing.BOOKS, Wing.VIDEO)) { room ->
        val model = room.sharing()
        model.refresh()
        val film = room.itemOf(ItemKind.FILM, Wing.VIDEO).id
        val series = room.itemOf(ItemKind.SERIES, Wing.VIDEO).id
        model.setHidden(film, true)
        room.server.sharing.setHidden(film, false)
        room.server.sharing.setHidden(series, true)
        assertEquals(listOf(film), model.hiddenIds(Wing.VIDEO))
        room.session.catchUp()
        assertEquals(listOf(series), model.hiddenIds(Wing.VIDEO))
        // The page still has the line of the film. The film is visible already, so the press for it hides it.
        model.setHidden(film, false)
        assertEquals(1, room.api.count("setHidden"))
    }

    @Test
    fun aRoomThatIsClosedForFriendsKeepsItsList() = roomTest(openWings = setOf(Wing.BOOKS, Wing.VIDEO)) { room ->
        room.hideSomeItems()
        val model = room.sharing()
        model.refresh()
        val before = model.state.value.hidden
        for (wing in listOf(Wing.BOOKS, Wing.VIDEO)) model.shareWing(wing, false)
        assertTrue(model.state.value.wings.none { it.isShared })
        assertEquals(before, model.state.value.hidden)
    }

    /** Nothing of a reader stays for the next one, also when the next one has other rooms. */
    @Test
    fun showsNothingOfAnotherReader() = roomTest(openWings = setOf(Wing.BOOKS, Wing.VIDEO)) { room ->
        room.hideSomeItems()
        val model = room.sharing()
        model.refresh()
        val hidden = model.state.value.hidden.flatMap { it.items.orEmpty() }.map { it.itemId }
        assertEquals(4, hidden.size)
        room.expire()
        assertEquals(emptyList(), model.state.value.hidden)
        // The new reader hasn't chosen a room yet.
        room.registerOther()
        model.refresh()
        assertEquals(emptyList(), model.state.value.hidden)
        // The room of the new reader is there before its library.
        val gate = room.api.stop("getLibrary")
        val arrival = launch { room.session.wings.open(Wing.BOOKS) }
        runCurrent()
        model.refresh()
        assertEquals(listOf(HiddenRoom(Wing.BOOKS, items = null)), model.state.value.hidden)
        gate.complete(Unit)
        arrival.join()
        runCurrent()
        assertEquals(listOf(HiddenRoom(Wing.BOOKS, emptyList())), model.state.value.hidden)
        // An ID of the other reader finds nothing.
        model.setHidden(hidden.first(), false)
        assertEquals(0, room.api.count("setHidden"))
    }

    /** A change in one room reads only the library of this room again. */
    @Test
    fun aChangeInOneRoomKeepsTheOtherLists() = roomTest(openWings = setOf(Wing.BOOKS, Wing.VIDEO)) { room ->
        room.hideSomeItems()
        val model = room.sharing()
        model.refresh()
        val films = model.state.value.hidden.last().items
        model.setHidden(room.itemOf(ItemKind.BOOK, Wing.BOOKS).id, true)
        assertSame(films, model.state.value.hidden.last().items)
    }
}
