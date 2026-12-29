package io.github.mr3zee.artlibrary.client.js

import io.github.mr3zee.artlibrary.client.js.library.DeliveryView
import io.github.mr3zee.artlibrary.client.js.library.createJsDeliveryViewModel
import io.github.mr3zee.artlibrary.client.js.library.getCartRowId
import io.github.mr3zee.artlibrary.client.js.library.getCrateRowId
import io.github.mr3zee.artlibrary.client.js.library.getTrolleyShape
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.test.runTest

/** The objects of the waiting lists that the web app gets, from the functions that it calls. */
class DeliveryExportsTest {
    private val gateway = createInMemoryGateway()
    private val model = createJsDeliveryViewModel(gateway)

    private suspend fun waitFor(condition: (DeliveryView) -> Boolean) = CompletableDeferred<Unit>().let { found ->
        val stop = model.subscribe { if (condition(model.getSnapshot())) found.complete(Unit) }
        if (!condition(model.getSnapshot())) found.await()
        stop()
        model.getSnapshot()
    }

    @Test
    fun aListGetsItsPlaces() = runTest {
        gateway.library.load()
        val stop = model.subscribe {}
        model.order("9780142410370\n9780141182803\n9780141439846\n9780306406157")
        val view = waitFor { it.card != null && !it.isChanging }
        assertSame(view, model.getSnapshot())
        assertEquals(listOf(3, 1, 1), view.card!!.run { listOf(books, linesWithoutBook, lists) })
        val slip = view.slip!!
        assertEquals(listOf("9780306406157" to "NOT_FOUND"), slip.linesWithoutBook.map { it.text to it.state })
        val (first, second, third) = slip.trips.single().bundles.single()
        assertEquals("Matilda", first.title)

        model.open()
        val opened = waitFor { it.isUnpacking }
        assertSame(slip, opened.slip)
        val shelf = gateway.library.state.value.library!!.shelves.first().id
        model.take(first.itemId, shelf, 0)
        val rest = waitFor { it.card?.books == 2 && !it.isChanging }.slip!!
        assertSame(second, rest.trips.single().bundles.single().first())
        model.take(second.itemId, getCartRowId())
        waitFor { it.card?.books == 1 && !it.isChanging }
        model.take(third.itemId, getCrateRowId())
        // P-281: the line without a book keeps the card.
        assertEquals(1, waitFor { it.card?.books == 0 && !it.isChanging }.card!!.linesWithoutBook)
        model.drop(arrayOf(slip.linesWithoutBook.single().lineId))
        assertNull(waitFor { it.card == null && !it.isChanging }.slip)

        val library = gateway.library.state.value.library!!
        assertEquals(1, library.crate.size)
        val placed = library.shelves.first().itemIds.first()
        assertNotNull(library.items.find { it.id == placed })
        stop()
        model.close()
    }

    @Test
    fun allBooksComeBack() = runTest {
        gateway.library.load()
        val stop = model.subscribe {}
        model.order("9780142410370")
        waitFor { it.card != null && !it.isChanging }
        model.open()
        model.takeAllToWishlist()
        assertNull(waitFor { it.slip?.canBringBack == 1 && !it.isChanging }.card)
        model.bringBack()
        assertEquals(1, waitFor { it.card != null && !it.isChanging }.card!!.books)
        stop()
        model.close()
    }

    @Test
    fun theDeckHasTwoSpaces() {
        val shape = getTrolleyShape()
        assertEquals(listOf(178, 206) to 7, shape.spacesMm.toList() to shape.bundleSize)
    }
}
