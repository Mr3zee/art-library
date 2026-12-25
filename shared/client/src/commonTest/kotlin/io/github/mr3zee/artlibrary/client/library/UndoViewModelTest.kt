package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.client.FaultyGateway
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.noConnection
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class UndoViewModelTest {
    private val server = InMemoryGateway()
    private val api = FaultyGateway(server)

    private inner class Room(scope: TestScope) {
        val dispatcher = UnconfinedTestDispatcher(scope.testScheduler)
        val store = LibraryStore(api.library)
        val undo = UndoStore(store, dispatcher)
        val model = UndoViewModel(undo, dispatcher).apply { subscribe {} }
        val problem get() = model.state.value.problem

        suspend fun load() = apply { store.load() }

        fun ids(shelf: Int = 0) = store.state.value.library!!.shelves[shelf].itemIds
    }

    private suspend fun saved(shelf: Int = 0) = server.library.getLibrary().shelves[shelf].itemIds

    @Test
    fun takesANewBookBackAtOnce() = runTest {
        val room = Room(this).load()
        val book = saved()[0]
        val gate = api.stop("removeItem")
        room.model.takeBack(listOf(book))
        assertFalse(book in room.ids())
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
        room.model.dismissProblem()
        assertNull(room.problem)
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
}
