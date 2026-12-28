package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.deleteItem
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.ItemTray
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.client.Drafts
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.domain.BookLook
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.DateOrder
import io.github.mr3zee.artlibrary.domain.ShelfSort
import kotlin.test.assertFalse
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class BookcaseViewModelTest {
    private val gateway = InMemoryGateway()

    /** The calls of the model. A test that calls [gateway] directly is another device. */
    private val api = FaultyLibrary(gateway.library)

    private fun TestScope.model(
        store: LibraryStore = LibraryStore(api),
        boardMm: Double = 1000.0,
        cartBoardMm: Double = 200.0,
    ) = BookcaseViewModel(
        store,
        UnconfinedTestDispatcher(testScheduler),
        BookcaseShape(boardMm = boardMm, cartBoardMm = cartBoardMm),
    )

    private fun BookcaseViewModel.start() = apply { subscribe {} }

    private fun BookcaseViewModel.ids(place: ItemPlace) = state.value.row(place)!!.books.map { it.face.itemId }

    private suspend fun shelf(index: Int) = ItemPlace.OnShelf(gateway.library.getLibrary().shelves[index].id)

    private suspend fun saved(place: ItemPlace) = gateway.library.getLibrary().itemIds(place)!!

    private suspend fun Library.unreadItem(place: ItemPlace) = itemIds(place)!!.first { item(it)!!.reads.isEmpty() }

    private suspend fun assertShowsSavedLibrary(model: BookcaseViewModel) {
        val library = gateway.library.getLibrary()
        assertEquals(library.shelves.map { it.itemIds }, model.state.value.shelves.map { row -> row.books.map { it.face.itemId } })
        assertEquals(library.cart, model.ids(ItemPlace.Cart))
    }

    /** The user only comes back to the room, so it shows no load and no failure. The next change finds out. */
    @Test
    fun catchesUpWithoutANote() = runTest {
        val store = LibraryStore(api)
        store.catchUp()
        assertEquals(0, api.loads)
        model(store).use { model ->
            model.start()
            val (first, second) = gateway.library.getLibrary().cart
            gateway.library.removeItem(first)
            api.loadError = GatewayException("No connection", isSent = false)
            store.catchUp()
            assertEquals(Loading.Done, model.state.value.loading)
            assertTrue(first in model.ids(ItemPlace.Cart))
            store.change(preview = { it }) { removeItem(second) }
            assertEquals(3, api.loads)
            assertShowsSavedLibrary(model)
        }
    }

    @Test
    fun catchesUpWithoutALibraryInTheAnswerWhenNothingChanged() = runTest {
        val store = LibraryStore(api)
        model(store).use { model ->
            model.start()
            val item = gateway.library.getLibrary().cart.first()
            model.pickUp(item)
            val states = mutableListOf<StoredLibrary>()
            val collector = launch(UnconfinedTestDispatcher(testScheduler)) { store.state.collect { states += it } }
            val before = model.state.value
            store.catchUp()
            assertEquals(2 to 1, api.loads to api.answers)
            assertSame(before, model.state.value)
            assertEquals(1, states.size)
            collector.cancel()
        }
    }

    /** Another device changes a manual edition, which keeps the revision. */
    @Test
    fun catchesUpWithAnEdition() = runTest {
        val store = LibraryStore(api)
        val book = gateway.books.createManual(ManualBookRequest("Old title"))
        val item = gateway.library.addItem(book.id, ItemTarget(ItemPlace.Cart, 0)).itemId
        model(store).use { model ->
            model.start()
            gateway.books.updateManual(book.id, ManualBookRequest("New title"))
            store.catchUp()
            assertEquals("New title", model.state.value.row(ItemPlace.Cart)!!.books.first { it.face.itemId == item }.face.title)
        }
    }

    /** After an own change, the store doesn't have the library of the tag. So the tag must not name it. */
    @Test
    fun forgetsTheTagAfterAChange() = runTest {
        val store = LibraryStore(api)
        store.load()
        val (first, second) = gateway.library.getLibrary().cart
        suspend fun change(item: String) = store.change(preview = { it }) { removeItem(item) }
        change(first)
        store.catchUp()
        assertEquals(listOf<String?>(null, null), api.knownTags)
        store.catchUp()
        assertNotNull(api.knownTags.last())
        store.replaceEditions(listOf(store.state.value.library!!.editions.first().copy(title = "Other")))
        store.catchUp()
        assertNull(api.knownTags.last())
        change(second)
        assertEquals(gateway.library.getLibrary(), store.state.value.library)
    }

    @Test
    fun loadsCompletelyAfterTheEndOfTheSession() = runTest {
        val store = LibraryStore(api)
        store.load()
        store.clear()
        store.load()
        assertEquals(listOf<String?>(null, null), api.knownTags)
        assertNotNull(store.state.value.library)
    }

    @Test
    fun loadsOnFirstSubscribe() = runTest {
        model().use { model ->
            assertEquals(0, api.loads)
            model.start()
            assertEquals(1, api.loads)
            assertEquals(Loading.Done, model.state.value.loading)
            assertEquals(listOf("Other worlds", "Classics", "Ideas"), model.state.value.shelves.map { it.name })
            assertShowsSavedLibrary(model)
        }
    }

    @Test
    fun saysWhyALoadFailedWithoutACode() = runTest {
        for ((status, text) in listOf(null to ClientMessages.problemNoConnection(), 502 to ClientMessages.problemNoAnswer(), 500 to ClientMessages.problemInTrouble(), 200 to ClientMessages.problemInTrouble(), 429 to ClientMessages.problemNeedsPause())) {
            api.loadError = GatewayException("HTTP status $status", status)
            model().use { model ->
                model.start()
                assertEquals(Loading.Failed(text), model.state.value.loading)
            }
        }
    }

    @Test
    fun loadsAgainAfterAFailedLoad() = runTest {
        api.loadError = GatewayException("No connection.")
        model().use { model ->
            model.start()
            assertEquals(Loading.Failed(ClientMessages.problemNoConnection()), model.state.value.loading)
            assertEquals(emptyList(), model.state.value.shelves)
            model.reload()
            assertEquals(Loading.Done, model.state.value.loading)
            assertShowsSavedLibrary(model)
        }
    }

    @Test
    fun showsStatusAndLatestRead() = runTest {
        model().start().use { model ->
            val faces = model.state.value.shelves.flatMap { it.books }.associate { it.face.title to it.face }
            assertEquals(Ribbon.BuiltIn(BuiltInStatus.IN_PROGRESS), faces.getValue("Neuromancer").ribbon)
            assertEquals("Lent out", assertIs<Ribbon.Custom>(faces.getValue("The Martian").ribbon).name)
            assertEquals("2024-03-02", faces.getValue("Dune").latestRead?.date)
            assertTrue(model.state.value.cart.books.all { it.face.ribbon == null })
        }
    }

    @Test
    fun wrapsBooksToTheWidthOfTheBoards() = runTest {
        model(boardMm = 1000.0).start().use { model ->
            assertEquals(listOf(1, 1, 1), model.state.value.shelves.map { it.boards })
        }
        model(boardMm = 200.0, cartBoardMm = 100.0).start().use { model ->
            assertTrue(model.state.value.shelves.first().boards > 1)
            assertTrue(model.state.value.cart.boards > 1)
            for (row in model.state.value.shelves) for (book in row.books) {
                assertTrue(book.slot.offsetMm + book.face.look.thicknessMm <= 200)
            }
        }
    }

    @Test
    fun aReloadKeepsThePlaceOfEachBook() = runTest {
        fun BookcaseViewModel.places() = (state.value.shelves + state.value.cart).map { row -> row.books.map { it.slot } }
        val places = model().start().use { model ->
            val places = model.places()
            model.reload()
            assertEquals(2, api.loads)
            assertEquals(places, model.places())
            places
        }
        // Another device has the same furniture.
        model().start().use { assertEquals(places, it.places()) }
    }

    @Test
    fun noBookIsHigherThanItsBoard() = runTest {
        model().start().use { model ->
            val books = (model.state.value.shelves + model.state.value.cart).flatMap { it.books }
            assertTrue(books.all { it.face.look.heightMm < model.state.value.shape.spaceMm })
        }
        val face = BookLook.of(thicknessMm = null, pageCount = 100, heightMm = 2_000, dominantColors = emptyList(), seed = "a")
        for (spaceMm in listOf(180, 220, 268)) {
            val shape = BookcaseShape(spaceMm = spaceMm)
            assertEquals(shape.tallestBookMm, face.onABoard(shape).heightMm)
            assertTrue(shape.tallestBookMm < spaceMm)
        }
    }

    @Test
    fun movesABookAlongItsShelf() = runTest {
        model().start().use { model ->
            val shelf = shelf(0)
            val ids = saved(shelf)
            model.pickUp(ids[0])
            model.carryOver(shelf, board = 0, offsetMm = 0.0)
            assertEquals(ids, model.ids(shelf))
            repeat(3) { model.carry(CarryDirection.RIGHT) }
            val expected = ids.subList(1, 4) + ids[0] + ids.drop(4)
            assertEquals(expected, model.ids(shelf))
            assertEquals(emptyList(), api.changes)

            model.drop()
            assertNull(model.state.value.held)
            assertEquals(expected, saved(shelf))
            assertShowsSavedLibrary(model)
            assertEquals(1, api.loads)
        }
    }

    @Test
    fun opensTheGapUnderTheHand() = runTest {
        model().start().use { model ->
            val target = shelf(1)
            val item = saved(shelf(0))[0]
            val third = model.state.value.row(target)!!.books[2].slot
            model.pickUp(item)
            repeat(2) {
                // The gap doesn't move the place that the hand points to.
                model.carryOver(target, board = 0, offsetMm = third.offsetMm)
                assertEquals(2, model.ids(target).indexOf(item))
            }
            model.carryOver(target, board = 0, offsetMm = 10_000.0)
            assertEquals(item, model.ids(target).last())
        }
    }

    @Test
    fun movesABookFromTheCartToAShelfAndBack() = runTest {
        model().start().use { model ->
            val shelf = shelf(2)
            val item = saved(ItemPlace.Cart)[0]
            model.pickUp(item)
            model.carryOver(shelf, board = 0, offsetMm = 0.0)
            model.drop()
            assertEquals(item, saved(shelf).first())
            assertEquals(Ribbon.BuiltIn(BuiltInStatus.NOT_STARTED), model.state.value.row(shelf)!!.books.first().face.ribbon)

            model.pickUp(item)
            model.carryOver(ItemPlace.Cart, board = 0, offsetMm = 0.0)
            model.drop()
            assertEquals(item, saved(ItemPlace.Cart).first())
            assertNull(model.state.value.cart.books.first().face.ribbon)
            assertEquals(1, api.loads)
        }
    }

    // The trays of the wishlist (P-235, P-242).

    private fun BookcaseViewModel.trays(): Map<String, Int> = state.value.cart.books.associate { it.face.itemId to it.slot.board }

    private suspend fun savedTrays(): Map<String, Int> = gateway.library.getLibrary().run { cart.zip(cartTrays).toMap() }

    /** Unread books of the shelves go to the end of the wishlist until it has three trays. */
    private suspend fun fillThreeTrays() {
        while (true) {
            val library = gateway.library.getLibrary()
            if (library.cartTrays.max() == 2) return
            val item = library.shelves.flatMap { it.itemIds }.first { id -> library.items.single { it.id == id }.status == StatusRef.BuiltIn(BuiltInStatus.NOT_STARTED) }
            val target = ItemTarget(ItemPlace.Cart, library.cart.size)
            gateway.library.moveItem(item, library.withTray(target, library.bookFace(item, BookcaseShape())!!, BookcaseShape()))
        }
    }

    @Test
    fun aTakenBookLeavesAGapOnItsTray() = runTest {
        fillThreeTrays()
        model(cartBoardMm = BookcaseShape().cartBoardMm).start().use { model ->
            val before = savedTrays()
            assertEquals(before, model.trays())
            val item = before.keys.first()
            model.pickUp(item)
            model.carryOver(shelf(2), board = 0, offsetMm = 0.0)
            model.drop()
            assertEquals(before - item, savedTrays())
            assertEquals(before - item, model.trays())
        }
    }

    /** A book in the hand moves no other book of the wheel. When it lands on a full tray, only the last ones of this tray cross. */
    @Test
    fun aFullTrayGivesItsLastBookWhenTheHandOpens() = runTest {
        fillThreeTrays()
        model(cartBoardMm = BookcaseShape().cartBoardMm).start().use { model ->
            val before = savedTrays()
            val item = gateway.library.getLibrary().unreadItem(shelf(0))
            model.pickUp(item)
            model.carryOver(ItemPlace.Cart, board = 0, offsetMm = 0.0)
            assertEquals(before + (item to 0), model.trays())
            assertEquals(item, model.ids(ItemPlace.Cart).first())

            model.drop()
            val after = savedTrays()
            assertEquals(after, model.trays())
            assertEquals(0, after[item])
            val onFirst = before.filterValues { it == 0 }.keys
            val crossed = onFirst.filter { after[it] != 0 }
            assertTrue(crossed.isNotEmpty())
            assertEquals(onFirst.toList().takeLast(crossed.size), crossed)
            assertEquals(setOf(1), crossed.map { after[it] }.toSet())
            // The other trays have the same books together as before.
            fun Map<String, Int>.groups() = (this - onFirst - item).entries.groupBy({ it.value }) { it.key }.values.toList()
            assertEquals(before.groups(), after.groups())
        }
    }

    /** Books can get thicker after they came to their tray. Then the last ones have a board of their own, and a book in the hand changes nothing for them. */
    @Test
    fun theBooksOfATooFullTrayStandSideBySideUnderTheHand() = runTest {
        fillThreeTrays()
        val item = gateway.library.getLibrary().unreadItem(shelf(0))
        for (trayMm in 60..150 step 5) model(cartBoardMm = trayMm.toDouble()).start().use { model ->
            val boards = model.state.value.cart.books.maxOf { it.slot.board }
            assertTrue(boards > savedTrays().values.max())
            model.pickUp(item)
            for (board in 0..boards) for (offsetMm in listOf(0.0, trayMm / 2.0, trayMm - 1.0)) {
                model.carryOver(ItemPlace.Cart, board, offsetMm)
                assertTrue(model.state.value.cart.books.any { it.slot.itemId == item })
                val others = model.state.value.cart.books.map { it.slot }.filter { it.itemId != item }
                for ((left, right) in others.zipWithNext()) {
                    assertTrue(left.board < right.board || (left.board == right.board && left.offsetMm + left.widthMm <= right.offsetMm), "$trayMm: $left and $right")
                }
            }
        }
    }

    @Test
    fun theKeyboardGoesToEachEndOfATray() = runTest {
        model(cartBoardMm = 1000.0).start().use { model ->
            val (first, second) = gateway.library.getLibrary().cart
            gateway.library.moveItem(second, ItemTarget(ItemPlace.Cart, 1, tray = ItemTray(0)))
            for (item in gateway.library.getLibrary().cart.drop(2)) gateway.library.removeItem(item)
            gateway.library.moveItem(second, ItemTarget(ItemPlace.Cart, 1, tray = ItemTray(1)))
            model.reload()
            assertEquals(mapOf(first to 0, second to 1), model.trays())
            model.pickUp(first)
            val places = List(4) {
                model.state.value.held!!.target!!.run { index to tray!!.number }.also { model.carry(CarryDirection.RIGHT) }
            }
            assertEquals(listOf(0 to 0, 0 to 1, 1 to 1, 1 to 1), places)
        }
    }

    @Test
    fun theCartRefusesABookWithReads() = runTest {
        model().start().use { model ->
            val shelf = shelf(0)
            val before = saved(shelf)
            val dune = model.state.value.row(shelf)!!.books.first { it.face.title == "Dune" }.face.itemId
            model.pickUp(dune)
            model.carryOver(ItemPlace.Cart, board = 0, offsetMm = 0.0)
            assertTrue(model.state.value.held!!.isRefused)
            assertTrue(dune !in model.ids(ItemPlace.Cart))
            model.drop()
            assertEquals(Notice.CartRefused("Dune"), model.state.value.notice)
            assertEquals(before, model.ids(shelf))
            assertEquals(emptyList(), api.changes)
            model.dismissNotice()
            assertNull(model.state.value.notice)
        }
    }

    @Test
    fun aBookOutsideOfTheBoardsGoesBack() = runTest {
        model().start().use { model ->
            val shelf = shelf(0)
            val before = saved(shelf)
            model.pickUp(before[2])
            model.carryAway()
            assertEquals(before - before[2], model.ids(shelf))
            model.drop()
            assertEquals(before, model.ids(shelf))

            model.pickUp(before[2])
            model.carryOver(shelf(1), board = 0, offsetMm = 0.0)
            model.putBack()
            assertShowsSavedLibrary(model)
            assertEquals(emptyList(), api.changes)
        }
    }

    @Test
    fun theKeyboardReachesEachRowAndTheCart() = runTest {
        model(cartBoardMm = 1000.0).start().use { model ->
            val item = gateway.library.getLibrary().unreadItem(shelf(0))
            model.pickUp(item)
            fun place() = model.state.value.held!!.target?.place
            model.carry(CarryDirection.UP)
            assertEquals(shelf(0), place())
            for (index in 1..2) {
                model.carry(CarryDirection.DOWN)
                assertEquals(shelf(index), place())
            }
            repeat(2) {
                model.carry(CarryDirection.DOWN)
                assertEquals(ItemPlace.Cart, place())
            }
            model.carry(CarryDirection.UP)
            assertEquals(shelf(2), place())
        }
    }

    /** The user can move the book after the line "Not finished" is gone. */
    @Test
    fun theCartRefusesABookWithAnOpinion() = runTest {
        val item = gateway.library.getLibrary().items.first { it.opinion != null }
        assertEquals(emptyList(), item.reads)
        model().start().use { model ->
            fun carryToTheCart() {
                model.pickUp(item.id)
                model.carryOver(ItemPlace.Cart, board = 0, offsetMm = 0.0)
            }
            carryToTheCart()
            assertTrue(model.state.value.held!!.isRefused)
            model.drop()
            assertEquals(ClientMessages.bookHasLines(), model.state.value.notice?.message)
            assertEquals(emptyList(), api.changes)

            gateway.library.setOpinion(item.id, OpinionRequest())
            model.reload()
            carryToTheCart()
            assertFalse(model.state.value.held!!.isRefused)
            model.drop()
            assertTrue(item.id in gateway.library.getLibrary().cart)
        }
    }

    /** Without a read, the opinion is the rating of the book. With a read, it isn't, also when the latest read has no rating. */
    @Test
    fun theTidyUpUsesTheShelfRating() = runTest {
        val library = gateway.library.getLibrary()
        val shelf = library.shelves[0]
        val place = ItemPlace.OnShelf(shelf.id)
        val (unfinished, finished, unrated) = shelf.itemIds
        for (read in shelf.itemIds.take(3).flatMap { id -> library.items.first { it.id == id }.reads }) gateway.library.crossOutRead(read.id)
        for (id in listOf(finished, unrated)) gateway.library.setOpinion(id, OpinionRequest(40))
        gateway.library.setOpinion(unfinished, OpinionRequest(30))
        gateway.library.addRead(finished, ReadRequest("2020", ratingQuarters = 20))
        gateway.library.addRead(unrated, ReadRequest("2020", ratingQuarters = 40))
        gateway.library.addRead(unrated, ReadRequest("2021"))
        model().start().use { model ->
            fun ratings() = model.state.value.row(place)!!.books.associate { it.face.itemId to it.face.shelfRating?.quarters }
            assertEquals(listOf(30, 20, null), listOf(unfinished, finished, unrated).map(ratings()::get))
            model.takeDuster()
            model.aimDuster(shelf.id)
            model.tidyUp(ShelfSort.RATING)
            val order = model.state.value.row(place)!!.books.map { it.face.itemId }
            assertEquals(listOf(unfinished, finished, unrated), order.filter { it in listOf(unfinished, finished, unrated) })
        }
    }

    @Test
    fun theKeyboardLeavesTheCartAfterARefusal() = runTest {
        model(cartBoardMm = 1000.0).start().use { model ->
            model.pickUp(saved(shelf(0))[0])
            repeat(3) { model.carry(CarryDirection.DOWN) }
            assertTrue(model.state.value.held!!.isRefused)
            model.carry(CarryDirection.UP)
            assertEquals(shelf(2), model.state.value.held!!.target?.place)
        }
    }

    @Test
    fun keepsTheBoardsWhileABookIsHeld() = runTest {
        model(boardMm = 300.0).start().use { model ->
            val shelf = shelf(0)
            val boards = model.state.value.row(shelf)!!.boards
            model.pickUp(saved(shelf)[0])
            model.carryAway()
            assertEquals(boards, model.state.value.row(shelf)!!.boards)
        }
    }

    @Test
    fun showsAMoveBeforeTheServerAnswers() = runTest {
        model().start().use { model ->
            val shelf = shelf(0)
            val ids = saved(shelf)
            api.closeGate()
            model.pickUp(ids[0])
            model.carry(CarryDirection.RIGHT)
            model.drop()
            val expected = listOf(ids[1], ids[0]) + ids.drop(2)
            assertEquals(expected, model.ids(shelf))
            assertEquals(ids, saved(shelf))
            api.gate.complete(Unit)
            assertEquals(expected, saved(shelf))
            assertShowsSavedLibrary(model)
        }
    }

    @Test
    fun sendsOneChangeAtATime() = runTest {
        model().start().use { model ->
            val shelf = shelf(0)
            val ids = saved(shelf)
            api.closeGate()
            for (id in ids.take(2)) {
                model.pickUp(id)
                model.carryOver(shelf(1), board = 0, offsetMm = 0.0)
                model.drop()
            }
            assertEquals(listOf("move ${ids[0]}"), api.changes)
            assertEquals(ids.take(2).reversed(), model.ids(shelf(1)).take(2))
            api.gate.complete(Unit)
            assertEquals(ids.take(2).map { "move $it" }, api.changes)
            assertShowsSavedLibrary(model)
            assertEquals(1, api.loads)
        }
    }

    @Test
    fun rollsBackAMoveThatTheServerRejects() = runTest {
        model().start().use { model ->
            val shelf = shelf(0)
            val item = gateway.library.getLibrary().unreadItem(shelf)
            // Another device adds a read, so the item can't move to the cart.
            gateway.library.addRead(item, ReadRequest("2024"))
            model.pickUp(item)
            model.carryOver(ItemPlace.Cart, board = 0, offsetMm = 0.0)
            model.drop()
            assertIs<Notice.NotSaved>(model.state.value.notice)
            assertShowsSavedLibrary(model)
            assertEquals(1, model.state.value.row(shelf)!!.books.first { it.face.itemId == item }.face.reads.size)
            assertEquals(2, api.loads)
        }
    }

    @Test
    fun loadsTheLibraryAgainAfterAChangeOnAnotherDevice() = runTest {
        model().start().use { model ->
            val shelf = shelf(0)
            val ids = saved(shelf)
            gateway.library.moveItem(ids[5], ItemTarget(shelf(2), 0))
            model.pickUp(ids[0])
            model.carry(CarryDirection.RIGHT)
            model.drop()
            assertEquals(2, api.loads)
            assertNull(model.state.value.notice)
            assertEquals(ids[5], model.ids(shelf(2)).first())
            assertShowsSavedLibrary(model)
        }
    }

    @Test
    fun loadsTheLibraryAgainAfterAnUnknownResult() = runTest {
        model().start().use { model ->
            val shelf = shelf(0)
            val ids = saved(shelf)
            api.lostResponse = GatewayException("No connection.")
            model.pickUp(ids[0])
            model.carry(CarryDirection.RIGHT)
            model.drop()
            // The server saved the move, and the model doesn't send it again.
            assertEquals(1, api.changes.size)
            assertEquals(2, api.loads)
            assertEquals(ids[0], model.ids(shelf)[1])
            assertEquals(Notice.NotSaved(ClientMessages.problemUnconfirmed()), model.state.value.notice)
            assertShowsSavedLibrary(model)
        }
    }

    @Test
    fun loadsBeforeTheNextChangeWhenTheReloadFailed() = runTest {
        model().start().use { model ->
            val shelf = shelf(0)
            val ids = saved(shelf)
            api.lostResponse = GatewayException("Broken.", status = 502)
            api.loadError = GatewayException("No connection.")
            model.pickUp(ids[0])
            model.carry(CarryDirection.RIGHT)
            model.drop()
            assertEquals(Loading.Failed(ClientMessages.problemNoConnection()), model.state.value.loading)
            assertEquals(ids, model.ids(shelf))

            api.loadError = GatewayException("Still no connection.")
            model.pickUp(ids[3])
            model.carry(CarryDirection.RIGHT)
            model.drop()
            assertEquals(1, api.changes.size)
            assertEquals(ids, model.ids(shelf))

            model.pickUp(ids[3])
            model.carry(CarryDirection.RIGHT)
            model.drop()
            assertEquals(2, api.changes.size)
            assertEquals(Loading.Done, model.state.value.loading)
            assertShowsSavedLibrary(model)
        }
    }

    @Test
    fun tidiesUpAShelf() = runTest {
        model().start().use { model ->
            val shelf = shelf(1)
            model.tidyUp(ShelfSort.TITLE)
            assertEquals(emptyList(), api.changes)

            for ((number, sort) in ShelfSort.entries.withIndex()) {
                model.takeDuster()
                assertEquals(Duster.InHand, model.state.value.duster)
                model.aimDuster(shelf.shelfId)
                model.tidyUp(sort)
                assertEquals(Duster.OnHook, model.state.value.duster)
                assertEquals(TidyUp(shelf.shelfId, sort, number + 1, isSaved = true), model.state.value.lastTidyUp)
                val faces = model.state.value.row(shelf)!!.books.map { it.face.toShelfBook() }
                assertEquals(sort.order(faces), faces.map { it.itemId })
                assertShowsSavedLibrary(model)
            }
            val changes = api.changes.size
            model.takeDuster()
            model.aimDuster(shelf.shelfId)
            model.tidyUp(ShelfSort.entries.last())
            assertEquals(changes, api.changes.size)
        }
    }

    @Test
    fun bringsBackTheOrderByHand() = runTest {
        model().start().use { model ->
            val shelf = shelf(1)
            val byHand = saved(shelf)
            fun canGoBack() = model.state.value.row(shelf)!!.hasHandOrder
            model.takeDuster()
            model.aimDuster(shelf.shelfId)
            model.restoreOrder()
            assertEquals(emptyList(), api.changes)
            assertEquals(Duster.OverShelf(shelf.shelfId), model.state.value.duster)
            for (sort in listOf(ShelfSort.TITLE, ShelfSort.AUTHOR)) {
                model.takeDuster()
                model.aimDuster(shelf.shelfId)
                model.tidyUp(sort)
            }
            assertTrue(canGoBack())
            // Only the shelf under the duster gets its order back.
            model.restoreOrder()
            assertTrue(canGoBack())
            model.takeDuster()
            model.aimDuster(shelf.shelfId)
            model.restoreOrder()
            assertEquals(Duster.OnHook, model.state.value.duster)
            assertEquals(TidyUp(shelf.shelfId, sort = null, number = 3, isSaved = true), model.state.value.lastTidyUp)
            assertEquals(byHand, saved(shelf))
            assertFalse(canGoBack())
            assertShowsSavedLibrary(model)
        }
    }

    /** The tag must go at once, because the old order isn't the last one of the user any more. */
    @Test
    fun aBookMovedByHandEndsTheOldOrderAtOnce() = runTest {
        model().start().use { model ->
            val shelf = shelf(1)
            model.takeDuster()
            model.aimDuster(shelf.shelfId)
            model.tidyUp(ShelfSort.TITLE)
            api.closeGate()
            model.pickUp(model.ids(shelf)[0])
            model.carry(CarryDirection.RIGHT)
            model.drop()
            assertFalse(model.state.value.row(shelf)!!.hasHandOrder)
            api.gate.complete(Unit)
            assertShowsSavedLibrary(model)
        }
    }

    @Test
    fun aBookWithoutADatedReadIsAfterTheOthers() = runTest {
        val library = gateway.library.getLibrary()
        val shelf = library.shelves.first { it.itemIds.size >= 5 }
        val place = ItemPlace.OnShelf(shelf.id)
        val (undated, mixed, unread) = shelf.itemIds
        for (read in shelf.itemIds.take(3).flatMap { id -> library.items.first { it.id == id }.reads }) gateway.library.crossOutRead(read.id)
        gateway.library.addRead(undated, ReadRequest(ratingQuarters = 20))
        gateway.library.addRead(mixed, ReadRequest("0001", ratingQuarters = 39))
        gateway.library.addRead(mixed, ReadRequest(ratingQuarters = 4))
        model().start().use { model ->
            fun order(sort: ShelfSort): List<String> {
                model.takeDuster()
                model.aimDuster(shelf.id)
                model.tidyUp(sort)
                return model.state.value.row(place)!!.books.map { it.face.itemId }.filter { it in listOf(undated, mixed, unread) }
            }
            // The dated read is the latest one, and its rating counts.
            assertEquals(listOf(mixed, undated, unread), order(ShelfSort.RATING))
            val byAuthor = order(ShelfSort.AUTHOR)
            val byDate = order(ShelfSort.DATE)
            assertEquals(listOf(mixed) + (byAuthor - mixed), byDate)
        }
    }

    @Test
    fun rollsBackATidyUpOfAShelfThatChanged() = runTest {
        model().start().use { model ->
            val shelf = shelf(1)
            gateway.library.deleteItem(saved(shelf)[0])
            model.takeDuster()
            model.aimDuster(shelf.shelfId)
            model.tidyUp(ShelfSort.TITLE)
            assertIs<Notice.NotSaved>(model.state.value.notice)
            assertEquals(2, api.loads)
            assertShowsSavedLibrary(model)
        }
    }

    @Test
    fun theDusterAndABookDontShareTheHand() = runTest {
        model().start().use { model ->
            model.aimDuster(shelf(0).shelfId)
            assertEquals(Duster.OnHook, model.state.value.duster)
            model.takeDuster()
            model.pickUp(saved(shelf(0))[0])
            assertEquals(Duster.OnHook, model.state.value.duster)
            model.takeDuster()
            assertEquals(Duster.OnHook, model.state.value.duster)
            model.putBack()
            model.takeDuster()
            model.hangDuster()
            assertEquals(Duster.OnHook, model.state.value.duster)
        }
    }

    @Test
    fun showsAPlaceholderForAMissingEdition() = runTest {
        val library = object : LibraryApi by gateway.library {
            override suspend fun loadLibrary(known: String?) =
                TaggedLibrary(gateway.library.getLibrary().copy(editions = emptyList()), tag = null)
        }
        model(LibraryStore(library)).start().use { model ->
            val face = model.state.value.shelves.first().books.first().face
            assertNull(face.edition)
            assertEquals("Unknown book", face.title)
        }
    }

    @Test
    fun closesDuringAChange() = runTest {
        val store = LibraryStore(api)
        val first = model(store).start()
        api.closeGate()
        first.pickUp(saved(shelf(0))[0])
        first.carry(CarryDirection.RIGHT)
        first.drop()
        first.close()
        api.gate.complete(Unit)
        model(store).start().use { second ->
            // The move ended without its view model.
            assertEquals(1, api.loads)
            assertShowsSavedLibrary(second)
        }
    }

    @Test
    fun theOpenBookFollowsTheLibrary() = runTest {
        val store = LibraryStore(api)
        model(store).start().use { bookcase ->
            val dispatcher = UnconfinedTestDispatcher(testScheduler)
            OpenBookViewModel(store, Drafts(dispatcher), DateOrder.DAY_FIRST, gateway.sharing, dispatcher).use { open ->
                open.subscribe {}
                val shelf = shelf(0)
                val ids = saved(shelf)
                open.pullOut(ids[0])
                assertEquals("Dune", open.state.value.book?.title)
                assertEquals(2, open.state.value.book?.reads?.size)
                open.putBack()
                assertNull(open.state.value.book)
                open.pullOut("unknown")
                assertNull(open.state.value.book)

                open.pullOut(ids[1])
                assertNotNull(open.state.value.book)
                gateway.library.deleteItem(ids[1])
                bookcase.pickUp(ids[0])
                bookcase.carry(CarryDirection.RIGHT)
                bookcase.drop()
                assertNull(open.state.value.book)
                assertNotEquals(ids.size, bookcase.ids(shelf).size)
            }
        }
    }

    @Test
    fun aMoveFromTheCartMakesTheBookUnread() = runTest {
        val item = saved(ItemPlace.Cart)[0]
        val moved = gateway.library.getLibrary().withMovedItem(item, ItemTarget(shelf(0), 3))
        assertEquals(StatusRef.BuiltIn(BuiltInStatus.NOT_STARTED), moved.item(item)?.status)
        assertEquals(3, moved.itemIds(shelf(0))?.indexOf(item))
    }

    private fun BookcaseViewModel.moveRight(itemId: String) {
        pickUp(itemId)
        carry(CarryDirection.RIGHT)
        drop()
    }

    @Test
    fun anUnreadableSuccessIsAnUnknownResult() = runTest {
        model().start().use { model ->
            val ids = saved(shelf(0))
            api.lostResponse = GatewayException("The answer isn't readable.", status = 200)
            model.moveRight(ids[0])
            assertEquals(listOf("move ${ids[0]}"), api.changes)
            assertEquals(2, api.loads)
            assertEquals(ids[0], model.ids(shelf(0))[1])
            assertEquals(Notice.NotSaved(ClientMessages.problemUnconfirmed()), model.state.value.notice)
            assertShowsSavedLibrary(model)
        }
    }

    @Test
    fun aChangeAfterAFailedChangeIsStillSent() = runTest {
        model().start().use { model ->
            val target = shelf(1)
            val ids = saved(shelf(0))
            // Another device deletes the first book, so its move fails.
            gateway.library.deleteItem(ids[0])
            api.closeGate()
            for (id in ids.take(2)) {
                model.pickUp(id)
                model.carryOver(target, board = 0, offsetMm = 0.0)
                model.drop()
            }
            assertEquals(ids.take(2).reversed(), model.ids(target).take(2))
            api.gate.complete(Unit)
            assertEquals(ids.take(2).map { "move $it" }, api.changes)
            assertEquals(2, api.loads)
            assertEquals(ids[1], model.ids(target).first())
            assertIs<Notice.NotSaved>(model.state.value.notice)
            assertShowsSavedLibrary(model)
        }
    }

    @Test
    fun aDropDuringAReloadWaitsForTheNewLibrary() = runTest {
        model().start().use { model ->
            val shelf = shelf(0)
            val ids = saved(shelf)
            gateway.library.moveItem(ids[5], ItemTarget(shelf(2), 0))
            api.loadGate = CompletableDeferred()
            model.reload()
            model.moveRight(ids[0])
            assertEquals(ids[0], model.ids(shelf)[1])
            assertEquals(emptyList(), api.changes)

            api.loadGate.complete(Unit)
            assertEquals(1, api.changes.size)
            // The change has the next revision after the reload, so there is no second reload.
            assertEquals(2, api.loads)
            assertEquals(ids[5], model.ids(shelf(2)).first())
            assertShowsSavedLibrary(model)
        }
    }

    @Test
    fun aMoveDuringATidyUpKeepsBothChanges() = runTest {
        model().start().use { model ->
            val shelf = shelf(1)
            api.closeGate()
            model.takeDuster()
            model.aimDuster(shelf.shelfId)
            model.tidyUp(ShelfSort.TITLE)
            val sorted = model.ids(shelf)
            model.moveRight(sorted[0])
            val expected = listOf(sorted[1], sorted[0]) + sorted.drop(2)
            assertEquals(expected, model.ids(shelf))
            assertEquals(1, api.changes.size)
            api.gate.complete(Unit)
            assertEquals(2, api.changes.size)
            assertEquals(expected, saved(shelf))
            assertShowsSavedLibrary(model)
        }
    }

    @Test
    fun aTidyUpSortsTheBookOfAnEarlierMove() = runTest {
        model().start().use { model ->
            val shelf = shelf(1)
            val item = saved(shelf(0))[0]
            api.closeGate()
            model.pickUp(item)
            model.carryOver(shelf, board = 0, offsetMm = 0.0)
            model.drop()
            model.takeDuster()
            model.aimDuster(shelf.shelfId)
            model.tidyUp(ShelfSort.TITLE)
            api.gate.complete(Unit)
            val faces = model.state.value.row(shelf)!!.books.map { it.face.toShelfBook() }
            assertTrue(item in faces.map { it.itemId })
            assertEquals(ShelfSort.TITLE.order(faces), saved(shelf))
            assertShowsSavedLibrary(model)
        }
    }

    @Test
    fun theLampCordLoadsTheChangesOfAnotherDevice() = runTest {
        model().start().use { model ->
            val ids = saved(shelf(0))
            gateway.library.moveItem(ids[0], ItemTarget(shelf(2), 0))
            model.reload()
            assertEquals(2, api.loads)
            assertEquals(ids[0], model.ids(shelf(2)).first())

            api.loadError = GatewayException("No connection.")
            model.reload()
            assertEquals(Loading.Failed(ClientMessages.problemNoConnection()), model.state.value.loading)
            assertShowsSavedLibrary(model)
        }
    }

    @Test
    fun theKeyboardSkipsABoardThatTheHeldBookLeftEmpty() = runTest {
        val shelf = shelf(0)
        val ids = saved(shelf)
        val widths = model().start().use { wide -> wide.state.value.row(shelf)!!.books.map { it.face.look.thicknessMm + 1.0 } }
        // Only the last book of the first shelf is on the second board.
        model(boardMm = widths.dropLast(1).sum()).start().use { model ->
            assertEquals(2, model.state.value.row(shelf)!!.boards)
            assertEquals(1, model.state.value.row(shelf)!!.books.count { it.slot.board == 1 })
            model.pickUp(ids.last())
            model.carry(CarryDirection.UP)
            assertEquals(0, model.state.value.row(shelf)!!.books.first { it.face.itemId == ids.last() }.slot.board)
            assertEquals(2, model.state.value.row(shelf)!!.boards)
            model.carry(CarryDirection.DOWN)
            assertEquals(shelf(1), model.state.value.held!!.target?.place)
        }
    }

    @Test
    fun aRepeatedCarryAwayDoesNotChangeTheState() = runTest {
        model().start().use { model ->
            model.pickUp(saved(shelf(0))[0])
            model.carryAway()
            val state = model.state.value
            model.carryAway()
            assertTrue(state === model.state.value)
        }
    }

    @Test
    fun knowsWhereTheUserPutTheLastBook() = runTest {
        val store = LibraryStore(api)
        model(store, boardMm = 200.0).start().use { model ->
            val item = saved(shelf(0))[0]
            assertNull(model.state.value.lastPlaced)
            model.pickUp(item)
            model.carryOver(shelf(1), board = 1, offsetMm = 0.0)
            model.drop()
            val location = assertNotNull(model.state.value.lastPlaced)
            assertEquals(item to shelf(1), location.itemId to location.place)
            assertEquals(saved(shelf(1)).indexOf(item), location.index)
            assertEquals(1, location.board)
            // The place follows the boards.
            model(store, boardMm = 2000.0).start().use { wide ->
                assertEquals(location.copy(board = 0), wide.state.value.lastPlaced)
            }
            gateway.library.deleteItem(item)
            model.reload()
            assertNull(model.state.value.lastPlaced)
        }
    }

    @Test
    fun keepsTheShapeWhenTheSessionEnds() = runTest {
        val store = LibraryStore(api)
        model(store, boardMm = 321.0).start().use { model ->
            store.clear()
            assertTrue(model.state.value.shelves.isEmpty())
            assertEquals(321.0, model.state.value.shape.boardMm)
        }
    }

    @Test
    fun aNewBookHasTheSizeThatItHasOnTheBoard() = runTest {
        val library = gateway.library.getLibrary()
        val shape = BookcaseShape(spaceMm = 150)
        val item = library.items.first { item -> library.editions.any { it.id == item.recordId } }
        val edition = library.editions.first { it.id == item.recordId }
        assertEquals(library.bookFace(item.id, shape)!!.look, edition.newBookFace(shape).look)
        assertEquals(shape.tallestBookMm, edition.newBookFace(shape).look.heightMm)
    }
}
