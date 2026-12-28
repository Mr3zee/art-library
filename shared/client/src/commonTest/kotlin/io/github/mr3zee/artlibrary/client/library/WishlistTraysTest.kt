package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.ItemTray
import io.github.mr3zee.artlibrary.domain.BookLook
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** Each thing stays on its tray, and only a full tray gives its last things to the next one (P-235, P-242). */
class WishlistTraysTest {
    /** The name starts with the thickness: `40a` is 40 mm thick. */
    private fun face(name: String) = BookFace(
        itemId = name,
        edition = null,
        look = BookLook.of(thicknessMm = name.takeWhile(Char::isDigit).toInt(), pageCount = null, heightMm = 200, dominantColors = emptyList(), seed = name),
        ribbon = null,
        format = null,
        reads = emptyList(),
    )

    /** Four things of 40 mm fill a tray. */
    private val trayMm = 170.0

    private fun wheel(vararg trays: List<String>) = trays.flatMapIndexed { tray, names -> names.map { it to tray } }.toMap()

    /** Puts a thing on the wheel and returns its trays, as the server has them after the request. */
    private fun Map<String, Int>.put(name: String, tray: Int, index: Int): List<List<String>> = after(name, WishlistTrays(this, face(name), trayMm, ::face).targetAt(tray, index))

    private fun Map<String, Int>.after(name: String, target: ItemTarget): List<List<String>> {
        val order = (keys - name).toMutableList().apply { add(target.index, name) }
        val trays = checkNotNull(traysAfter(this, order, name, target.tray)) { "$target doesn't fit $this" }
        return List(trays.last() + 1) { tray -> order.filterIndexed { index, _ -> trays[index] == tray } }
    }

    private val a = listOf("40a", "40b", "40c", "40d")
    private val b = listOf("40e", "40f", "40g", "40h")

    @Test
    fun aThingGoesIntoTheGapOfItsTray() {
        val wheel = wheel(a.take(2), b.take(1))
        assertEquals(listOf(listOf("40a", "40x", "40b"), listOf("40e")), wheel.put("40x", tray = 0, index = 1))
        // The end of a tray and the start of the next one are the same position in the list.
        assertEquals(listOf(listOf("40a", "40b", "40x"), listOf("40e")), wheel.put("40x", tray = 0, index = 2))
        assertEquals(listOf(listOf("40a", "40b"), listOf("40x", "40e")), wheel.put("40x", tray = 1, index = 2))
    }

    @Test
    fun theLastThingOfAFullTrayCrossesToTheNextOne() {
        assertEquals(listOf(listOf("40a", "40x", "40b", "40c"), listOf("40d", "40e")), wheel(a, b.take(1)).put("40x", tray = 0, index = 1))
        // At the end of the full tray, the new thing is the last one.
        assertEquals(listOf(a, listOf("40x", "40e")), wheel(a, b.take(1)).put("40x", tray = 0, index = 4))
        // The tray after the last one is new.
        assertEquals(listOf(listOf("40x", "40a", "40b", "40c"), listOf("40d")), wheel(a).put("40x", tray = 0, index = 0))
    }

    @Test
    fun onlyOneThingMovesWhenTheNextTrayIsFullToo() {
        val target = WishlistTrays(wheel(a, b), face("40x"), trayMm, ::face).targetAt(0, 0)
        assertEquals(ItemTarget(ItemPlace.Cart, 0, tray = ItemTray(0, opened = 1, crossingItemIds = listOf("40d"))), target)
        assertEquals(listOf(listOf("40x", "40a", "40b", "40c"), listOf("40d"), b), wheel(a, b).after("40x", target))
        assertEquals(listOf(a, listOf("40x"), b), wheel(a, b).put("40x", tray = 0, index = 4))
    }

    @Test
    fun aThickThingMovesAsFewThingsAsPossible() {
        assertEquals(listOf(listOf("75x", "40a", "40b"), listOf("40c", "40d")), wheel(a).put("75x", tray = 0, index = 0))
    }

    @Test
    fun aThingThatMovesOnItsOwnTrayMovesNothingElse() {
        assertEquals(listOf(listOf("40d", "40a", "40b", "40c"), b), wheel(a, b).put("40d", tray = 0, index = 0))
    }

    @Test
    fun emptyTraysStayBetweenOthers() {
        assertEquals(listOf(a, emptyList(), b.take(3) + "40x"), wheel(a, listOf("40x"), b.take(3)).put("40x", tray = 2, index = 7))
        assertEquals(listOf(a, listOf("40x"), b), wheel(a, listOf("40x"), b).put("40x", tray = 1, index = 4))
        // The only thing of the wheel can go back to its own tray.
        assertEquals(listOf(emptyList(), emptyList(), listOf("40x")), wheel(emptyList(), emptyList(), listOf("40x")).put("40x", tray = 2, index = 0))
    }

    @Test
    fun anEmptyTrayAfterTheLastOneIsTheNextOne() {
        assertEquals(listOf(a.take(1), listOf("40x")), wheel(a.take(1)).put("40x", tray = 5, index = 1))
        assertEquals(listOf(listOf("40x")), wheel().put("40x", tray = 2, index = 0))
    }

    @Test
    fun aNewThingComesToTheEnd() {
        fun end(vararg trays: List<String>) = wheel(*trays).let { it.after("40x", WishlistTrays(it, face("40x"), trayMm, ::face).targetAtEnd()) }
        assertEquals(listOf(listOf("40x")), end())
        assertEquals(listOf(a.take(3) + "40x"), end(a.take(3)))
        assertEquals(listOf(a, listOf("40x")), end(a))
    }

    @Test
    fun refusesATrayThatDoesNotFit() {
        val wheel = wheel(a.take(2), b.take(1))
        val order = listOf("40x", "40a", "40b", "40e")
        assertNull(traysAfter(wheel, order, "40x", ItemTray(1)))
        assertNull(traysAfter(wheel, order, "40x", ItemTray(3)))
        for (crossing in listOf(listOf("40a"), listOf("40e"), listOf("40b", "40a"), listOf("unknown"))) {
            assertNull(traysAfter(wheel, order, "40x", ItemTray(0, crossingItemIds = crossing)))
        }
        assertEquals(listOf(0, 0, 0, 1), traysAfter(wheel, order, "40x", tray = null))
    }
}
