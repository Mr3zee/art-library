package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.client.FaultyGateway
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.client.suite.TestClock
import io.github.mr3zee.artlibrary.client.unreadable
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

@OptIn(ExperimentalCoroutinesApi::class)
class UndoViewModelTest {
    private val server = InMemoryGateway()
    private val api = FaultyGateway(server)

    private val clock = TestClock()

    private inner class Room(scope: TestScope) {
        val dispatcher = UnconfinedTestDispatcher(scope.testScheduler)
        val store = LibraryStore(api.library)
        val undo = UndoStore(store, dispatcher, window = 5.seconds, clock = clock, restLimit = 20.seconds)
        val model = UndoViewModel(undo, dispatcher).apply { subscribe {} }
        val slip get() = model.state.value.slip
        val problem get() = model.state.value.problem

        suspend fun load() = apply { store.load() }

        fun ids(shelf: Int = 0) = store.state.value.library!!.shelves[shelf].itemIds
    }

    private suspend fun saved(shelf: Int = 0) = server.library.getLibrary().shelves[shelf].itemIds

    @Test
    fun removesABookAtTheEndOfTheWindow() = runTest {
        val room = Room(this).load()
        val old = saved()
        room.model.removeBook(old[0])
        assertEquals(old.drop(1), room.ids())
        assertEquals(RemovedKind.BOOK, room.slip?.removed)
        assertEquals(5.seconds, room.slip?.window)
        assertEquals(clock.now(), room.slip?.startedAt)
        room.model.slipRested(room.slip!!.number)

        advanceTimeBy(5.seconds - 1.milliseconds)
        assertNotNull(room.slip)
        assertEquals(old, saved())
        advanceTimeBy(1.milliseconds)
        runCurrent()
        assertNull(room.slip)
        assertEquals(old.drop(1), saved())
        assertEquals(1, api.count("getLibrary"))
        assertNull(room.problem)
    }

    /** The way of the slip on a slow computer takes nothing from the time of the user. */
    @Test
    fun theWindowStartsWhenTheSlipRests() = runTest {
        val room = Room(this).load()
        val old = saved()
        room.model.removeBook(old[0])
        val number = room.slip!!.number
        assertNull(room.slip?.restedAt)
        advanceTimeBy(7.seconds)
        room.model.slipRested(number - 1)
        assertNull(room.slip?.restedAt)
        room.model.slipRested(number)
        assertEquals(clock.now(), room.slip?.restedAt)

        advanceTimeBy(3.seconds)
        // Another report doesn't start the time again.
        room.model.slipRested(number)
        advanceTimeBy(2.seconds - 1.milliseconds)
        assertNotNull(room.slip)
        assertEquals(old, saved())
        advanceTimeBy(1.milliseconds)
        runCurrent()
        assertNull(room.slip)
        assertEquals(old.drop(1), saved())
    }

    @Test
    fun aSlipThatNeverRestsStillEnds() = runTest {
        val room = Room(this).load()
        val old = saved()
        room.model.removeBook(old[0])
        advanceTimeBy(25.seconds - 1.milliseconds)
        assertNotNull(room.slip)
        advanceTimeBy(1.milliseconds)
        runCurrent()
        assertNull(room.slip)
        assertEquals(old.drop(1), saved())
    }

    /** The slip for a replaced text has the same time as the one for a removal. */
    @Test
    fun aReplacedTextWaitsForTheRestOfItsSlipToo() = runTest {
        val room = Room(this).load()
        room.undo.offer(RemovedKind.NOTES, "Another note is there now.") { null }
        advanceTimeBy(7.seconds)
        room.model.slipRested(room.slip!!.number)
        advanceTimeBy(5.seconds - 1.milliseconds)
        assertNotNull(room.slip)
        advanceTimeBy(1.milliseconds)
        runCurrent()
        assertNull(room.slip)
    }

    @Test
    fun finishEndsASlipOnItsWay() = runTest {
        val room = Room(this).load()
        val old = saved()
        room.model.removeBook(old[0])
        room.model.finish()
        runCurrent()
        assertNull(room.slip)
        assertEquals(old.drop(1), saved())
    }

    @Test
    fun removesABookFromTheCart() = runTest {
        val room = Room(this).load()
        val book = server.library.getLibrary().cart[0]
        room.model.removeBook(book)
        room.model.finish()
        assertTrue(book !in server.library.getLibrary().cart)
        assertNull(room.slip)
    }

    @Test
    fun takesANewBookBackAtOnce() = runTest {
        val room = Room(this).load()
        val book = saved()[0]
        val gate = api.stop("removeItem")
        room.model.takeBack(listOf(book))
        assertFalse(book in room.ids())
        assertNull(room.slip)
        gate.complete(Unit)
        runCurrent()
        assertFalse(book in saved())
        assertNull(room.problem)
    }

    @Test
    fun aRejectedTakeBackShowsTheBookAndTheReason() = runTest {
        val room = Room(this).load()
        val book = saved()[0]
        api.reject("removeItem", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        room.model.takeBack(listOf(book))
        runCurrent()
        assertTrue(book in room.ids())
        assertNotNull(room.problem)
    }

    @Test
    fun takesAWholeListBack() = runTest {
        val room = Room(this).load()
        val books = saved()
        // Another device was faster with one of them.
        server.library.removeItem(books[1])
        val gate = api.stop("removeItem")
        room.model.takeBack(books.take(3))
        assertEquals(books.drop(3), room.ids())
        gate.complete(Unit)
        runCurrent()
        assertEquals(books.drop(3), saved())
        assertEquals(books.drop(3), room.ids())
        assertNull(room.problem)
    }

    @Test
    fun aListThatIsOnlyPartlyBackShowsTheRest() = runTest {
        val room = Room(this).load()
        val books = saved()
        api.lose("removeItem", noConnection)
        room.model.takeBack(books.take(3))
        runCurrent()
        assertEquals(books.drop(1), saved())
        assertEquals(books.drop(1), room.ids())
        assertNotNull(room.problem)
    }

    @Test
    fun undoSendsNothing() = runTest {
        val room = Room(this).load()
        val old = room.store.state.value.library
        room.model.removeBook(room.ids()[0])
        room.model.undo()
        assertEquals(old, room.store.state.value.library)
        assertNull(room.slip)
        advanceTimeBy(1.seconds * 60)
        assertEquals(0, api.count("removeItem"))
        room.model.undo()
        room.model.removeBook("unknown")
        assertNull(room.slip)
        assertEquals(ProblemKind.NOT_FOUND, room.problem?.kind)
    }

    @Test
    fun aSecondRemovalEndsTheFirstWindow() = runTest {
        val room = Room(this).load()
        val old = saved()
        room.model.removeBook(old[0])
        val first = room.slip
        room.model.removeBook(old[1])
        assertEquals(1, api.count("removeItem"))
        assertTrue(room.slip!!.number > first!!.number)
        room.model.undo()
        assertEquals(old.drop(1), room.ids())
        assertEquals(old.drop(1), saved())
    }

    /** A position in the change counts only the books that the user sees. */
    @Test
    fun aLaterChangeSendsTheRemovalFirst() = runTest {
        val room = Room(this).load()
        val old = saved()
        room.model.removeBook(old[1])
        val gate = api.stop("removeItem")
        val target = ItemTarget(ItemPlace.OnShelf(server.library.getLibrary().shelves[0].id), 2)
        val change = launch(room.dispatcher) {
            room.store.change({ it.withMovedItem(old[0], target) }) { moveItem(old[0], target) }
        }
        val expected = listOf(old[2], old[3], old[0]) + old.drop(4)
        assertNull(room.slip)
        assertEquals(expected, room.ids())
        room.model.undo()
        assertEquals(expected, room.ids())
        gate.complete(Unit)
        change.join()
        assertEquals(listOf("getLibrary", "removeItem", "moveItem"), api.calls)
        assertEquals(expected, saved())
        assertEquals(expected, room.ids())
    }

    @Test
    fun aRemovalDoesNotDependOnTheLaterChange() = runTest {
        val room = Room(this).load()
        val old = saved()
        room.model.removeBook(old[0])
        val gate = api.stop("removeItem")
        val change = launch(room.dispatcher) { room.store.change({ it }) { setFormat(old[1], null) } }
        change.cancel()
        gate.complete(Unit)
        change.join()
        assertEquals(old.drop(1), saved())
        assertEquals(old.drop(1), room.ids())
        assertNull(room.problem)
    }

    @Test
    fun aReloadKeepsTheWindow() = runTest {
        val room = Room(this).load()
        val old = saved()
        room.model.removeBook(old[0])
        room.store.refresh()
        assertNotNull(room.slip)
        assertEquals(old.drop(1), room.ids())
        room.model.undo()
        assertEquals(old, room.ids())
    }

    @Test
    fun aRejectedRemovalBringsTheBookBack() = runTest {
        val room = Room(this).load()
        val old = saved()
        api.reject("removeItem", apiError(400, ApiErrorCode.BAD_REQUEST))
        room.model.removeBook(old[0])
        room.model.finish()
        assertEquals(old, room.ids())
        assertEquals(ProblemKind.REJECTED, room.problem?.kind)
        room.model.dismissProblem()
        assertNull(room.problem)
    }

    @Test
    fun anUnknownResultShowsTheRealLibrary() = runTest {
        for (error in listOf(noConnection, unreadable, apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))) {
            val room = Room(this).load()
            val old = saved()
            api.lose("removeItem", error)
            room.model.removeBook(old[0])
            room.model.finish()
            assertEquals(old.drop(1), saved())
            assertEquals(old.drop(1), room.ids())
            assertNull(room.problem)

            api.reject("removeItem", error)
            room.model.removeBook(old[1])
            room.model.finish()
            assertEquals(old.drop(1), room.ids())
            assertEquals(ProblemKind.UNCONFIRMED, room.problem?.kind)
        }
    }

    @Test
    fun aBookThatAnotherDeviceRemovedIsNoProblem() = runTest {
        val room = Room(this).load()
        val old = saved()
        room.model.removeBook(old[0])
        server.library.removeItem(old[0])
        room.model.finish()
        assertEquals(old.drop(1), room.ids())
        assertNull(room.problem)
        assertEquals(2, api.count("getLibrary"))
    }

    @Test
    fun anUndoAfterARemovalOnAnotherDeviceDoesNotShowTheBook() = runTest {
        val room = Room(this).load()
        val old = saved()
        server.library.removeItem(old[1])
        room.model.removeBook(old[0])
        room.model.finish()
        assertEquals(old.drop(2), room.ids())
    }
}
