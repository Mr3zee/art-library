package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookBatch
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.library.DeliveryLineState
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.FaultyGateway
import io.github.mr3zee.artlibrary.client.apiError
import io.github.mr3zee.artlibrary.client.books.BooksApi
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.client.memory.generatedIsbn
import io.github.mr3zee.artlibrary.client.noConnection
import io.github.mr3zee.artlibrary.client.suite.TestClock
import io.github.mr3zee.artlibrary.client.suite.registerReader
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest

private const val MATILDA = "9780142410370"
private const val ULYSSES = "9780141182803"
private const val DRACULA = "9780141439846"
private const val DUNE = "9780441172719"
private const val UNKNOWN = "9780306406157"

@OptIn(ExperimentalCoroutinesApi::class)
class DeliveryViewModelTest {
    private val clock = TestClock()

    /** @param perBook the time of the search for one book */
    private inner class Room(val scope: TestScope, perBook: Duration, generated: Int) {
        val server = InMemoryGateway(clock = clock, batchDelay = perBook, generatedBooks = generated)
        val api = FaultyGateway(server)
        val store = LibraryStore(api.library)
        val model = page()
        val state get() = model.state.value
        val library get() = store.state.value.library!!
        val waiting get() = state.slip?.books.orEmpty().map { it.edition?.isbn13 }

        fun page(crate: CrateShape = CrateShape(innerMm = 1000.0)) =
            DeliveryViewModel(api.books, store, UnconfinedTestDispatcher(scope.testScheduler), crate = crate).apply { subscribe {} }

        fun pass(time: Duration) {
            clock.advance(time)
            scope.advanceTimeBy(time)
            scope.runCurrent()
        }

        fun shelf() = library.shelves.first().id
        fun placeOf(isbn: String): ItemPlace? =
            library.editions.find { it.isbn13 == isbn }?.let { edition -> library.items.find { it.recordId == edition.id }?.place }
    }

    private fun test(perBook: Duration = Duration.ZERO, generated: Int = 0, block: suspend Room.() -> Unit) = runTest {
        Room(this, perBook, generated).block()
    }

    @Test
    fun theCardComesWhenTheSearchIsComplete() = test(perBook = 3.seconds) {
        model.order("$MATILDA\n$ULYSSES")
        assertEquals(listOf(0 to 2), state.searches.map { it.done to it.total })
        assertNull(state.card)
        pass(4.seconds)
        assertEquals(listOf(1 to 2), state.searches.map { it.done to it.total })
        assertNull(state.card)
        pass(4.seconds)
        assertEquals(DeliveryCard(books = 2, linesWithoutBook = 0, lists = 1), state.card)
        assertEquals(emptyList(), state.searches)
        assertEquals(listOf<String?>(MATILDA, ULYSSES), waiting)
        assertEquals(1, api.count("startBatch"))
    }

    /** P-271. */
    @Test
    fun stopHereBringsTheFoundBooks() = test(perBook = 3.seconds) {
        model.order("$MATILDA\n$ULYSSES\n$DRACULA")
        pass(4.seconds)
        model.stop(state.searches.single().deliveryId)
        assertEquals(DeliveryCard(books = 1, linesWithoutBook = 2, lists = 1), state.card)
        assertEquals(1, api.count("cancelBatch"))
        pass(60.seconds)
        assertEquals(listOf(DeliveryLineState.STOPPED, DeliveryLineState.STOPPED), state.slip!!.linesWithoutBook.map { it.state })
    }

    @Test
    fun theNextPageGoesOnWithTheSearch() = test(perBook = 3.seconds) {
        model.order("$MATILDA\n$ULYSSES")
        pass(4.seconds)
        model.close()
        val next = page()
        pass(6.seconds)
        assertEquals(2, next.state.value.card?.books)
        // The second start got the job of the first page by its key.
        assertEquals(1, server.books.listBatches().size)
    }

    @Test
    fun eachLineSaysWhatBecameOfIt() = test {
        model.order("$MATILDA\n$DUNE\nnot a number\n$UNKNOWN\n$MATILDA")
        val slip = assertNotNull(state.slip)
        assertEquals(listOf<String?>(MATILDA), waiting)
        assertEquals(1 to 1, slip.hereAlready to slip.twice)
        assertEquals(listOf("not a number", UNKNOWN), slip.linesWithoutBook.map { it.text })
        assertEquals(DeliveryCard(books = 1, linesWithoutBook = 2, lists = 1), state.card)
    }

    @Test
    fun aListOfBooksThatAreHereNeedsNoCard() = test {
        model.order(DUNE)
        assertNull(state.card)
        assertNull(state.slip)
        assertEquals(1, library.deliveries.size)
    }

    @Test
    fun aLineWithoutABookGetsOne() = test {
        model.order("not a number\n$UNKNOWN\nthird")
        val (first, second, third) = state.slip!!.linesWithoutBook.map { it.lineId }
        model.correct(first, " $MATILDA ")
        assertEquals(listOf<String?>(MATILDA), waiting)
        assertNull(store.fillLine(second, server.books.createManual(ManualBookRequest("By hand")).id))
        assertEquals("By hand", state.slip!!.books.last().title)
        model.drop(listOf(third))
        assertNotNull(store.fillLine(third, "any"))
        assertEquals(DeliveryCard(books = 2, linesWithoutBook = 0, lists = 1), state.card)
    }

    /** P-267. */
    @Test
    fun oneCardHasTheSumAndLaterPutsTheListBehindTheOthers() = test {
        model.order("$MATILDA\n$UNKNOWN")
        model.order(ULYSSES)
        assertEquals(DeliveryCard(books = 2, linesWithoutBook = 1, lists = 2), state.card)
        assertEquals(listOf<String?>(MATILDA), waiting)
        model.open()
        assertTrue(state.isUnpacking)
        model.later()
        assertFalse(state.isUnpacking)
        assertEquals(listOf<String?>(ULYSSES), waiting)
        assertEquals(2, state.card?.books)
    }

    /** P-268. */
    @Test
    fun aListThatStepsAsideStaysTheFirstOne() = test {
        model.order(MATILDA)
        model.order(ULYSSES)
        model.open()
        model.stepAside()
        assertFalse(state.isUnpacking)
        assertEquals(2, state.card?.books)
        assertEquals(listOf<String?>(MATILDA), waiting)
        model.open()
        model.takeAllToShelf(shelf())
        // Nothing of this list waits any more, so it can't come again.
        model.stepAside()
        assertEquals(listOf<String?>(ULYSSES), waiting)
        assertEquals(1, library.deliveries.size)
    }

    @Test
    fun aBookGoesToItsPlaceAndTheCardGoesWithTheLastOne() = test {
        model.order("$MATILDA\n$ULYSSES")
        model.open()
        val (first, second) = state.slip!!.books.map { it.itemId }
        model.take(first, ItemTarget(ItemPlace.OnShelf(shelf()), 0))
        assertEquals(ItemPlace.OnShelf(shelf()), placeOf(MATILDA))
        assertEquals(library.shelves.first().itemIds.first(), store.state.value.lastPlaced?.itemId)
        assertEquals(listOf<String?>(ULYSSES), waiting)
        val things = library.cart.size
        model.take(second, ItemTarget(ItemPlace.Cart, 0))
        assertEquals(ItemPlace.Cart, placeOf(ULYSSES))
        assertEquals(things + 1, library.cart.size)
        assertEquals(DeliveryState(), state)
    }

    @Test
    fun theHandTakesABookFromTheTrolley() = test {
        model.order("$MATILDA\n$ULYSSES")
        model.open()
        val hand = BookcaseViewModel(store, UnconfinedTestDispatcher(scope.testScheduler)).apply { subscribe {} }
        val (first, second) = state.slip!!.books.map { it.itemId }
        val place = ItemPlace.OnShelf(shelf())
        val before = library.shelves.first().itemIds
        hand.pickUp(first)
        assertNull(hand.state.value.held!!.origin)
        assertNull(hand.state.value.held!!.target)
        // The hand doesn't change the slip: the book is only on its way.
        assertEquals(2, state.slip!!.books.size)
        hand.putBack()
        assertEquals(before, library.shelves.first().itemIds)

        hand.pickUp(first)
        hand.carryOver(place, board = 0, offsetMm = 0.0)
        assertEquals(first, hand.state.value.row(place)!!.books.first().face.itemId)
        hand.drop()
        assertNull(hand.state.value.held)
        assertEquals(place, placeOf(MATILDA))
        val item = library.shelves.first().itemIds.first()
        assertEquals(first, item)
        assertEquals(item, hand.state.value.lastPlaced?.itemId)
        assertEquals(1, hand.state.value.lastPlaced?.number)
        assertEquals(listOf<String?>(ULYSSES), waiting)

        // The keyboard carries it to the first shelf, and the user lays it down.
        hand.pickUp(second)
        hand.carry(CarryDirection.RIGHT)
        assertEquals(place, hand.state.value.held!!.target?.place)
        hand.turn(second)
        hand.drop()
        val placed = library.items.single { it.id !in before && it.id != item && it.place == place }
        assertEquals(ItemPosition.LYING, placed.position)
        assertFalse(state.isUnpacking)
        assertNull(hand.state.value.notice)
    }

    @Test
    fun aRefusedBookGoesBackToTheTrolley() = test {
        model.order(MATILDA)
        model.open()
        val hand = BookcaseViewModel(store, UnconfinedTestDispatcher(scope.testScheduler)).apply { subscribe {} }
        val line = state.slip!!.books.single().itemId
        val before = library.shelves.first().itemIds
        api.reject("takeFromDelivery", noConnection)
        hand.pickUp(line)
        hand.carryOver(ItemPlace.OnShelf(shelf()), board = 0, offsetMm = 0.0)
        hand.drop()
        assertNotNull(hand.state.value.notice)
        assertEquals(before, library.shelves.first().itemIds)
        assertEquals(listOf<String?>(MATILDA), waiting)
        assertTrue(state.isUnpacking)
        // It can go again.
        hand.pickUp(line)
        assertNotNull(hand.state.value.held)
        // Another device was faster, so the hand is empty.
        server.library.dropDeliveryLines(state.slip!!.deliveryId, listOf(line))
        store.refresh()
        assertNull(hand.state.value.held)
    }

    @Test
    fun theLoadStaysUntilItsLastBookHasAPlace() = test(generated = 20) {
        model.order((0 until 20).joinToString("\n") { generatedIsbn(it) })
        val planned = state.slip!!.trips
        assertTrue(planned.size > 1)
        model.open()
        assertEquals(planned, state.slip!!.trips)
        val load = planned.first().books.map { it.itemId }
        for (line in load.dropLast(1)) model.take(line, ItemTarget(ItemPlace.OnShelf(shelf()), 0))
        val left = state.slip!!
        assertEquals(load.takeLast(1), left.trips.first().books.map { it.itemId })
        assertEquals(planned.first().bundles.size, left.trips.first().bundles.size)
        assertEquals(planned.drop(1), left.trips.drop(1))
        assertEquals(0, left.tripsDone)
        model.take(load.last(), ItemTarget(ItemPlace.OnShelf(shelf()), 0))
        assertEquals(planned.drop(1), state.slip!!.trips)
        assertEquals(1, state.slip!!.tripsDone)

        // "Bring them back" returns the same load.
        val second = state.slip!!.trips
        model.takeAllToShelf(shelf())
        assertEquals(emptyList(), state.slip!!.trips)
        model.bringBack()
        assertEquals(second, state.slip!!.trips)
        assertEquals(1, state.slip!!.tripsDone)
    }

    @Test
    fun aBookWithoutSpaceInTheCrateStaysOnTheTrolley() = test {
        val model = page(CrateShape(innerMm = 5.0))
        model.order(MATILDA)
        val line = model.state.value.slip!!.books.single().itemId
        model.take(line, ItemTarget(ItemPlace.Crate, 0))
        assertEquals(line, assertIs<DeliveryNotice.NoSpaceInCrate>(model.state.value.notice).lineId)
        assertEquals(0, api.count("takeFromDelivery"))
        this.model.take(line, ItemTarget(ItemPlace.Crate, 0))
        assertEquals(1, library.crate.size)
    }

    /** P-240, P-235: no other thing changes its tray, and no tray gets more than its width. */
    @Test
    fun allToTheWheelFillsTheLastTrayAndThenNewOnes() = test(generated = 60) {
        val before = library.cart.zip(library.cartTrays)
        model.order((0 until 60).joinToString("\n") { generatedIsbn(it) })
        val books = state.slip!!.books
        assertTrue(books.size > 20, "${books.size}")
        model.takeAllToWishlist()
        assertNull(state.notice)
        assertEquals(before, library.cart.zip(library.cartTrays).take(before.size))
        assertEquals(books.map { it.edition?.id }, library.cart.drop(before.size).map { id -> library.items.single { it.id == id }.recordId })
        val shape = BookcaseShape()
        val trays = library.cart.zip(library.cartTrays).groupBy({ it.second }, { library.bookFace(it.first, shape)!! })
        assertEquals((0..trays.keys.max()).toSet(), trays.keys)
        val filled = trays.filterKeys { it >= before.last().second }
        assertTrue(filled.size > 2, "${filled.keys}")
        for ((number, tray) in filled) {
            assertTrue(arrangeOnBoards(tray.mapIndexed { index, face -> face.onTray(index) }, shape.cartBoardMm).all { it.board == 0 }, "$number")
        }
    }

    /** P-269. */
    @Test
    fun allToOneShelfComesBackWithoutTheChangedBook() = test {
        model.order("$MATILDA\n$ULYSSES\n$DRACULA")
        model.open()
        val before = library.shelves.first().itemIds
        model.takeAllToShelf(shelf())
        assertEquals(3, library.shelves.first().itemIds.size - before.size)
        assertEquals(3, state.slip?.canBringBack)
        assertTrue(state.isUnpacking)
        assertNull(state.card)
        val changed = library.shelves.first().itemIds.last()
        server.library.setStatus(changed, StatusRef.BuiltIn(BuiltInStatus.FINISHED))
        store.refresh()
        assertEquals(2, state.slip?.canBringBack)
        model.bringBack()
        assertEquals(before + changed, library.shelves.first().itemIds)
        assertEquals(listOf<String?>(MATILDA, ULYSSES), waiting)

        model.takeAllToShelf(shelf())
        model.leave()
        assertEquals(DeliveryState(), state)
        assertEquals(emptyList(), library.deliveries)
    }

    @Test
    fun sendBackGivesUpTheListOnly() = test {
        model.order(MATILDA)
        model.order(ULYSSES)
        model.sendBack()
        assertEquals(listOf<String?>(ULYSSES), waiting)
        assertNull(placeOf(MATILDA))
    }

    @Test
    fun aListThatIsNotSentWaitsAndMakesNoSecondDelivery() = test {
        api.lose("createDelivery")
        // The list has its delivery already, and the answer to the reload is lost too.
        api.reject("getLibrary", noConnection)
        model.order(MATILDA)
        assertEquals(listOf(MATILDA), state.unsent?.lines)
        model.sendAgain()
        assertNull(state.unsent)
        assertEquals(1, library.deliveries.size)
        assertEquals(1, state.card?.books)
    }

    @Test
    fun aFailedSearchGoesOnLater() = test {
        api.reject("startBatch", apiError(503, ApiErrorCode.SERVICE_UNAVAILABLE))
        model.order(MATILDA)
        assertNotNull(state.searchProblem)
        assertNull(state.card)
        model.searchAgain()
        assertNull(state.searchProblem)
        assertEquals(1, state.card?.books)
    }

    @Test
    fun aListThatAnotherDeviceChangedShowsItsLinesOfNow() = test {
        model.order("$MATILDA\n$ULYSSES")
        val lines = state.slip!!.books.map { it.itemId }
        server.library.dropDeliveryLines(state.slip!!.deliveryId, lines.take(1))
        model.takeAllToShelf(shelf())
        assertEquals(ClientMessages.refusalDeliveryChanged(), state.notice?.message)
        assertEquals(listOf<String?>(ULYSSES), waiting)
    }

    @Test
    fun aLongTextIsSeveralLists() = test {
        model.order(List(501) { "wrong $it" }.joinToString("\n"))
        assertEquals(DeliveryCard(books = 0, linesWithoutBook = 501, lists = 2), state.card)
    }

    @Test
    fun theNextReaderSeesNoListOfTheLastOne() = test {
        model.order(MATILDA)
        server.registerReader("other")
        store.clear()
        store.load()
        assertEquals("other", server.auth.me().userName)
        assertEquals(emptyList(), library.deliveries)
        assertEquals(DeliveryState(), state)
    }

    @Test
    fun theRoomGetsTheCoversThatComeLater() = test {
        val late = LateCovers(server.books)
        fun cover() = library.editions.find { it.isbn13 == MATILDA }?.cover?.key
        val page = DeliveryViewModel(late, store, UnconfinedTestDispatcher(scope.testScheduler)).apply { subscribe {} }
        model.close()
        page.order(MATILDA)
        pass(10.seconds)
        assertEquals("cover-$MATILDA", cover())
        late.isThere = true
        pass(10.seconds)
        assertEquals("late", cover())
        val calls = late.calls
        pass(60.seconds)
        assertEquals(calls, late.calls)
    }
}

/** The books of a batch get another cover after [isThere]. */
private class LateCovers(private val api: BooksApi) : BooksApi by api {
    var isThere = false
    var calls = 0

    override suspend fun startBatch(isbns: List<String>, key: String?) = api.startBatch(isbns, key).copy(coversSettled = false)

    override suspend fun getBatch(batchId: String, cursor: String?): BookBatch {
        calls++
        if (!isThere) return api.getBatch(batchId, cursor).copy(coversSettled = false)
        val batch = api.getBatch(batchId)
        return batch.copy(results = batch.results.map { it.copy(edition = it.edition?.withLateCover()) })
    }

    private fun BookEdition.withLateCover() = copy(cover = cover?.copy(key = "late"))
}
