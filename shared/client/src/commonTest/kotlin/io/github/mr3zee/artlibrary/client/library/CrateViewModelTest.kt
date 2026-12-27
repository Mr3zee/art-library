package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.items.OpenSeriesViewModel
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest

@OptIn(ExperimentalCoroutinesApi::class)
class CrateViewModelTest {
    private val gateway = InMemoryGateway()

    /** The calls of the model. A test that calls [gateway] directly is another device. */
    private val api = FaultyLibrary(gateway.library)
    private val store = LibraryStore(api)

    /** With enough space for all books of a test, unless the test is about the space. */
    private fun TestScope.model(innerMm: Double = 1000.0) =
        CrateViewModel(store, UnconfinedTestDispatcher(testScheduler), CrateShape(innerMm)).apply { subscribe {} }

    private fun test(innerMm: Double = 1000.0, block: suspend TestScope.(CrateViewModel) -> Unit) = runTest {
        model(innerMm).use { block(it) }
    }

    private val CrateViewModel.ids get() = state.value.books.map { it.face.itemId }
    private val CrateViewModel.floor get() = state.value.floor

    private suspend fun saved() = gateway.library.getLibrary()
    private suspend fun shelfItems(index: Int = 0) = saved().shelves[index].itemIds
    private fun Library.crateIds() = itemIds(ItemPlace.Crate)

    /** The items and the editions have no order. */
    private fun Library.content() = copy(
        revision = 0,
        items = items.sortedBy { it.id },
        editions = editions.sortedBy { it.id },
        // The server gives them their IDs.
        oldShelves = oldShelves.map { it.copy(id = "") },
        cutStatuses = cutStatuses.map { it.copy(id = "", itemIds = it.itemIds.sorted()) },
    )

    /** The user sees the result of [action] before the answer of the server, and the answer changes nothing in it. */
    private suspend fun assertShownAtOnce(action: suspend () -> Unit) {
        api.closeGate()
        action()
        val preview = store.state.value.library!!
        assertEquals(preview.revision, saved().revision)
        api.gate.complete(Unit)
        assertEquals(saved().content(), preview.content())
        assertEquals(saved().content(), store.state.value.library!!.content())
    }

    /** A change of another object of the room. */
    private fun TestScope.change(preview: (Library) -> Library, send: suspend LibraryApi.(Library) -> LibraryChange) {
        launch(UnconfinedTestDispatcher(testScheduler)) { store.change(preview, send) }
    }

    private fun lost() = GatewayException("No connection", status = null)

    // In and out.

    @Test
    fun aBookGoesInAndComesBack() = test { model ->
        val book = shelfItems()[3]
        gateway.library.setPrivateNotes(book, PrivateNotesRequest("Old"))
        gateway.library.setPrivateNotes(book, PrivateNotesRequest(text = null))
        gateway.library.setPrivateNotes(book, PrivateNotesRequest("Mine"))
        store.refresh()
        val before = saved()
        assertTrue(model.fits(book))
        assertShownAtOnce { model.put(book) }

        val crated = model.state.value.books.single()
        assertEquals(before.bookFace(book, BookcaseShape()), crated.face)
        assertEquals("Mine" to listOf("Old"), crated.privateNotes to crated.crossedOutNotes.map { it.text })
        val shelf = before.shelves[0]
        assertEquals(CrateOrigin(ItemTarget(ItemPlace.OnShelf(shelf.id), 3), shelf.name), crated.origin)
        assertFalse(crated.origin!!.isFromCart)
        assertNull(model.state.value.notice)

        assertShownAtOnce { model.takeBack(book) }
        assertEquals(before.content(), saved().content())
        assertEquals(book, store.state.value.lastPlaced?.itemId)
        assertEquals(emptyList(), model.state.value.books)
        assertEquals(listOf("put $book after []", "move $book"), api.changes)
    }

    @Test
    fun aWishReturnsToTheCart() = test { model ->
        val before = saved()
        val wish = before.cart[2]
        assertShownAtOnce { model.put(wish) }
        val origin = model.state.value.books.single().origin!!
        assertTrue(origin.isFromCart)
        assertNull(origin.shelfName)
        assertShownAtOnce { model.takeBack(wish) }
        assertEquals(before.content(), saved().content())
    }

    /** Each book goes with the books that the user saw, also when the calls wait for each other. */
    @Test
    fun severalBooksGoInOneAfterTheOther() = test { model ->
        val books = shelfItems().take(3)
        api.closeGate()
        books.forEach(model::put)
        assertEquals(books, model.ids)
        api.gate.complete(Unit)
        assertEquals(books, saved().crateIds())
        assertNull(model.state.value.notice)
        assertEquals(books.indices.map { "put ${books[it]} after ${books.take(it)}" }, api.changes)
        // The oldest book is at the right wall.
        val offsets = model.state.value.books.map { it.slot.offsetMm }
        assertEquals(offsets.sortedDescending(), offsets)
        model.put(books[0])
        model.put("x")
        model.takeBack(shelfItems().last())
        assertEquals(3, api.changes.size)
    }

    /** The previews of the changes on the shelves and the statuses keep the crate right. */
    @Test
    fun aDeletedShelfAndAStatusChangeTheCrate() = test { model ->
        val custom = saved().customStatuses.single().id
        val marked = saved().items.first { it.status == StatusRef.Custom(custom) }.id
        val shelf = (saved().item(marked)!!.place as ItemPlace.OnShelf).shelfId
        val other = saved().shelves.first { it.id != shelf }
        model.put(marked)
        assertShownAtOnce {
            change({ it.withoutCustomStatus(custom, BuiltInStatus.FINISHED) }) { deleteCustomStatus(custom, BuiltInStatus.FINISHED) }
        }
        assertEquals(Ribbon.BuiltIn(BuiltInStatus.FINISHED), model.state.value.books.single().face.ribbon)
        assertShownAtOnce { change({ it.withoutShelf(shelf, other.id) }) { deleteShelf(shelf, other.id) } }
        assertEquals(other.name, model.state.value.books.single().origin?.shelfName)
        assertShownAtOnce { model.takeBack(marked) }
        assertEquals(marked, saved().shelves.first { it.id == other.id }.itemIds.last())
    }

    @Test
    fun aBookWithoutItsShelfNeedsANewPlace() = test { model ->
        val shelf = gateway.library.createShelf("Empty soon", 0).shelfId
        val book = shelfItems(1).first()
        gateway.library.moveItem(book, ItemTarget(ItemPlace.OnShelf(shelf), 0))
        store.refresh()
        model.put(book)
        gateway.library.deleteShelf(shelf)
        store.refresh()
        assertNull(model.state.value.books.single().origin)
        model.takeBack(book)
        assertEquals(CrateNotice.ShelfIsGone(book), model.state.value.notice)
        assertEquals(1, api.changes.size)
        assertEquals(listOf(book), model.ids)
    }

    // The hand of the user.

    private suspend fun TestScope.withBookcase(block: suspend (BookcaseViewModel) -> Unit) {
        BookcaseViewModel(store, UnconfinedTestDispatcher(testScheduler)).use {
            it.subscribe {}
            block(it)
        }
    }

    private fun BookcaseViewModel.ids(row: Int) = state.value.shelves[row].books.map { it.face.itemId }

    @Test
    fun theHandCarriesABookOutOfTheCrate() = test { model ->
        withBookcase { bookcase ->
            val before = shelfItems()
            val book = before[3]
            model.put(book)
            bookcase.pickUp(book)
            // It aims at its old place, and it keeps its place in the crate.
            assertEquals(ItemTarget(ItemPlace.OnShelf(saved().shelves[0].id), 3), bookcase.state.value.held?.target)
            assertEquals(before, bookcase.ids(0))
            assertEquals(listOf(book), model.ids)
            bookcase.carry(CarryDirection.RIGHT)
            assertEquals(4, bookcase.ids(0).indexOf(book))
            bookcase.carryAway()
            assertEquals(before - book, bookcase.ids(0))
            bookcase.carry(CarryDirection.LEFT)
            assertEquals(before, bookcase.ids(0))

            bookcase.carryAway()
            bookcase.drop()
            assertNull(bookcase.state.value.held)
            assertEquals(listOf(book), saved().crateIds())
            assertEquals(1, api.changes.size)

            bookcase.pickUp(book)
            bookcase.carryOver(ItemPlace.OnShelf(saved().shelves[1].id), board = 0, offsetMm = 0.0)
            assertShownAtOnce { bookcase.drop() }
            assertEquals(book, shelfItems(1).first())
            assertEquals(emptyList(), model.ids)
            assertEquals(book, bookcase.state.value.lastPlaced?.itemId)
        }
    }

    @Test
    fun aBookWithoutItsShelfFindsAShelfWithTheHand() = test { model ->
        withBookcase { bookcase ->
            val shelf = gateway.library.createShelf("Empty soon", 0).shelfId
            val book = shelfItems(1).first()
            gateway.library.moveItem(book, ItemTarget(ItemPlace.OnShelf(shelf), 0))
            store.refresh()
            model.put(book)
            gateway.library.deleteShelf(shelf)
            store.refresh()
            bookcase.pickUp(book)
            assertEquals(book to null, bookcase.state.value.held?.run { face.itemId to target })
            bookcase.carry(CarryDirection.DOWN)
            assertEquals(0, bookcase.ids(0).indexOf(book))
            bookcase.drop()
            assertEquals(book, shelfItems().first())
        }
    }

    /** The cart doesn't take a book with a read, also not from the crate. */
    @Test
    fun theCartRefusesABookOfTheCrate() = test { model ->
        withBookcase { bookcase ->
            val read = saved().items.first { it.reads.isNotEmpty() }.id
            model.put(read)
            bookcase.pickUp(read)
            bookcase.carryOver(ItemPlace.Cart, board = 0, offsetMm = 0.0)
            assertTrue(bookcase.state.value.held!!.isRefused)
            bookcase.drop()
            assertIs<Notice.CartRefused>(bookcase.state.value.notice)
            assertEquals(listOf(read), saved().crateIds())
        }
    }

    @Test
    fun theHandIsEmptyWhenTheBookWentAway() = test { model ->
        withBookcase { bookcase ->
            val (first, second) = shelfItems()
            bookcase.pickUp(first)
            model.put(first)
            assertNull(bookcase.state.value.held)
            bookcase.pickUp(first)
            model.put(second)
            assertEquals(first, bookcase.state.value.held?.face?.itemId)
            model.takeBack(first)
            assertNull(bookcase.state.value.held)
            bookcase.pickUp(second)
            gateway.library.emptyCrate(listOf(second))
            store.catchUp()
            assertNull(bookcase.state.value.held)
        }
    }

    // The space.

    @Test
    fun refusesABookWithoutSpace() = test(innerMm = CrateShape().innerMm) { model ->
        val books = shelfItems() + shelfItems(1)
        val fitting = books.takeWhile { book -> model.fits(book).also { if (it) model.put(book) } }
        assertTrue(fitting.size in 3..12, "${fitting.size}")
        val refused = books[fitting.size]
        val calls = api.changes.size
        model.put(refused)
        val notice = assertIs<CrateNotice.NoSpace>(model.state.value.notice)
        assertEquals(refused to model.state.value.isFull, notice.itemId to notice.isFull)
        assertEquals(calls, api.changes.size)
        assertEquals(fitting, model.ids)
        assertTrue(saved().item(refused) != null)

        model.takeBack(fitting[0])
        model.dismissNotice()
        assertNull(model.state.value.notice)
        model.takeBack(fitting[1])
        assertTrue(model.fits(refused))
    }

    @Test
    fun aFullCrateSaysSo() = test(innerMm = 5.0) { model ->
        assertTrue(model.state.value.isFull)
        model.put(shelfItems().first())
        assertEquals(ClientMessages.crateFull(), model.state.value.notice?.message)
        assertEquals(emptyList(), api.changes)
    }

    @Test
    fun theCrateOfAnotherRoomHasTheWordsOfTheKindOfTheItem() = runTest {
        val server = InMemoryGateway(openWings = Wing.entries.toSet())
        for ((kind, words) in mapOf(
            ItemKind.FILM to listOf(ClientMessages.crateFullCans(), ClientMessages.crateNoSpaceCan()),
            ItemKind.SERIES to listOf(ClientMessages.crateFullCans(), ClientMessages.crateNoSpaceCase()),
            ItemKind.GAME to listOf(ClientMessages.crateFullGames(), ClientMessages.crateNoSpaceGame()),
        )) {
            val room = LibraryStore(server.library(if (kind == ItemKind.GAME) Wing.GAMES else Wing.VIDEO))
            val found = listOf(5.0, 21.0).map { innerMm ->
                val model = CrateViewModel(room, UnconfinedTestDispatcher(testScheduler), CrateShape(innerMm)).apply { subscribe {} }
                room.load()
                val library = room.state.value.library!!
                val thickest = library.items.filter { it.kind == kind }.maxBy { library.bookFace(it.id, BookcaseShape())!!.look.thicknessMm }
                model.put(thickest.id)
                model.state.value.notice?.message.also { model.close() }
            }
            assertEquals(words, found, "$kind")
        }
    }

    /** The other device used the space that the user saw. */
    @Test
    fun anotherDeviceFilledTheCrate() = test { model ->
        val (own, other) = shelfItems()
        gateway.library.putInCrate(other, emptyList())
        model.put(own)
        assertEquals(CrateNotice.ChangedElsewhere, model.state.value.notice)
        assertEquals(listOf(other), model.ids)
        assertNotNull(saved().item(own))
        model.put(own)
        assertNull(model.state.value.notice)
        assertEquals(listOf(other, own), saved().crateIds())
    }

    /** The first book fails and brings the new crate. The user pressed for the second book before that, so the crate isn't the one that the user saw. */
    @Test
    fun aWaitingBookDoesNotGoIntoAnUnseenCrate() = test { model ->
        val (first, second, other) = shelfItems()
        api.closeGate()
        model.put(first)
        model.put(second)
        gateway.library.putInCrate(other, emptyList())
        api.gate.complete(Unit)
        assertEquals(listOf(other), saved().crateIds())
        assertEquals(CrateNotice.ChangedElsewhere, model.state.value.notice)
    }

    @Test
    fun anotherDeviceTookTheBookBack() = test { model ->
        val (first, second) = shelfItems()
        model.put(first)
        model.put(second)
        api.closeGate()
        model.put(shelfItems().first { it != first && it != second })
        // The store learns about the change before the call of the user has its turn.
        gateway.library.moveItem(first, ItemTarget(ItemPlace.OnShelf(saved().shelves[1].id), 0))
        model.takeBack(first)
        api.gate.complete(Unit)
        assertEquals(CrateNotice.ChangedElsewhere, model.state.value.notice)
        // The book is where the other device put it.
        assertEquals(first, saved().shelves[1].itemIds.first())
        assertEquals(0, api.changes.count { it == "move $first" })
    }

    /** The room shows the two view models together only when they have the same library. So no book is in both of them or in none. */
    @Test
    fun theBookcaseAndTheCrateHaveTheSameNumber() = test { model ->
        BookcaseViewModel(store, UnconfinedTestDispatcher(testScheduler)).use { bookcase ->
            bookcase.subscribe {}
            suspend fun check(action: suspend () -> Unit) {
                val before = model.state.value.libraryNumber
                action()
                assertTrue(model.state.value.libraryNumber > before)
                assertEquals(store.state.value.number, model.state.value.libraryNumber)
                assertEquals(store.state.value.number, bookcase.state.value.libraryNumber)
                val placed = with(bookcase.state.value) { shelves + cart }.flatMap { row -> row.books.map { it.face.itemId } }
                assertEquals(placed.size + model.ids.size, (placed + model.ids).toSet().size)
            }
            val (first, second) = shelfItems()
            check { model.put(first) }
            check { model.put(second) }
            check { model.takeBack(first) }
            model.openFloor()
            check { model.empty() }
            check { store.clear() }
        }
    }

    // The two steps.

    @Test
    fun theFloorNeedsTwoSteps() = test { model ->
        model.openFloor()
        assertEquals(CrateFloor.Closed, model.floor)
        val books = shelfItems().take(3)
        books.forEach(model::put)
        val calls = api.changes.size
        model.empty()
        model.dropOne(books[0])
        assertEquals(calls, api.changes.size)

        model.openFloor()
        assertEquals(CrateFloor.Ajar(books), model.floor)
        model.dropOne(books[0])
        assertEquals(CrateFloor.Ajar(books), model.floor)
        model.closeFloor()
        model.empty()
        assertEquals(calls, api.changes.size)

        model.openFloor()
        api.closeGate()
        val states = mutableListOf<CrateState>()
        val collector = launch(UnconfinedTestDispatcher(testScheduler)) { model.state.collect { states += it } }
        model.empty()
        // No book falls that the server still has.
        assertEquals(CrateFloor.Falling(books) to books, model.floor to model.ids)
        assertNull(model.state.value.lastFall)
        model.empty()
        model.openFloor()
        model.closeFloor()
        model.takeBack(books[0])
        assertEquals(CrateFloor.Falling(books), model.floor)
        api.gate.complete(Unit)
        assertEquals(listOf("empty $books"), api.changes.drop(calls))
        assertEquals(CrateFloor.Closed to emptyList(), model.floor to model.ids)
        assertEquals(CrateFall(books, 1), model.state.value.lastFall)
        // The room learns about the fall and about the books that are gone in one step.
        assertTrue(states.all { (it.lastFall == null) == (it.books.size == 3) })
        collector.cancel()
        assertTrue(saved().run { crate.isEmpty() && books.none { item(it) != null } })
    }

    /** The room must have the books until it can let them fall. */
    @Test
    fun aNewBookGoesInWhileTheOthersFall() = test { model ->
        val (first, second) = shelfItems()
        model.put(first)
        model.openFloor()
        api.closeGate()
        model.empty()
        model.put(second)
        assertEquals(CrateFloor.Falling(listOf(first)) to listOf(first, second), model.floor to model.ids)
        api.gate.complete(Unit)
        assertEquals(CrateFall(listOf(first), 1) to listOf(second), model.state.value.lastFall to model.ids)
        assertEquals(listOf(second), saved().crateIds())
        assertNull(model.state.value.notice)
    }

    @Test
    fun oneBookFallsAlone() = test { model ->
        val books = shelfItems().take(3)
        books.forEach(model::put)
        model.openFloor(books[1])
        assertEquals(CrateFloor.Ajar(listOf(books[1])), model.floor)
        model.empty()
        model.dropOne(books[0])
        assertEquals(books, saved().crateIds())
        model.dropOne(books[1])
        assertEquals(listOf(books[0], books[2]), model.ids)
        assertEquals(CrateFall(listOf(books[1]), 1), model.state.value.lastFall)
        // The last book alone is also the whole crate.
        model.openFloor(books[0])
        model.dropOne(books[0])
        model.openFloor(books[2])
        model.empty()
        assertEquals(3, model.state.value.lastFall?.number)
    }

    @Test
    fun anotherActionClosesTheFloor() = test { model ->
        val (first, second) = shelfItems()
        model.put(first)
        model.openFloor()
        model.put(second)
        assertEquals(CrateFloor.Closed to null, model.floor to model.state.value.notice)
        model.openFloor()
        model.takeBack(first)
        assertEquals(CrateFloor.Closed to null, model.floor to model.state.value.notice)
    }

    @Test
    fun aChangeOnAnotherDeviceClosesTheFloor() = test { model ->
        val (first, second, third) = shelfItems()
        model.put(first)
        model.openFloor()
        gateway.library.putInCrate(second, listOf(first))
        store.catchUp()
        assertEquals(CrateFloor.Closed to CrateNotice.ChangedElsewhere, model.floor to model.state.value.notice)
        model.empty()
        assertEquals(listOf(first, second), saved().crateIds())

        // The floor under one book stays open while this book is there.
        model.openFloor(second)
        gateway.library.putInCrate(third, listOf(first, second))
        store.catchUp()
        assertEquals(CrateFloor.Ajar(listOf(second)) to null, model.floor to model.state.value.notice)
        gateway.library.emptyCrate(listOf(second))
        store.catchUp()
        assertEquals(CrateFloor.Closed to CrateNotice.ChangedElsewhere, model.floor to model.state.value.notice)
        assertNull(model.state.value.lastFall)
    }

    /** The user didn't see the change before the second step. */
    @Test
    fun noBookFallsWithoutTheUser() = test { model ->
        val (first, second, third) = shelfItems()
        model.put(first)
        model.put(second)
        model.openFloor()
        gateway.library.putInCrate(third, listOf(first, second))
        model.empty()
        // The unseen book stays, and exactly the others fell.
        assertEquals(listOf(third), saved().crateIds())
        assertEquals(listOf(third), model.ids)

        model.put(shelfItems().first())
        model.openFloor()
        gateway.library.moveItem(third, ItemTarget(ItemPlace.OnShelf(saved().shelves[0].id), 0))
        val before = saved()
        model.empty()
        assertEquals(before, saved())
        assertEquals(CrateFloor.Closed to CrateNotice.ChangedElsewhere, model.floor to model.state.value.notice)
        assertEquals(before.crateIds(), model.ids)
        assertEquals(1, model.state.value.lastFall?.number)
    }

    // Failures.

    @Test
    fun anUnknownResultIsNotSentAgain() = test { model ->
        val (first, second) = shelfItems()
        api.lostResponse = lost()
        model.put(first)
        assertNull(model.state.value.notice)
        assertEquals(listOf(first), model.ids)

        api.lostResponse = lost()
        model.openFloor()
        model.empty()
        assertEquals(CrateFall(listOf(first), 1), model.state.value.lastFall)
        assertEquals(1, api.changes.count { it.startsWith("empty") })

        // The call never came to the server.
        model.put(second)
        model.openFloor()
        gateway.failNextChange()
        model.empty()
        assertEquals(CrateFloor.Closed, model.floor)
        assertEquals(ProblemKind.UNCONFIRMED, assertIs<CrateNotice.NotSaved>(model.state.value.notice).problem.kind)
        assertEquals(listOf(second), model.ids)
        assertEquals(1, model.state.value.lastFall?.number)

        gateway.failNextChange()
        model.takeBack(second)
        assertIs<CrateNotice.NotSaved>(model.state.value.notice)
        assertEquals(listOf(second), model.ids)
        api.lostResponse = lost()
        model.takeBack(second)
        assertNull(model.state.value.notice)
        assertEquals(second, saved().shelves[0].itemIds.first())
    }

    // The session.

    @Test
    fun theNextReaderSeesNothingOfTheLastOne() = test { model ->
        val (first, second) = shelfItems()
        model.put(first)
        model.openFloor()
        api.closeGate()
        model.empty()
        store.clear()
        val empty = CrateState(CrateShape(1000.0), libraryNumber = store.state.value.number)
        assertEquals(empty, model.state.value)
        assertFalse(model.fits(second))
        api.gate.complete(Unit)
        assertEquals(empty, model.state.value)
    }

    // The open book.

    @Test
    fun aBookInTheCrateOpensReadOnly() = test { model ->
        val book = saved().items.first { it.reads.isNotEmpty() }
        ReadOnlyBookViewModel.ofCrate(store, UnconfinedTestDispatcher(testScheduler)).use { open ->
            open.subscribe {}
            open.pullOut(book.id)
            assertNull(open.state.value.book)
            model.put(book.id)
            open.pullOut(book.id)
            assertEquals(book.reads, open.state.value.book?.reads)
            assertNotEquals(null, open.state.value.book?.edition)
            model.takeBack(book.id)
            assertNull(open.state.value.book)
        }
        ReadOnlyBookViewModel(store, UnconfinedTestDispatcher(testScheduler)).use { open ->
            open.subscribe {}
            model.put(book.id)
            open.pullOut(book.id)
            assertNull(open.state.value.book)
        }
    }

    /** The case opens in the crate with the same strip and the same cards, and nothing on them asks the reader to write. */
    @Test
    fun aSeriesInTheCrateKeepsItsSeasons() = runTest {
        val dispatcher = UnconfinedTestDispatcher(testScheduler)
        val room = LibraryStore(InMemoryGateway(openWings = Wing.entries.toSet()).library(Wing.VIDEO))
        val model = CrateViewModel(room, dispatcher).apply { subscribe {} }
        val open = OpenSeriesViewModel(room, Drafts(dispatcher), DateOrder.DAY_FIRST, gateway.sharing, dispatcher).apply { subscribe {} }
        room.load()
        val (seen, rows) = room.state.value.library!!.items.filter { it.kind == ItemKind.SERIES }.firstNotNullOf { item ->
            open.pullOut(item.id)
            val rows = open.state.value.parts!!.seasons
            open.putBack()
            (item to rows).takeIf { rows.any { it.offersFinish || it.offersWatchAgain } && rows.any { it.latest != null } }
        }
        open.close()
        model.put(seen.id)
        val crated = model.state.value.books.single { it.face.itemId == seen.id }.seasons
        assertEquals(rows.map { it.copy(isOpen = false, offersFinish = false, offersWatchAgain = false) }, crated.map { it.row })
        assertEquals(rows.map { it.number to (it.latest != null) }, crated.map { it.card.season to it.card.lines.isNotEmpty() })
        // A film has none.
        val film = room.state.value.library!!.items.first { it.kind == ItemKind.FILM }
        model.put(film.id)
        assertEquals(emptyList(), model.state.value.books.single { it.face.itemId == film.id }.seasons)
        model.close()
    }
}
