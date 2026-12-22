package io.github.mr3zee.artlibrary.client.library

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class BoardLayoutTest {
    private fun books(vararg thickness: Int, height: Int = 200) =
        thickness.mapIndexed { index, value -> StandingBook("$index", value, height) }

    @Test
    fun fillsBoardsFromLeftToRight() {
        val slots = arrangeOnBoards(books(40, 40, 40, 40, 40), boardMm = 100.0)
        assertEquals(listOf(0, 0, 1, 1, 2), slots.map { it.board })
        assertEquals(listOf(0.0, 40.6, 0.0, 40.6, 0.0), slots.map { it.offsetMm })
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
        assertTrue(slots.last().offsetMm > 41.2)
    }

    @Test
    fun aBookWithoutSpaceOrNeighborStandsUpright() {
        assertEquals(0.0, arrangeOnBoards(books(20), boardMm = 300.0).single().leanDegrees)
        assertEquals(0.0, arrangeOnBoards(books(20, 20), boardMm = 50.0).last().leanDegrees)
        assertEquals(0.0, arrangeOnBoards(books(20, 60), boardMm = 300.0).last().leanDegrees)
        val held = listOf(StandingBook("a", 20, 200), StandingBook("b", 20, 200, canLean = false))
        assertEquals(0.0, arrangeOnBoards(held, boardMm = 300.0).last().leanDegrees)
    }
}
