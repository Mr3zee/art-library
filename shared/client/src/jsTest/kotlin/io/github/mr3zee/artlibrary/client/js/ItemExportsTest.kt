package io.github.mr3zee.artlibrary.client.js

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.FaultyGateway
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.deleteItem
import io.github.mr3zee.artlibrary.client.items.OpenFilmViewModel
import io.github.mr3zee.artlibrary.client.js.items.JsOpenFilmViewModel
import io.github.mr3zee.artlibrary.client.js.items.createJsItemFacesViewModel
import io.github.mr3zee.artlibrary.client.js.items.createJsOpenFilmViewModel
import io.github.mr3zee.artlibrary.client.js.items.createJsOpenGameViewModel
import io.github.mr3zee.artlibrary.client.js.items.createJsOpenSeriesViewModel
import io.github.mr3zee.artlibrary.client.js.items.gameCopy
import io.github.mr3zee.artlibrary.client.js.items.getGamePlatforms
import io.github.mr3zee.artlibrary.client.js.records.createJsRecordCatalogViewModel
import io.github.mr3zee.artlibrary.client.library.LibraryStore
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.test.runTest

/** The objects that the web app gets, from the functions that it calls. */
class ItemExportsTest {
    private val gateway = createInMemoryGateway(openWings = Wing.entries.map { it.name }.toTypedArray())
    private val films = getRoomGateway(gateway, "VIDEO")
    private val games = getRoomGateway(gateway, "GAMES")

    private suspend fun <View> JsViewModel<View>.waitFor(condition: (View) -> Boolean): View {
        val found = CompletableDeferred<Unit>()
        val stop = subscribe { if (condition(getSnapshot())) found.complete(Unit) }
        if (!condition(getSnapshot())) found.await()
        stop()
        return getSnapshot()
    }

    private suspend fun JsGateway.itemOf(recordId: String): String {
        library.load()
        return library.state.value.library!!.items.single { it.recordId == recordId }.id
    }

    @Test
    fun aFilmOpensAndGetsALine() = runTest {
        val model = createJsOpenFilmViewModel(films, "DAY_FIRST") { "<$it>" }
        model.pullOut(films.itemOf("film-by-hand"))
        val open = model.waitFor { it.item != null }
        assertSame(open, model.getSnapshot())
        assertTrue(open.item!!.record!!.isManual)
        assertEquals(listOf("CINEMA", "HOME", "ELSEWHERE"), open.venues.map { it.value })
        assertEquals("client.film.status.not-started", open.statuses.first().name?.id)
        model.writeEntry("3/4/2015")
        model.chooseVenue("CINEMA")
        model.stampRating(35)
        val entry = model.waitFor { it.card?.entry?.rating != null }.card!!.entry!!
        assertEquals("<2015-04-03>" to "CINEMA", entry.understoodDate to entry.venue)
        model.saveEntry()
        val line = model.waitFor { view -> view.card!!.lines.any { it.date == "2015-04-03" && !it.isSaving } }.card!!.lines.single { it.date == "2015-04-03" }
        assertEquals(listOf<Any?>("2015-04-03", 35, "client.item.venue.cinema"), listOf(line.date, line.rating?.quarters, line.venue?.id))
        model.close()
    }

    @Test
    fun aFailedSaveOfAFilmHasASecondTry() = runTest {
        val itemId = films.itemOf("film-by-hand")
        val store = LibraryStore(FaultyGateway(films.api).apply { reject("setCopies", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE)) }.library(Wing.VIDEO))
        store.load()
        val model = JsOpenFilmViewModel(OpenFilmViewModel(store, Drafts(), DateOrder.DAY_FIRST, films.api.sharing))
        model.pullOut(itemId)
        model.waitFor { it.item != null }
        assertEquals(false, model.getSnapshot().canTryAgain)
        model.setMedium("VHS", true)
        val failed = model.waitFor { it.problem != null }
        assertEquals(true to "client.item.unconfirmed", failed.canTryAgain to failed.problem!!.message.id)
        model.tryAgain()
        val saved = model.waitFor { "VHS" in it.media && it.problem == null }
        assertEquals(false, saved.canTryAgain)
        films.api.library(Wing.VIDEO).deleteItem(itemId)
        store.refresh()
        assertEquals("client.film.given-away-elsewhere", model.waitFor { it.item == null }.whyClosed?.id)
        model.close()
    }

    @Test
    fun theRingsOfASeriesArePunched() = runTest {
        val model = createJsOpenSeriesViewModel(films, "DAY_FIRST")
        model.pullOut(films.itemOf("series-3"))
        val rows = model.waitFor { it.seasons.isNotEmpty() }.seasons
        assertEquals(listOf(1, 2, 3, 0), rows.map { it.number })
        assertEquals(listOf("FINISHED", "IN_PROGRESS", "NOT_STARTED", "IN_PROGRESS"), rows.map { it.state })
        model.openSeason(3)
        model.pressEpisode(3, 2)
        val row = model.waitFor { it.seasons[2].rings.seen == 2 }.seasons[2]
        assertEquals(true to "client.series.seen-of", row.isOpen to row.counter?.id)
        assertEquals(2, row.counter!!.args.asDynamic().seen as Int)
        model.close()
    }

    @Test
    fun aGameHasItsCopies() = runTest {
        val model = createJsOpenGameViewModel(games, "DAY_FIRST")
        model.pullOut(games.itemOf("game-by-hand"))
        val open = model.waitFor { it.mainCopy != null }
        assertEquals(listOf<Any?>("DZB", "Dozen Box", "CARTRIDGE_BOX"), open.mainCopy!!.run { listOf(code, platformTitle, caseFamily) })
        assertEquals("EXPANSION", open.additions.single().kind)
        model.addCopy(gameCopy("PC", "DIGITAL", "STEAM"))
        assertEquals("STM", model.waitFor { view -> view.copies.any { it.store == "STEAM" } }.copies.last().code)
        model.close()
    }

    @Test
    fun theFacesKeepTheirObjects() = runTest {
        val itemId = films.itemOf("series-12")
        val model = createJsItemFacesViewModel(films)
        val stop = model.subscribe {}
        val before = model.waitFor { it.faces.isNotEmpty() }
        val series = before.faceOf(itemId)!!.series!!
        assertEquals(40 to 12, series.seasonCount to series.seenCount)
        assertEquals(listOf<Int?>(1, 21, null), series.cases.map { it.firstSeason })
        assertNull(before.faceOf("nothing"))
        films.api.sharing.setHidden(itemId, true)
        films.library.refresh()
        val after = model.getSnapshot()
        assertEquals(before.faces.size, before.faces.count { face -> face.itemId == itemId || after.faceOf(face.itemId) === face })
        stop()
        model.close()
    }

    @Test
    fun theCatalogWritesACard() = runTest {
        games.library.load()
        val model = createJsRecordCatalogViewModel(games, "GAMES")
        val stop = model.subscribe {}
        assertEquals(listOf("GAME"), model.getSnapshot().kinds.toList())
        model.writeByHand()
        model.typeField("TITLE", "Tin Garden")
        model.addEdition("OTHER")
        val id = model.getSnapshot().manual!!.editions.single().id
        model.typePlatformName(id, "Amiga")
        assertEquals(listOf("Amiga", "AMI"), model.getSnapshot().manual!!.editions.single().fields.map { it.text })
        assertEquals(listOf("TITLE", "ORIGINAL_TITLE", "LANGUAGE", "YEAR", "PEOPLE", "PUBLISHERS"), model.getSnapshot().manual!!.fields.map { it.field })
        model.saveManual()
        val hand = model.waitFor { it.inHand != null }.inHand!!
        assertEquals("AMI" to "Tin Garden", hand.face.game?.code to hand.face.title)
        assertNotNull(getGamePlatforms().single { it.code == "PS2" })
        stop()
        model.close()
    }

    @Test
    fun theCatalogOfTheFilmsHasDrawersAndCansInTheHand() = runTest {
        films.library.load()
        val model = createJsRecordCatalogViewModel(films, "VIDEO")
        val stop = model.subscribe {}
        model.chooseLetters("A", "Z")
        assertEquals(films.library.state.value.library!!.records.count { it.id.startsWith("film") }, model.getSnapshot().cards.size)
        model.forgetLetters()
        assertEquals(0, model.getSnapshot().cards.size)
        model.writeByHand()
        model.chooseCardKind("SERIES")
        model.typeField("TITLE", "Tin Garden")
        model.saveManual()
        val hand = model.waitFor { it.inHand != null }
        assertEquals(listOf<Any?>("Tin Garden", "SERIES", hand.inHand!!.record.id, false), hand.inHand.run { listOf(book?.title, book?.kind, book?.itemId, hand.canTryAgain) })
        stop()
        model.close()
    }
}
