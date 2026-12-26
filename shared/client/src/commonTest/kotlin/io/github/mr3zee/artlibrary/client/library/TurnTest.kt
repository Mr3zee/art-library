package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemPose
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.memory.InMemoryGateway
import io.github.mr3zee.artlibrary.domain.ShelfSort
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** A reader turns the items on a shelf (P-140, P-158). */
@OptIn(ExperimentalCoroutinesApi::class)
class TurnTest {
    private val gateway = InMemoryGateway(openWings = setOf(Wing.BOOKS, Wing.VIDEO))
    private val wide = BookcaseShape(boardMm = 4000.0)

    private fun TestScope.model(wing: Wing = Wing.BOOKS, shape: BookcaseShape = wide) =
        BookcaseViewModel(LibraryStore(gateway.library(wing)), UnconfinedTestDispatcher(testScheduler), shape).apply { subscribe {} }

    private val BookcaseViewModel.row get() = state.value.shelves.first { it.books.size >= 5 }
    private fun BookcaseViewModel.slot(id: String) = state.value.shelves.flatMap { it.books }.first { it.face.itemId == id }.slot
    private fun BookcaseViewModel.position(id: String) = slot(id).position
    private val BookRow.ids get() = books.map { it.face.itemId }
    private val BookRow.slots get() = books.map { it.slot }

    /** What another device sees, and this one after a reload. */
    private fun TestScope.assertSaved(model: BookcaseViewModel, wing: Wing = Wing.BOOKS) {
        model(wing, model.state.value.shape).use { other -> assertEquals(model.state.value.shelves.map { it.slots }, other.state.value.shelves.map { it.slots }) }
    }

    @Test
    fun anItemGoesThroughTheThreePositions() = runTest {
        for (wing in listOf(Wing.BOOKS, Wing.VIDEO)) model(wing).use { model ->
            val ids = model.row.ids
            val item = ids[2]
            val face = model.row.books[2].face
            val before = model.row.slots
            for (position in listOf(ItemPosition.LYING, ItemPosition.FACE_OUT, ItemPosition.STANDING)) {
                model.turn(item)
                assertEquals(position to face.widthMm(position), model.slot(item).run { this.position to widthMm })
                assertEquals(ids, model.row.ids)
                assertSaved(model, wing)
            }
            assertEquals(before, model.row.slots)
        }
        assertEquals(CAN_STAND_MM, model(Wing.VIDEO).use { it.row.books.first().face.widthMm(ItemPosition.FACE_OUT) })
    }

    @Test
    fun aLyingItemGoesOnTheStackAtItsLeft() = runTest {
        model().use { model ->
            val (a, b, c, d) = model.row.ids
            for (id in listOf(b, a)) model.turn(id)
            // The stack at the right doesn't count, so there are two.
            assertNotEquals(model.slot(a).stackId, model.slot(b).stackId)
            for (id in listOf(c, d)) model.turn(id)
            assertEquals(listOf(b, b, b), listOf(b, c, d).map { model.slot(it).stackId })
            assertTrue(model.slot(d).belowMm > model.slot(c).belowMm)
            assertSaved(model)
        }
    }

    @Test
    fun anItemLeavesItsStackToTheRight() = runTest {
        model().use { model ->
            val (a, b, c, d) = model.row.ids
            for (id in listOf(a, b, c)) model.turn(id)
            assertEquals(listOf(a), listOf(a, b, c).map { model.slot(it).stackId }.distinct())
            model.turn(a)
            assertEquals(listOf(b, c, a, d), model.row.ids.take(4))
            assertEquals(ItemPosition.FACE_OUT, model.position(a))
            assertEquals(listOf(b, b), listOf(b, c).map { model.slot(it).stackId })
            assertSaved(model)
        }
    }

    @Test
    fun aFullStackTakesNoMore() = runTest {
        model(Wing.VIDEO, wide.copy(canSpaceMm = 1000)).use { model ->
            val place = model.state.value.shelves.first { it.books.size > MOST_IN_STACK }.place
            val ids = model.state.value.row(place)!!.ids.take(MOST_IN_STACK + 1)
            ids.forEach(model::turn)
            assertEquals(listOf(ids.first(), ids.last()), ids.map { model.slot(it).stackId }.distinct())
            assertEquals(8, ids.count { model.slot(it).stackId == ids.first() })
        }
    }

    @Test
    fun aStackOfCansStaysBelowTheNextBoard() = runTest {
        model(Wing.VIDEO).use { model ->
            val row = model.state.value.shelves.first { it.books.size > MOST_IN_STACK }
            val thickness = row.books.associate { it.face.itemId to it.face.look.thicknessMm }
            val ids = row.ids.take(MOST_IN_STACK)
            ids.forEach(model::turn)
            val stacks = ids.groupBy { model.slot(it).stackId }.values
            val limit = model.state.value.shape.canSpaceMm - STACK_AIR_MM
            for (stack in stacks) assertTrue(stack.sumOf(thickness::getValue) <= limit)
            // Each stack is as high as possible: the first can of the next stack has no space on it.
            for ((stack, next) in stacks.zipWithNext()) assertTrue(stack.sumOf(thickness::getValue) + thickness.getValue(next.first()) > limit)
            assertTrue(stacks.size > 1)
        }
    }

    /** The last items of the full board go to the next one, and the item keeps its place (P-184). */
    @Test
    fun aTurnOnAFullBoardPushesTheLastItemsToTheNextBoard() = runTest {
        for (wing in listOf(Wing.BOOKS, Wing.VIDEO)) for (turns in 1..2) {
            val width = model(wing).use { model -> model.row.slots.last().let { it.offsetMm + it.widthMm } }
            // All items of the shelf fill one board.
            model(wing, wide.copy(boardMm = width + 1)).use { model ->
                val ids = model.row.ids
                val item = ids[1]
                assertEquals(setOf(0), model.row.slots.map { it.board }.toSet())
                repeat(turns) { model.turn(item) }
                assertEquals(ItemPosition.entries[turns], model.position(item))
                assertEquals(ids, model.row.ids)
                assertEquals(0, model.slot(item).board)
                val pushed = model.row.slots.filter { it.board == 1 }.map { it.itemId }
                assertTrue(pushed.isNotEmpty() && pushed == ids.takeLast(pushed.size), "$wing: $pushed")
                assertSaved(model, wing)
                // Back in its old position, the item gives the space free again.
                repeat(3 - turns) { model.turn(item) }
                assertEquals(setOf(0), model.row.slots.map { it.board }.toSet())
                assertSaved(model, wing)
            }
        }
    }

    /** At the end of its board, the item itself has no space there, so it goes to the next board, and the room can follow it. */
    @Test
    fun theLastItemOfAFullBoardGoesToTheNextBoardItself() = runTest {
        model(shape = BookcaseShape(boardMm = 300.0)).use { model ->
            val slots = model.row.slots
            val last = slots.last { it.board == 0 }.itemId
            val before = model.state.value.lastPlaced?.number ?: 0
            model.turn(last)
            assertEquals(1, model.slot(last).board)
            assertEquals(slots.map { it.itemId }, model.row.ids)
            val placed = assertNotNull(model.state.value.lastPlaced)
            assertEquals(last to 1, placed.itemId to placed.board)
            assertTrue(placed.number > before)
            assertSaved(model)
        }
    }

    /** A turn is a drop at the same place: the same order, the same boards, and the same reach. */
    @Test
    fun aTurnMovesWhatADropMoves() = runTest {
        // The widest travel case has 400 mm, so it needs a longer board than the books.
        for ((wing, boards) in listOf(Wing.BOOKS to listOf(300.0, 440.0, 700.0), Wing.VIDEO to listOf(440.0, 560.0, 700.0))) for (boardMm in boards) {
            val shape = BookcaseShape(boardMm = boardMm)
            val random = Random(boardMm.toInt())
            // Each one has its own library, and both libraries are the same at the start.
            fun fresh() = BookcaseViewModel(LibraryStore(InMemoryGateway(openWings = setOf(Wing.BOOKS, Wing.VIDEO)).library(wing)), UnconfinedTestDispatcher(testScheduler), shape).apply { subscribe {} }
            var compared = 0
            fresh().use { dropping ->
                fresh().use { model ->
                    repeat(150) { step ->
                        val before = model.state.value.shelves
                        val row = before.filter { it.books.isNotEmpty() }.random(random)
                        val slot = row.slots.random(random)
                        val left = row.slots.lastOrNull { it.index < slot.index }
                        model.turn(slot.itemId)
                        // In the hand, an item also goes on a stack at the end of the board before. It leaves a stack at the place that it had there.
                        if (slot.stackId != null || (left?.stackId != null && left.board != slot.board)) dropping.turn(slot.itemId)
                        else {
                            dropping.pickUp(slot.itemId)
                            dropping.turn(slot.itemId)
                            dropping.drop()
                            compared++
                        }
                        assertEquals(dropping.state.value.shelves.map { it.slots }, model.state.value.shelves.map { it.slots }, "$wing, $boardMm, step $step")
                        // The other shelves, and the boards before the one of the item, stay as they are.
                        for ((old, new) in before.zip(model.state.value.shelves)) {
                            if (old.place != row.place) assertEquals(old, new)
                            else assertEquals(old.slots.filter { it.board < slot.board - 1 }, new.slots.filter { it.board < slot.board - 1 })
                        }
                        assertBoardsAreFull(model, boardMm)
                    }
                }
            }
            assertTrue(compared > 50, "$compared")
        }
    }

    /** Nothing is over the end of a board, and the first item or stack of each board has no space on the board before. */
    private fun assertBoardsAreFull(model: BookcaseViewModel, boardMm: Double) {
        for (row in model.state.value.shelves) {
            for (slot in row.slots) assertTrue(slot.offsetMm + slot.widthMm <= boardMm, "$slot")
            for ((last, first) in row.slots.zipWithNext()) if (first.board != last.board) {
                assertEquals(last.board + 1, first.board)
                val start = row.slots.first { it.stackId == last.stackId && (it.stackId != null || it.itemId == last.itemId) }
                assertTrue(start.offsetMm + last.widthMm + first.widthMm > boardMm - 2, "$last $first")
            }
        }
    }

    @Test
    fun aMovedItemKeepsItsPositionAndCanGoOnAStack() = runTest {
        model().use { model ->
            val (a, b, c, d) = model.row.ids
            val place = model.row.place
            model.turn(a)
            model.turn(c)
            model.turn(c)
            model.pickUp(c)
            model.carryOver(place, board = 0, offsetMm = 3900.0)
            assertEquals(ItemPosition.FACE_OUT, model.position(c))
            // Over the stack, it goes on the stack.
            model.carryOver(place, board = 0, offsetMm = 50.0)
            assertEquals(a, model.slot(c).stackId)
            model.drop()
            assertEquals(listOf(a, c, b, d), model.row.ids.take(4))
            assertEquals(a, model.slot(c).stackId)
            assertSaved(model)
            // Beside its stack, it lies alone.
            model.pickUp(c)
            model.carry(CarryDirection.RIGHT)
            assertEquals(c, model.slot(c).stackId)
            model.drop()
            assertSaved(model)
            assertEquals(c, model.slot(c).stackId)
        }
    }

    @Test
    fun theKeyboardStopsOnAStackAndBesideIt() = runTest {
        model().use { model ->
            val (a, b, c, d) = model.row.ids
            model.turn(a)
            model.turn(b)
            model.pickUp(d)
            fun state() = model.row.ids.indexOf(d) to model.slot(d).stackId
            val stops = List(5) { state().also { model.carry(CarryDirection.LEFT) } }
            assertEquals(listOf(3 to null, 2 to null, 2 to a, 0 to null, 0 to null), stops)
            assertEquals(listOf(2 to a, 2 to null, 3 to null), List(3) { model.carry(CarryDirection.RIGHT).let { state() } })
            model.putBack()
            assertEquals(listOf(a, b, c, d), model.row.ids.take(4))
            // From the middle of its stack, an item also gets to all places.
            model.turn(c)
            model.pickUp(b)
            model.carry(CarryDirection.RIGHT)
            assertEquals(listOf(a, c, b), model.row.ids.take(3))
            assertEquals(a, model.slot(b).stackId)
            model.carry(CarryDirection.LEFT)
            assertEquals(listOf(b, a, c), model.row.ids.take(3))
            assertEquals(b, model.slot(b).stackId)
        }
    }

    @Test
    fun aBookTurnsInTheHand() = runTest {
        model().use { model ->
            val (a, b) = model.row.ids
            model.pickUp(b)
            model.turn(b)
            assertEquals(ItemPosition.LYING, model.position(b))
            model.turn(b)
            model.drop()
            assertEquals(ItemPosition.FACE_OUT, model.position(b))
            assertSaved(model)
            model.pickUp(b)
            repeat(3) { model.turn(b) }
            val before = gateway.library(Wing.BOOKS).getLibrary()
            model.drop()
            assertEquals(before, gateway.library(Wing.BOOKS).getLibrary())
            // Another book than the one in the hand doesn't turn.
            model.pickUp(b)
            model.turn(a)
            model.putBack()
            assertEquals(ItemPosition.STANDING, model.position(a))
        }
    }

    @Test
    fun aTurnThatWasNotSavedGoesBackAndCanBeTriedAgain() = runTest {
        val api = FaultyLibrary(gateway.library(Wing.BOOKS))
        BookcaseViewModel(LibraryStore(api), UnconfinedTestDispatcher(testScheduler), wide).apply { subscribe {} }.use { model ->
            val item = model.row.ids[2]
            api.failNext(GatewayException("No connection", isSent = false))
            model.turn(item)
            assertEquals(ItemPosition.STANDING, model.position(item))
            assertEquals(ProblemKind.UNAVAILABLE to true, model.state.value.run { problem?.kind to canTryAgain })
            model.tryAgain()
            assertEquals(ItemPosition.LYING, model.position(item))
            assertNull(model.state.value.problem)
            assertSaved(model)
            api.failNext(GatewayException("No connection", isSent = false))
            model.turn(item)
            model.dismissProblem()
            assertEquals(null to false, model.state.value.run { problem to canTryAgain })
            assertEquals(ItemPosition.LYING, model.position(item))
        }
    }

    @Test
    fun onTheCartAllItemsStand() = runTest {
        model().use { model ->
            val wish = model.state.value.cart.books.first().face.itemId
            model.turn(wish)
            assertEquals(ItemPosition.STANDING, model.state.value.cart.books.first().slot.position)
            gateway.library(Wing.BOOKS).moveItem(wish, ItemTarget(model.row.place, 0, ItemPose.FaceOut))
            gateway.library(Wing.BOOKS).moveItem(wish, ItemTarget(ItemPlace.Cart, 0))
            model.reload()
            assertEquals(ItemPosition.STANDING, model.state.value.cart.books.first { it.face.itemId == wish }.slot.position)
        }
    }

    @Test
    fun sortingKeepsThePositionsAndTheWayBack() = runTest {
        model().use { model ->
            val ids = model.row.ids
            val shelfId = (model.row.place as ItemPlace.OnShelf).shelfId
            listOf(ids[0], ids[1], ids[3], ids[3]).forEach(model::turn)
            val before = model.row.slots
            model.takeDuster()
            model.aimDuster(shelfId)
            model.tidyUp(ShelfSort.TITLE)
            assertNotEquals(ids, model.row.ids)
            assertEquals(listOf(ItemPosition.LYING, ItemPosition.LYING, ItemPosition.FACE_OUT), listOf(ids[0], ids[1], ids[3]).map { model.slot(it).position })
            model.takeDuster()
            model.aimDuster(shelfId)
            model.restoreOrder()
            assertEquals(before, model.row.slots)
            assertSaved(model)
        }
    }
}
