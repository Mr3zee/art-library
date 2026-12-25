package io.github.mr3zee.artlibrary.client.library

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class BoardLayoutTest {
    private fun books(vararg thickness: Int, height: Int = 200) =
        thickness.mapIndexed { index, value -> BoardItem("$index", value, height) }

    private fun arrangeOnBoards(items: List<BoardItem>, boardMm: Double, tallestStackMm: Int = Int.MAX_VALUE) =
        io.github.mr3zee.artlibrary.client.library.arrangeOnBoards(items.mapIndexed { index, item -> item.copy(index = index) }, boardMm, tallestStackMm)

    @Test
    fun fillsBoardsFromLeftToRight() {
        val slots = arrangeOnBoards(books(40, 40, 40, 40, 40), boardMm = 100.0)
        assertEquals(listOf(0, 0, 1, 1, 2), slots.map { it.board })
        assertEquals(listOf(0.0, 40.4, 0.0, 40.4, 0.0), slots.map { it.offsetMm })
        assertEquals(listOf(0, 1, 2, 3, 4), slots.map { it.index })
    }

    @Test
    fun aBookWiderThanTheBoardHasItsOwnBoard() {
        assertEquals(listOf(0, 1, 2), arrangeOnBoards(books(80, 80, 10), boardMm = 50.0).map { it.board })
        assertEquals(emptyList(), arrangeOnBoards(emptyList(), boardMm = 50.0))
    }

    @Test
    fun onlyTheLastBookOfABoardLeans() {
        val slots = arrangeOnBoards(books(20, 20, 20), boardMm = 300.0)
        assertEquals(listOf(false, false, true), slots.map { it.leanDegrees > 0 })
        assertTrue(slots.last().offsetMm > 40.8)
    }

    @Test
    fun aBookWithoutSpaceOrNeighborStandsUpright() {
        assertEquals(0.0, arrangeOnBoards(books(20), boardMm = 300.0).single().leanDegrees)
        assertEquals(0.0, arrangeOnBoards(books(20, 20), boardMm = 50.0).last().leanDegrees)
        assertEquals(0.0, arrangeOnBoards(books(20, 60), boardMm = 300.0).last().leanDegrees)
        val held = listOf(BoardItem("a", 20, 200), BoardItem("b", 20, 200, canLean = false))
        assertEquals(0.0, arrangeOnBoards(held, boardMm = 300.0).last().leanDegrees)
    }

    private fun lying(id: String, stack: String, thickness: Int = 20, height: Int = 200) =
        BoardItem(id, thickness, height, position = ItemPosition.LYING, widthMm = height, stackId = stack)

    private fun faceOut(id: String, width: Int = 150) = BoardItem(id, 20, 200, position = ItemPosition.FACE_OUT, widthMm = width)

    @Test
    fun aStackTakesOnePlaceAsWideAsItsWidestItem() {
        val slots = arrangeOnBoards(listOf(lying("a", "s", height = 180), lying("b", "s", thickness = 30, height = 210), lying("c", "s")) + books(20, 20), boardMm = 440.0)
        assertEquals(listOf(0.0, 0.0, 0.0, 210.4), slots.map { it.offsetMm }.take(4))
        assertEquals(listOf(0, 20, 50, 0, 0), slots.map { it.belowMm })
        assertEquals(listOf("a", "a", "a", null, null), slots.map { it.stackId })
        assertEquals(listOf(210, 210, 210, 20, 20), slots.map { it.widthMm })
        assertEquals(listOf(0, 1, 2, 3, 4), slots.map { it.index })
    }

    @Test
    fun nothingIsBehindAFaceOutItem() {
        val items = books(20) + faceOut("front") + books(20, 20).map { BoardItem("next ${it.itemId}", 20, 200) }
        val slots = arrangeOnBoards(items, boardMm = 440.0)
        for ((left, right) in slots.zipWithNext()) assertTrue(right.offsetMm >= left.offsetMm + left.widthMm, "$left $right")
        // It needs its complete width, so it goes to the next board.
        assertEquals(listOf(0, 1, 2, 2), arrangeOnBoards(items, boardMm = 160.0).map { it.board })
    }

    @Test
    fun aStackIsLimitedByItsNumberAndByTheSpaceAboveIt() {
        val nine = List(9) { lying("$it", "s") }
        assertEquals(listOf("0", "8"), arrangeOnBoards(nine, boardMm = 440.0).mapNotNull { it.stackId }.distinct())
        assertEquals(listOf(0, 20, 40, 0), arrangeOnBoards(nine.take(4), boardMm = 440.0, tallestStackMm = 60).map { it.belowMm })
        // Items with the same stack that aren't beside each other don't lie on each other.
        assertEquals(listOf(0, 0, 0), arrangeOnBoards(listOf(lying("a", "s")) + faceOut("b", 30) + lying("c", "s"), boardMm = 440.0).map { it.belowMm })
        // Two stacks beside each other stay two stacks.
        assertEquals(listOf("a", "b"), arrangeOnBoards(listOf(lying("a", "s"), lying("b", "t")), boardMm = 440.0).map { it.stackId })
    }

    @Test
    fun aBookLeansOnlyAgainstAStandingOne() {
        for (neighbor in listOf(lying("a", "s"), faceOut("a"))) {
            assertEquals(listOf(0.0, 0.0), arrangeOnBoards(listOf(neighbor) + books(20), boardMm = 440.0).map { it.leanDegrees })
            assertEquals(0.0, arrangeOnBoards(books(20) + neighbor, boardMm = 440.0).last().leanDegrees)
        }
    }

    @Test
    fun aBoardTellsTheMissingMillimeters() {
        val items = listOf(faceOut("a", 190), lying("b", "s", height = 184), lying("c", "s", height = 184), BoardItem("d", 20, 200))
        // 190 + 184 + 20, and two gaps of 0.4 mm.
        assertEquals(0, missingOnBoard(items, boardMm = 395.0, tallestStackMm = 262))
        assertEquals(5, missingOnBoard(items, boardMm = 390.0, tallestStackMm = 262))
        assertEquals(0, missingOnBoard(emptyList(), boardMm = 390.0, tallestStackMm = 262))
    }
}
