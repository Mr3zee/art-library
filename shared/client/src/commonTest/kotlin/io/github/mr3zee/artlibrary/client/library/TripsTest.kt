package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.domain.BookLook
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** The loads of the porter's trolley. */
class TripsTest {
    private val shape = TrolleyShape()

    private fun books(count: Int, thicknessMm: Int) = List(count) { number ->
        val look = BookLook.of(thicknessMm = thicknessMm, pageCount = null, heightMm = 200, dominantColors = emptyList(), seed = "$number")
        BookFace("$number", edition = null, look = look, ribbon = null, format = null, reads = emptyList())
    }

    /** Each book has its place, in the order of the list, and each bundle fits its space. */
    private fun plan(books: List<BookFace>): List<Trip> = planTrips(books, shape).also { trips ->
        assertEquals(books.map { it.itemId }, trips.flatMap { trip -> trip.books.map { it.itemId } })
        for (trip in trips) {
            assertTrue(trip.bundles.size in 1..shape.spacesMm.size)
            trip.bundles.forEachIndexed { space, bundle ->
                assertTrue(bundle.size in 1..shape.bundleSize)
                assertTrue(bundle.size == 1 || bundle.sumOf { it.folded.widthMm(ItemPosition.STANDING) } + shape.airMm <= shape.spacesMm[space])
            }
        }
    }

    @Test
    fun fourteenBooksAreOneTrip() {
        val trips = mapOf(0 to 0, 1 to 1, 7 to 1, 8 to 1, 14 to 1, 15 to 2, 200 to 15, 2_000 to 143)
        assertEquals(trips, trips.mapValues { (count, _) -> plan(books(count, 20)).size })
        assertEquals(listOf(7, 7), plan(books(14, 20)).single().bundles.map { it.size })
    }

    @Test
    fun thickBooksNeedMoreTrips() {
        val thickest = BookLook.THICKNESS_MM.last
        assertEquals(listOf(listOf(2, 2), listOf(1)), plan(books(5, thickest)).map { trip -> trip.bundles.map { it.size } })
        // The number of the thinnest books in a bundle has the same limit.
        assertEquals(listOf(7, 7), plan(books(14, BookLook.THICKNESS_MM.first)).single().bundles.map { it.size })
    }

    @Test
    fun theAirBetweenTheBooksHasSpaceToo() {
        val shape = TrolleyShape(spacesMm = listOf(100, 100))
        assertEquals(listOf(2), planTrips(books(2, 49), shape).single().bundles.map { it.size })
        assertEquals(listOf(1, 1), planTrips(books(2, 50), shape).single().bundles.map { it.size })
    }

    @Test
    fun aBookThatIsWiderThanASpaceIsAlone() {
        val narrow = TrolleyShape(spacesMm = listOf(30, 30))
        assertEquals(listOf(2, 1), planTrips(books(3, 60), narrow).map { it.bundles.size })
    }
}
