package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.memory.DemoFriends
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runCurrent

@OptIn(ExperimentalCoroutinesApi::class)
class CopyViewModelTest {
    /** The IDs of the books in the room of Kim that the reader doesn't have. */
    private suspend fun FriendsRoom.visitKim(): List<String> {
        session.visit.start(idOf(KIM))
        val own = server.library.getLibrary().editions.map { it.title }.toSet()
        return session.visit.state.value.library!!.editions.filter { it.title !in own }.map { it.id }
    }

    @Test
    fun copiesToTheWishlistAndToAShelf() = roomTest(DemoFriends.EACH_STATE) { room ->
        val (first, second) = room.visitKim()
        val model = room.copies()
        model.copy(first)
        val added = assertNotNull(model.state.value.last)
        assertTrue(added.kind == CopyKind.ADDED || added.kind == CopyKind.ADDED_WITHOUT_COVER)
        assertEquals(added.itemId, room.server.library.getLibrary().cart.last())
        assertEquals(listOf(OwnCopy(added.itemId!!, ItemPlace.Cart)), model.state.value.copies)

        val shelf = room.server.library.getLibrary().shelves.first()
        model.copyToShelf(second, shelf.id, index = 0)
        val onShelf = model.state.value.copies.last()
        assertEquals(onShelf.itemId, room.server.library.getLibrary().shelves.first().itemIds.first())
        // The own room has it without another load.
        assertEquals(onShelf.itemId, room.session.library.state.value.library!!.shelves.first().itemIds.first())
        assertEquals(1, room.api.count("getLibrary"))

        // The copies stay after the visit, without a word about the friend.
        room.session.visit.leave()
        assertEquals(2 to null, model.state.value.run { copies.size to last })
        model.takeBack(added.itemId)
        assertTrue(room.server.library.getLibrary().items.none { it.id == added.itemId })
        assertEquals(1, model.state.value.copies.size)
        model.unpack()
        assertEquals(CopyState(), model.state.value)
        assertTrue(room.server.library.getLibrary().items.any { it.id == onShelf.itemId })
    }

    /** The server keeps a copy that has a place on a shelf, so nothing of the reader gets lost. */
    @Test
    fun aCopyThatIsNotNewStaysInTheBag() = roomTest(DemoFriends.EACH_STATE) { room ->
        val id = room.visitKim().first()
        val model = room.copies()
        model.copy(id)
        val copy = model.state.value.copies.single()
        room.server.library.moveItem(copy.itemId, ItemTarget(ItemPlace.OnShelf(room.server.library.getLibrary().shelves.first().id), 0))
        model.takeBack(copy.itemId)
        assertEquals(listOf(copy), model.state.value.copies)
        assertNotNull(model.state.value.problem)
        assertTrue(room.server.library.getLibrary().items.any { it.id == copy.itemId })
        model.dismissProblem()
        assertNull(model.state.value.problem)
    }

    @Test
    fun aSecondCopyMakesNoSecondBook() = roomTest(DemoFriends.EACH_STATE) { room ->
        val id = room.visitKim().first()
        val model = room.copies()
        val size = room.server.library.getLibrary().items.size
        model.copy(id)
        model.copy(id)
        assertEquals(CopyKind.ALREADY_IN_LIBRARY, model.state.value.last?.kind)
        assertNull(model.state.value.last?.itemId)
        assertEquals(size + 1, room.server.library.getLibrary().items.size)
    }

    @Test
    fun aBookInTheCrateIsNotCopied() = roomTest(DemoFriends.EACH_STATE) { room ->
        val id = room.visitKim().first()
        val model = room.copies()
        model.copy(id)
        val copy = assertNotNull(model.state.value.last?.itemId)
        room.server.library.putInCrate(copy, emptyList())
        room.session.library.refresh()
        model.copy(id)
        assertEquals(CopyKind.IN_CRATE, model.state.value.last?.kind)
        assertNull(model.state.value.last?.itemId)
        assertEquals(1, room.api.count("addItem"))
    }

    @Test
    fun aRetryDoesOnlyTheLastStep() = roomTest(DemoFriends.EACH_STATE) { room ->
        val id = room.visitKim().first()
        val model = room.copies()
        room.api.reject("addItem", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        model.copy(id)
        assertEquals(CopyKind.NOT_PLACED, model.state.value.last?.kind)
        val before = room.api.calls.size
        model.copy(id)
        assertNotNull(model.state.value.last?.itemId)
        val retry = room.api.calls.drop(before)
        assertTrue(retry.none { it in setOf("importBook", "createManual", "copyCover", "uploadCover") }, "$retry")

        // The answer is lost, but the server has the book.
        val other = room.visitKim().first()
        val size = room.server.library.getLibrary().items.size
        room.api.lose("addItem")
        model.copy(other)
        assertNotNull(model.state.value.last?.itemId)
        assertEquals(size + 1, room.server.library.getLibrary().items.size)
    }

    @Test
    fun aCopyEndsAlsoWhenTheVisitEnds() = roomTest(DemoFriends.EACH_STATE) { room ->
        val id = room.visitKim().first()
        val model = room.copies()
        val gate = room.api.stop("addItem")
        model.copy(id)
        assertEquals(setOf(id), model.state.value.copying)
        room.session.visit.leave()
        assertEquals(CopyState(), model.state.value)
        gate.complete(Unit)
        runCurrent()
        assertEquals(1 to null, model.state.value.run { copies.size to last })
    }
}
