package io.github.mr3zee.artlibrary.client.items

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.library.CoverCrop
import io.github.mr3zee.artlibrary.api.library.CoverCrops
import io.github.mr3zee.artlibrary.api.library.FrontCrop
import io.github.mr3zee.artlibrary.api.library.SetCoverCropsRequest
import io.github.mr3zee.artlibrary.api.records.MediaRecord
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.client.records.toRequest
import io.github.mr3zee.artlibrary.client.unreadable
import io.github.mr3zee.artlibrary.domain.ItemKind
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlin.math.roundToInt
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The front of a case with four cans. */
private const val FRONT = 2.0

@OptIn(ExperimentalCoroutinesApi::class)
class LightTableViewModelTest {
    private val png = picture(0)
    private val otherPng = picture(1)

    private fun picture(last: Byte) = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, last)

    private inner class Table(scope: TestScope, val room: ItemRoom) {
        val model = LightTableViewModel(room.store, room.api.books, room.api.records, room.drafts, UnconfinedTestDispatcher(scope.testScheduler)).apply { subscribe {} }
        val table get() = assertNotNull(model.state.value.table, "The table isn't there.")
        val isThere get() = model.state.value.table != null
        val picture get() = assertNotNull(table.picture, "The glass is empty.")
        val api get() = room.api

        suspend fun record(): MediaRecord = room.other.getLibrary().let { library -> library.records.single { it.id == room.saved().recordId } }

        /** As another device. */
        suspend fun glue(content: ByteArray): RecordCover {
            val cover = room.server.books.uploadCover(content, "image/png")
            room.server.records.updateManual(record().id, record().toRequest().copy(coverKey = cover.key))
            room.store.refresh()
            return cover
        }

        suspend fun storeParts(crops: CoverCrops) {
            room.other.setCoverCrops(room.itemId, SetCoverCropsRequest(crops))
            room.store.refresh()
        }

        fun open() = model.open(room.itemId, if (room.kind == ItemKind.SERIES) FRONT else null)
    }

    private suspend fun TestScope.table(kind: ItemKind = ItemKind.FILM): Table =
        Table(this, ItemRoom(this, kind).apply { add(emptyDetails(kind)) })

    @Test
    fun theWindowStartsAtThePartThatShowsNow() = runTest {
        val table = table()
        val cover = table.glue(png)
        table.open()
        assertEquals(PictureWindow(0.5, 0.5, 1.0), table.picture.window)
        assertFalse(table.picture.isChosen)
        assertEquals(cover.coverUrl, table.picture.url)
        table.model.leave()
        table.storeParts(CoverCrops(cover.key, poster = CoverCrop(1_000, 2_000, 5_000)))
        table.open()
        val part = table.picture.part
        assertEquals(0.1, part.left, 1e-9)
        assertEquals(0.2, part.top, 1e-9)
        assertEquals(0.5, part.height, 1e-9)
        assertTrue(table.picture.isChosen)
    }

    @Test
    fun keepsTheMovedPart() = runTest {
        val table = table()
        val cover = table.glue(png)
        table.open()
        table.model.place(PictureWindow(0.25, 0.25, 0.5))
        assertNull(table.room.saved().coverCrops, "The table changed the room too early.")
        table.model.keep()
        assertFalse(table.isThere)
        assertEquals(CoverCrops(cover.key, poster = CoverCrop(0, 0, 5_000)), table.room.saved().coverCrops)
        assertEquals(0, table.api.count("updateRecord"))
    }

    @Test
    fun aTableWithoutAChangeSendsNothing() = runTest {
        val table = table()
        val cover = table.glue(png)
        table.storeParts(CoverCrops(cover.key, poster = CoverCrop(1_000, 2_000, 5_000)))
        table.open()
        table.model.keep()
        table.open()
        table.model.place(PictureWindow(0.9, 0.9, 0.5))
        table.model.leave()
        assertFalse(table.isThere)
        assertEquals(0, table.api.count("setCoverCrops"))
    }

    @Test
    fun asItWasGivesThePartBackToTheLibrary() = runTest {
        val table = table()
        val cover = table.glue(png)
        val spine = CoverCrop(0, 100, 200)
        table.storeParts(CoverCrops(cover.key, standing = spine, poster = CoverCrop(1_000, 2_000, 5_000)))
        table.open()
        table.model.reset()
        assertEquals(PictureWindow(0.5, 0.5, 1.0), table.picture.window)
        table.model.keep()
        assertEquals(CoverCrops(cover.key, standing = spine), table.room.saved().coverCrops, "The part on the spine has another owner.")
    }

    /** P-260. */
    @Test
    fun theWindowStopsAtAThirdOfThePicture() = runTest {
        val table = table()
        table.glue(png)
        table.open()
        table.model.place(PictureWindow(0.5, 0.5, 0.01))
        assertEquals(table.picture.least, table.picture.window.size, 1e-3)
        table.model.keep()
        assertEquals(3_333, table.room.saved().coverCrops?.poster?.height)
    }

    /** P-259. */
    @Test
    fun theFrontFollowsThePosterUntilTheUserMovesIt() = runTest {
        val table = table(ItemKind.SERIES)
        table.glue(png)
        table.open()
        assertEquals(null to null, table.picture.run { poster to front }, "The room chooses both parts.")
        table.model.turnTo(TableSide.FRONT)
        val before = table.picture.window
        assertTrue(before.y < 0.5, "Without a chosen part, the front shows an upper part (P-252).")
        table.model.turnTo(TableSide.POSTER)
        table.model.place(PictureWindow(0.5, 0.75, 0.5))
        table.model.turnTo(TableSide.FRONT)
        assertEquals(0.75, table.picture.window.y, 1e-3)
        assertFalse(table.picture.isChosen)
        table.model.place(PictureWindow(0.5, 0.4, 0.5))
        table.model.turnTo(TableSide.POSTER)
        table.model.place(PictureWindow(0.5, 0.25, 0.5))
        table.model.turnTo(TableSide.FRONT)
        assertEquals(0.4, table.picture.window.y, 1e-3)
        // The can and the case beside the table each show their own part, whichever side is open.
        assertEquals(listOf(0.25, 0.4), listOfNotNull(table.picture.poster, table.picture.front).map { (it.top + it.height / 2).let { y -> (y * 1_000).roundToInt() / 1_000.0 } })
        table.model.keep()
        assertEquals(FrontCrop(5_000, 4_000, 5_000), table.room.saved().coverCrops?.front)
    }

    @Test
    fun onlyACaseWithAnOwnFrontHasTwoSides() = runTest {
        val table = table()
        table.glue(png)
        table.open()
        assertFalse(table.table.hasSides)
        table.model.turnTo(TableSide.FRONT)
        assertEquals(TableSide.POSTER, table.table.side)
    }

    @Test
    fun anotherPictureLiesOnTheGlassAtOnce() = runTest {
        val table = table()
        val old = table.glue(png)
        table.storeParts(CoverCrops(old.key, poster = CoverCrop(1_000, 2_000, 5_000)))
        table.open()
        val gate = table.api.stop("uploadCover")
        table.model.addPicture(otherPng, "image/png", 400, 600)
        assertTrue(table.table.isUploading)
        assertNull(table.picture.url)
        assertFalse(table.picture.isChosen, "The part of the old picture is wrong for the new one.")
        table.model.place(PictureWindow(0.25, 0.25, 0.5))
        table.model.keep()
        assertTrue(table.table.isSaving)
        assertEquals(old.key, table.record().cover?.key)
        gate.complete(Unit)
        assertFalse(table.isThere)
        val new = assertNotNull(table.record().cover)
        assertNotEquals(old.key, new.key)
        assertEquals(CoverCrops(new.key, poster = CoverCrop(0, 0, 5_000)), table.room.saved().coverCrops)
    }

    @Test
    fun aFilmWithoutAPictureGetsItsFirstOne() = runTest {
        val table = table()
        table.open()
        assertNull(table.table.picture)
        assertTrue(table.table.canReplace)
        // Only the server can read this file.
        table.model.addPicture(png, "image/png")
        assertNotNull(table.picture.url)
        table.model.keep()
        assertNotNull(table.record().cover)
    }

    @Test
    fun leavingForgetsAlsoANewPicture() = runTest {
        val table = table()
        val old = table.glue(png)
        table.open()
        val gate = table.api.stop("uploadCover")
        table.model.addPicture(otherPng, "image/png", 400, 600)
        table.model.leave()
        gate.complete(Unit)
        assertFalse(table.isThere)
        assertEquals(old.key, table.record().cover?.key)
        table.open()
        assertEquals(old.coverUrl, table.picture.url)
    }

    /** P-273. */
    @Test
    fun aRefusedPictureComesOutAgainWithItsReason() = runTest {
        val table = table()
        val old = table.glue(png)
        table.open()
        table.model.place(PictureWindow(0.25, 0.25, 0.5))
        table.model.addPicture(byteArrayOf(1), "text/plain")
        assertEquals(ClientMessages.catalogCoverNotAnImage(), table.table.pictureProblem)
        table.model.addPicture(byteArrayOf(1, 2, 3), "image/png", 400, 600)
        assertEquals(ClientMessages.catalogCoverNotReadable(), table.table.pictureProblem)
        assertFalse(table.table.canSendAgain)
        assertEquals(old.coverUrl, table.picture.url)
        assertEquals(PictureWindow(0.25, 0.25, 0.5), table.picture.window)
        // The user saw the reason, so the old picture with its new part is what they keep.
        table.model.keep()
        assertFalse(table.isThere)
        assertEquals(old.key, table.record().cover?.key)
    }

    @Test
    fun aLostPictureGoesAgainWithItsPart() = runTest {
        val table = table()
        val old = table.glue(png)
        table.open()
        val gate = table.api.stop("uploadCover")
        table.api.reject("uploadCover", noConnection)
        table.model.addPicture(otherPng, "image/png", 400, 600)
        table.model.place(PictureWindow(0.25, 0.25, 0.5))
        table.model.keep()
        gate.complete(Unit)
        assertFalse(table.table.isSaving, "The table must stay, so that the user sees the reason.")
        assertEquals(ClientMessages.catalogCoverFailed(), table.table.pictureProblem)
        assertTrue(table.table.canSendAgain)
        assertEquals(old.coverUrl, table.picture.url)
        table.model.sendAgain()
        assertNotEquals(old.coverUrl, table.picture.url)
        assertEquals(PictureWindow(0.25, 0.25, 0.5), table.picture.window)
    }

    @Test
    fun aFailedSaveLeavesTheTableAndCanGoAgain() = runTest {
        val table = table()
        table.glue(png)
        table.open()
        table.model.addPicture(otherPng, "image/png", 400, 600)
        table.model.place(PictureWindow(0.25, 0.25, 0.5))
        for (name in listOf("updateRecord", "setCoverCrops")) {
            table.api.reject(name, apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
            table.model.keep()
            assertNotNull(table.table.problem, name)
            assertFalse(table.table.isSaving)
        }
        table.model.keep()
        assertFalse(table.isThere)
        assertEquals(2, table.api.count("updateRecord"), "The record had its picture already.")
        assertEquals(CoverCrop(0, 0, 5_000), table.room.saved().coverCrops?.poster)
    }

    @Test
    fun aLostAnswerIsNotAFailureWhenTheLibraryHasThePart() = runTest {
        val table = table()
        table.glue(png)
        table.open()
        table.model.place(PictureWindow(0.25, 0.25, 0.5))
        table.api.lose("setCoverCrops", unreadable)
        table.model.keep()
        assertFalse(table.isThere)
        assertNotNull(table.room.saved().coverCrops)
    }

    @Test
    fun aPictureOfAnotherDeviceComesOntoTheGlass() = runTest {
        val table = table()
        val old = table.glue(png)
        table.open()
        table.model.place(PictureWindow(0.25, 0.25, 0.5))
        val new = table.glue(otherPng)
        assertNotEquals(old.key, new.key)
        assertEquals(new.coverUrl, table.picture.url)
        table.model.keep()
        assertEquals(new.key, table.record().cover?.key, "The table must not bring the old picture back.")
        assertNull(table.room.saved().coverCrops)
    }

    @Test
    fun theTableGoesWithItsItem() = runTest {
        val table = table()
        table.glue(png)
        table.open()
        table.room.other.putInCrate(table.room.itemId, emptyList())
        table.room.store.refresh()
        assertFalse(table.isThere)
        table.open()
        assertFalse(table.isThere)
    }
}
