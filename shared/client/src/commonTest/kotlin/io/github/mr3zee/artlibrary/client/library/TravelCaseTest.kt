package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.api.records.Season
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest

/** The travel case of a series on a shelf, on the cart, and in the crate (P-155, MF22). */
@OptIn(ExperimentalCoroutinesApi::class)
class TravelCaseTest {
    private val gateway = InMemoryGateway(openWings = setOf(Wing.BOOKS, Wing.VIDEO))
    private val shape = BookcaseShape()

    private fun TestScope.model(shape: BookcaseShape = this@TravelCaseTest.shape) =
        BookcaseViewModel(LibraryStore(gateway.library(Wing.VIDEO)), UnconfinedTestDispatcher(testScheduler), shape).apply { subscribe {} }

    private suspend fun library() = gateway.library(Wing.VIDEO).getLibrary()
    private fun Library.series(id: String) = (items + crate.map { it.item }).first { it.recordId == id }
    private fun BookcaseViewModel.cases(itemId: String) = (state.value.shelves + state.value.cart).flatMap { it.books }.filter { it.face.itemId == itemId }

    private fun Library.withSeasons(id: String, count: Int): Library = copy(records = records.map { record ->
        val details = record.details
        if (record.id == id && details is RecordDetails.Series) record.copy(details = details.copy(seasons = List(count) { Season(it + 1) })) else record
    })

    @Test
    fun theSeasonsGiveTheWidthOfTheCase() = runTest {
        val library = library()
        fun sizes(count: Int) = library.withSeasons("series-4", count).let { it.bookFace(it.series("series-4"), shape) }.let { face -> (listOf(face) + face.furtherCases).map { it.look.thicknessMm } }
        assertEquals(listOf(listOf(31), listOf(31), listOf(109), listOf(400), listOf(400, 31), listOf(400, 400), listOf(400, 400, 31)), listOf(0, 1, 5, 20, 21, 40, 41).map(::sizes))
        val face = library.bookFace(library.series("series-5"), shape)
        assertEquals(200 to 186, face.look.heightMm to face.look.widthMm)
        assertTrue(face.look.heightMm <= shape.canSpaceMm - 5)
    }

    @Test
    fun theCasesOfALongSeriesStandBesideEachOther() = runTest {
        val id = library().series("series-12").id
        model(shape.copy(boardMm = 4_000.0)).use { model ->
            val (first, second) = model.cases(id)
            assertEquals(first.slot.index, second.slot.index)
            assertEquals(first.slot.board, second.slot.board)
            assertEquals(listOf(0, 1), listOf(first, second).map { it.slot.caseNumber })
            assertTrue(second.slot.offsetMm - first.slot.offsetMm - 400 in 0.0..2.0)
            // The item after them has the next number.
            val books = model.state.value.shelves.last().books
            assertEquals(first.slot.index + 1, books[books.indexOf(second) + 1].slot.index)
        }
        // Each one fills a board of the real bookcase.
        model().use { model -> assertEquals(1, model.cases(id).let { (first, second) -> second.slot.board - first.slot.board }) }
    }

    @Test
    fun nothingLandsBetweenTheCasesOfASeries() = runTest {
        val library = library()
        val id = library.series("series-12").id
        val rows = BookcaseRows(shape).apply { updateFaces(library) }
        val shelf = library.shelves.last()
        val place = ItemPlace.OnShelf(shelf.id)
        val film = library.bookFace(library.items.first { it.kind == ItemKind.FILM }, shape)
        for (boardMm in listOf(440.0, 4_000.0)) {
            val wide = BookcaseRows(shape.copy(boardMm = boardMm)).apply { updateFaces(library) }
            val slots = wide.arrange(place, shelf.itemIds)
            val index = shelf.itemIds.indexOf(id)
            for (slot in slots) for (offset in listOf(slot.offsetMm, slot.offsetMm + slot.widthMm)) {
                val landing = wide.landingAt(slots, slot.board, offset, film)
                assertTrue(landing.index in 0..shelf.itemIds.size)
                if (slot.itemId == id) assertEquals(index + if (slot.caseNumber > 0 || offset > slot.offsetMm) 1 else 0, landing.index)
            }
            assertEquals(shelf.itemIds.size, wide.landingAt(slots, slots.last().board + 1, 0.0, film).index)
        }
        assertEquals(shelf.itemIds.indices.toList() + shelf.itemIds.size, rows.landings(rows.arrange(place, shelf.itemIds), film).filter { it.onItemId == null }.map { it.index })
    }

    @Test
    fun aCaseNeverLies() = runTest {
        val id = library().series("series-5").id
        model(shape.copy(boardMm = 4_000.0)).use { model ->
            fun position() = model.cases(id).single().slot.run { position to widthMm }
            assertEquals(ItemPosition.STANDING to 109, position())
            model.turn(id)
            assertEquals(ItemPosition.FACE_OUT to 186, position())
            model.turn(id)
            assertEquals(ItemPosition.STANDING to 109, position())
            // The same in the hand.
            model.pickUp(id)
            repeat(3) {
                model.turn(id)
                assertNotEquals(ItemPosition.LYING, position().first)
            }
            model.putBack()
        }
    }

    @Test
    fun aLongCaseCanOnlyStand() = runTest {
        val id = library().series("series-8").id
        model(shape.copy(boardMm = 4_000.0)).use { model ->
            model.turn(id)
            assertEquals(ItemPosition.STANDING, model.cases(id).single().slot.position)
            val refused = assertNotNull(model.state.value.refusedTurn)
            assertEquals(Triple(id, ItemPosition.FACE_OUT, null), Triple(refused.itemId, refused.position, refused.missingMm))
            model.turn(id)
            assertEquals(refused.number + 1, model.state.value.refusedTurn?.number)
        }
    }

    @Test
    fun aNewSeasonBringsALongCaseBackToItsEdge() = runTest {
        val library = library()
        val item = library.series("series-5").copy(faceOut = true)
        fun position(count: Int) = library.withSeasons("series-5", count).bookFace(item, shape).position
        assertEquals(listOf(ItemPosition.FACE_OUT, ItemPosition.STANDING), listOf(9, 10).map(::position))
        assertEquals(ItemPosition.STANDING, library.bookFace(item.copy(faceOut = false, stackId = "stack"), shape).position)
    }

    @Test
    fun aLongCaseFoldsOnTheCart() = runTest {
        val library = library()
        model().use { model ->
            val placed = model.cases(library.series("series-9").id).single()
            assertEquals(109 to true, placed.face.look.thicknessMm to placed.face.isFolded)
            assertEquals(13, placed.face.cans.count { it.number != 0 })
            assertTrue(placed.slot.offsetMm + placed.slot.widthMm <= shape.cartBoardMm)
        }
        val short = library.bookFace(library.series("series-5"), shape)
        assertSame(short, short.folded)
        assertTrue(library.bookFace(library.series("series-12"), shape).folded.furtherCases.isEmpty())
    }

    @Test
    fun eachCaseFitsIntoAnEmptyCrate() = runTest {
        val library = library()
        for (item in library.items.filter { it.kind == ItemKind.SERIES }) {
            val layout = CrateShape().arrange(emptyList())
            assertTrue(layout.fits(library.bookFace(item, shape).folded), item.recordId)
        }
        val folded = library.bookFace(library.series("series-12"), shape).folded
        // One can fits beside it, and a second long case doesn't.
        val film = library.bookFace(library.items.first { it.kind == ItemKind.FILM }, shape)
        assertEquals(true to false, CrateShape().arrange(listOf(folded)).let { it.fits(film) to it.fits(folded) })
        assertNull(folded.furtherCases.firstOrNull())
    }
}
