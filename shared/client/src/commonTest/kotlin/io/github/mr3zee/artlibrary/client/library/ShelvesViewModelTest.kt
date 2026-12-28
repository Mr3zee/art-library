package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.FaultyGateway
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.client.unreadable
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest

@OptIn(ExperimentalCoroutinesApi::class)
class ShelvesViewModelTest {
    private val server = InMemoryGateway()
    private val api = FaultyGateway(server)

    private inner class Room(
        scope: TestScope,
        val store: LibraryStore = LibraryStore(api.library),
        drafts: Drafts? = null,
    ) {
        private val dispatcher = UnconfinedTestDispatcher(scope.testScheduler)
        val drafts = drafts ?: Drafts(dispatcher)
        val model = ShelvesViewModel(store, this.drafts, dispatcher).apply { subscribe {} }
        val state get() = model.state.value
        val names get() = state.labels.map { it.name }
        fun id(index: Int) = state.labels[index].shelfId
    }

    private suspend fun TestScope.room() = Room(this).apply { store.load() }

    private suspend fun shelves() = server.library.getLibrary().shelves

    private suspend fun savedNames() = shelves().map { it.name }

    @Test
    fun showsTheLabels() = runTest {
        val room = room()
        assertEquals(listOf("Other worlds", "Classics", "Ideas"), room.names)
        assertEquals(listOf(12, 14, 8), room.state.labels.map { it.bookCount })
        assertTrue(room.state.labels.all { it.needsTarget && it.keepReason == null })
    }

    @Test
    fun renamesAShelf() = runTest {
        val room = room()
        room.model.editLabel(room.id(1))
        assertEquals("Classics", room.state.draft?.text)
        room.model.typeLabel(" Old books ")
        val gate = api.stop("renameShelf")
        room.model.commitLabel()
        assertEquals("Old books", room.names[1])
        // The label loses the focus after Enter.
        room.model.commitLabel()
        room.model.cancelLabel()
        room.model.typeLabel("x")
        room.model.editLabel(room.id(0))
        gate.complete(Unit)
        room.model.commitLabel()
        assertNull(room.state.draft)
        assertEquals("Old books", savedNames()[1])
        assertEquals(1, api.count("renameShelf"))
    }

    @Test
    fun cancelsAndIgnoresAnUnchangedName() = runTest {
        val room = room()
        room.model.editLabel(room.id(0))
        room.model.typeLabel("New")
        room.model.cancelLabel()
        room.model.commitLabel()
        room.model.editLabel(room.id(0))
        room.model.typeLabel("Other worlds ")
        room.model.commitLabel()
        assertNull(room.state.draft)
        room.model.editLabel("unknown")
        assertNull(room.state.draft)
        assertEquals(0, api.count("renameShelf"))
    }

    @Test
    fun theLabelOfARoomDoesNotDependOnAnotherRoom() = runTest {
        val server = InMemoryGateway(openWings = setOf(Wing.BOOKS, Wing.VIDEO))
        val books = Room(this, LibraryStore(server.library)).apply { store.load() }
        val films = Room(this, LibraryStore(server.library(Wing.VIDEO)), books.drafts)
        books.model.editLabel(books.id(1))
        films.store.load()
        books.drafts.touch()
        assertEquals("Classics", books.state.draft?.text)
        assertNull(films.state.draft)
        assertNull(films.state.problem)
        books.model.cancelLabel()
        assertNull(books.state.draft)
    }

    /** The slip about a failed save belongs to its room, and "Try again" changes this room only. */
    @Test
    fun aFailedChangeBelongsToItsRoom() = runTest {
        val server = InMemoryGateway(openWings = setOf(Wing.BOOKS, Wing.VIDEO))
        val books = Room(this, LibraryStore(server.library)).apply { store.load() }
        val films = Room(this, LibraryStore(server.library(Wing.VIDEO)), books.drafts).apply { store.load() }
        val (bookNames, filmNames) = books.names to films.names
        server.failNextChange()
        books.model.moveShelf(books.id(2), 0)
        assertTrue(books.state.canTryAgain)
        assertNull(films.state.problem)
        assertFalse(films.state.canTryAgain)
        films.model.tryAgain()
        assertEquals(bookNames, books.names)

        // The other room has its own failure, and an answer to it leaves the first one.
        server.failNextChange()
        films.model.moveShelf(films.id(1), 0)
        films.model.tryAgain()
        assertNull(films.state.problem)
        assertEquals(filmNames[1], films.names.first())
        assertTrue(books.state.canTryAgain)
        books.model.tryAgain()
        assertNull(books.state.problem)
        assertEquals(bookNames[2], books.names.first())
    }

    @Test
    fun checksTheName() = runTest {
        val room = room()
        room.model.editLabel(room.id(0))
        room.model.typeLabel(" ")
        assertNull(room.state.draft?.problem)
        room.model.commitLabel()
        assertNotNull(room.state.draft?.problem)
        room.model.typeLabel("a".repeat(61))
        assertNotNull(room.state.draft?.problem)
        room.model.typeLabel("a".repeat(60))
        assertNull(room.state.draft?.problem)
    }

    @Test
    fun createsAShelfAtAPosition() = runTest {
        val room = room()
        room.model.addShelf(1)
        assertEquals(LabelDraft(shelfId = null, index = 1, text = ""), room.state.draft)
        room.model.typeLabel("New")
        room.model.commitLabel()
        assertNull(room.state.draft)
        assertEquals(listOf("Other worlds", "New", "Classics", "Ideas"), savedNames())
        assertEquals(savedNames(), room.names)
        room.model.addShelf()
        assertEquals(4, room.state.draft?.index)
        room.model.addShelf(-1)
        assertEquals(0, room.state.draft?.index)
    }

    @Test
    fun keepsTheTextAfterAFailure() = runTest {
        val room = room()
        room.model.addShelf()
        room.model.typeLabel("New")
        api.reject("createShelf", apiError(400, ApiErrorCode.BAD_REQUEST))
        room.model.commitLabel()
        assertEquals("New", room.state.draft?.text)
        assertNotNull(room.state.draft?.problem)
        api.reject("createShelf", noConnection)
        room.model.commitLabel()
        assertEquals(ProblemKind.UNCONFIRMED, room.state.problem?.kind)
        api.lose("createShelf", unreadable)
        room.model.commitLabel()
        assertNull(room.state.draft)
        assertNull(room.state.problem)
        assertEquals(1, savedNames().count { it == "New" })

        room.model.editLabel(room.id(0))
        room.model.typeLabel("Renamed")
        api.reject("renameShelf", noConnection)
        room.model.commitLabel()
        assertEquals("Other worlds", room.names[0])
        assertEquals("Renamed", room.state.draft?.text)
    }

    @Test
    fun aShelfThatAnotherDeviceRemovedHasNoLabel() = runTest {
        val room = room()
        room.model.editLabel(room.id(0))
        room.model.typeLabel("New")
        server.library.deleteShelf(room.id(0), room.id(1))
        room.model.commitLabel()
        assertNull(room.state.draft)
        assertEquals(ClientMessages.problemChangedElsewhere(), room.state.problem?.message)
        assertEquals(listOf("Classics", "Ideas"), room.names)
        room.model.dismissProblem()
        assertNull(room.state.problem)
    }

    @Test
    fun movesAShelf() = runTest {
        val room = room()
        val gate = api.stop("moveShelf")
        room.model.moveShelf(room.id(0), 1)
        assertEquals(listOf("Classics", "Other worlds", "Ideas"), room.names)
        gate.complete(Unit)
        assertEquals(room.names, savedNames())
        room.model.moveShelf(room.id(0), 0)
        room.model.moveShelf(room.id(2), 99)
        assertNull(room.state.problem)
        room.model.moveShelf("unknown", 0)
        assertNotNull(room.state.problem)
        assertEquals(1, api.count("moveShelf"))
        api.lose("moveShelf")
        room.model.moveShelf(room.id(2), -1)
        assertEquals(listOf("Ideas", "Classics", "Other worlds"), savedNames())
        assertEquals(savedNames(), room.names)
        assertNull(room.state.problem)
        api.reject("moveShelf", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        room.model.moveShelf(room.id(0), 2)
        assertEquals(savedNames(), room.names)
        assertNotNull(room.state.problem)
    }

    @Test
    fun aFailedChangeCanBeTriedAgain() = runTest {
        val room = room()
        val changes = listOf<Pair<String, () -> Unit>>(
            "moveShelf" to { room.model.moveShelf(room.id(2), 0) },
            "deleteShelf" to { room.model.removeShelf(room.id(0), moveBooksTo = room.id(1)) },
        )
        val saved = listOf(listOf("Ideas", "Other worlds", "Classics"), listOf("Other worlds", "Classics"))
        for ((index, change) in changes.withIndex()) {
            val (call, act) = change
            val before = savedNames()
            api.reject(call, apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
            act()
            assertTrue(room.state.canTryAgain, call)
            // The next try can fail too.
            api.reject(call, noConnection)
            room.model.tryAgain()
            assertTrue(room.state.canTryAgain, call)
            assertEquals(before, savedNames())
            room.model.tryAgain()
            assertNull(room.state.problem, call)
            assertFalse(room.state.canTryAgain, call)
            assertEquals(saved[index], savedNames())
            assertEquals(saved[index], room.names)
        }
    }

    /** The server saved the first try, and nobody knew it. */
    @Test
    fun aSavedChangeIsNotSentAgain() = runTest {
        val room = room()
        api.lose("moveShelf")
        api.reject("getLibrary", noConnection)
        room.model.moveShelf(room.id(2), 0)
        assertEquals(ProblemKind.UNCONFIRMED, room.state.problem?.kind)
        room.model.tryAgain()
        assertNull(room.state.problem)
        assertEquals(1, api.count("moveShelf"))
        assertEquals(savedNames(), room.names)
    }

    @Test
    fun onlyAProblemThatCanPassHasASecondTry() = runTest {
        val room = room()
        room.model.removeShelf(room.id(0))
        assertEquals(ClientMessages.shelfChooseOther(), room.state.problem?.message)
        assertFalse(room.state.canTryAgain)

        api.reject("moveShelf", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        room.model.moveShelf(room.id(2), 0)
        room.model.dismissProblem()
        assertFalse(room.state.canTryAgain)
        room.model.tryAgain()
        assertEquals(1, api.count("moveShelf"))
    }

    @Test
    fun removesAShelfWithBooks() = runTest {
        val room = room()
        val (first, second) = shelves()
        room.model.removeShelf(first.id)
        assertEquals(ClientMessages.shelfChooseOther(), room.state.problem?.message)
        room.model.removeShelf(first.id, first.id)
        assertEquals(ClientMessages.shelfChooseOther(), room.state.problem?.message)
        room.model.removeShelf(first.id, second.id)
        assertNull(room.state.problem)
        assertEquals(listOf("Classics", "Ideas"), room.names)
        assertEquals(26, room.state.labels[0].bookCount)
        assertEquals(second.itemIds + first.itemIds, shelves()[0].itemIds)
        assertEquals(1, api.count("getLibrary"))
        assertEquals(shelves(), room.store.state.value.library?.shelves)
    }

    @Test
    fun theLastShelfStays() = runTest {
        val room = room()
        server.library.createShelf("Empty", 3)
        room.store.refresh()
        room.model.removeShelf(room.id(3))
        room.model.removeShelf(room.id(2), room.id(0))
        room.model.removeShelf(room.id(1), room.id(0))
        assertEquals(ClientMessages.shelfLast(), room.state.labels.single().keepReason)
        room.model.removeShelf(room.id(0))
        assertEquals(ClientMessages.shelfLast(), room.state.problem?.message)
        assertEquals(3, api.count("deleteShelf"))
        assertEquals(34, shelves().single().itemIds.size)
    }

    /** A book that another device put on the shelf makes the removal illegal. */
    @Test
    fun aRemovalOfAShelfThatIsNotEmptyAnyMore() = runTest {
        val emptyId = server.library.createShelf("Empty", 0).shelfId
        val room = room()
        server.library.moveItem(shelves()[1].itemIds[0], ItemTarget(ItemPlace.OnShelf(emptyId), 0))
        room.model.removeShelf(emptyId)
        assertEquals("Empty", room.names[0])
        assertEquals(ProblemKind.NOT_FOUND, room.state.problem?.kind)
    }

    /** The label is on its way to the ring, so the shelf goes at once and comes back after an error. */
    @Test
    fun aRemovedShelfGoesBeforeTheAnswer() = runTest {
        val room = room()
        val (first, second) = shelves()
        val gate = api.stop("deleteShelf")
        room.model.removeShelf(first.id, second.id)
        assertEquals(listOf("Classics", "Ideas"), room.names)
        assertEquals("Other worlds", room.store.state.value.library!!.oldShelves.single().name)
        gate.complete(Unit)
        assertEquals("Other worlds", server.library.getLibrary().oldShelves.single().name)

        api.reject("deleteShelf", noConnection)
        room.model.removeShelf(second.id, room.id(1))
        assertEquals(listOf("Classics", "Ideas"), room.names)
        assertNotNull(room.state.problem)
    }

    @Test
    fun aFullRingKeepsShelvesWithBooks() = runTest {
        val (first, second) = shelves()
        val books = first.itemIds.take(LibraryLimits.MAX_OLD_SHELVES)
        for (book in books) {
            val shelf = server.library.createShelf("Old", 0).shelfId
            server.library.moveItem(book, ItemTarget(ItemPlace.OnShelf(shelf), 0))
            server.library.deleteShelf(shelf, second.id, server.library.getLibrary().oldShelves.map { it.id })
        }
        val emptyId = server.library.createShelf("Empty", 0).shelfId
        val room = room()
        assertEquals(listOf(false, true, true, true), room.state.labels.map { it.needsRingSpace })
        room.model.removeShelf(first.id, second.id)
        assertEquals(0, api.count("deleteShelf"))
        room.model.removeShelf(emptyId)
        assertEquals(listOf("Other worlds", "Classics", "Ideas"), savedNames())
    }

    @Test
    fun aRetryNeverCreatesASecondShelf() = runTest {
        val room = room()
        fun lose(name: String) {
            room.model.addShelf()
            room.model.typeLabel(name)
            api.lose("createShelf")
            api.reject("getLibrary", noConnection)
            room.model.commitLabel()
            assertEquals(ProblemKind.UNCONFIRMED, room.state.problem?.kind)
        }
        lose("One")
        api.reject("getLibrary", noConnection)
        room.model.commitLabel()
        assertEquals(1, api.count("createShelf"))
        room.model.commitLabel()
        assertNull(room.state.draft)

        lose("Two")
        room.store.refresh()
        assertNull(room.state.draft)
        assertNull(room.state.problem)

        lose("Three")
        room.model.typeLabel("Four")
        room.model.commitLabel()
        assertNull(room.state.draft)
        assertEquals(listOf("Other worlds", "Classics", "Ideas", "One", "Two", "Four"), savedNames())
        assertEquals(savedNames(), room.names)
        assertEquals(3, api.count("createShelf"))
    }

    @Test
    fun aShelfIsCreatedWithoutItsViewModel() = runTest {
        val room = room()
        room.model.addShelf()
        room.model.typeLabel("New")
        val gate = api.stop("createShelf")
        room.model.commitLabel()
        room.model.close()
        val next = Room(this, room.store, room.drafts)
        assertTrue(next.state.draft!!.isSaving)
        gate.complete(Unit)
        assertNull(next.state.draft)
        assertEquals(1, savedNames().count { it == "New" })
        assertEquals(1, api.count("createShelf"))
    }

    @Test
    fun anIgnoredActionHasAReason() = runTest {
        val room = room()
        val actions = listOf<ShelvesViewModel.() -> Unit>(
            { editLabel("unknown") }, { typeLabel("x") }, { removeShelf("unknown") }, { moveShelf("unknown", 0) },
        )
        for (action in actions) {
            room.model.dismissProblem()
            room.model.action()
            assertNotNull(room.state.problem)
        }
    }
}
