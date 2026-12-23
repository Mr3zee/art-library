package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.suite.LibraryApiSuite
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class MemoryLibraryApiTest : LibraryApiSuite() {
    override fun newGateway(mode: RegistrationMode) =
        InMemoryGateway(MemorySeed.EMPTY, registrationMode = mode, clock = clock)

    override fun run(test: suspend () -> Unit) = runTest { test() }

    @Test
    fun oneChangeFailsAndChangesNothing() = runTest {
        val gateway = InMemoryGateway()
        val before = gateway.library.getLibrary()
        gateway.failNextChange()
        assertEquals(503, assertFailsWith<GatewayException> { gateway.library.createShelf("Poetry", 0) }.status)
        assertEquals(before, gateway.library.getLibrary())
        gateway.library.createShelf("Poetry", 0)
        assertEquals(4, gateway.library.getLibrary().shelves.size)
    }

    @Test
    fun demoLibraryIsConsistent() = runTest {
        val cart = ItemPlace.Cart
        val demo = InMemoryGateway().library.getLibrary()
        assertEquals(40, demo.items.size)
        assertEquals(3, demo.shelves.size)
        assertEquals(6, demo.cart.size)
        assertEquals(1, demo.customStatuses.size)
        val itemsById = demo.items.associateBy { it.id }
        for (shelf in demo.shelves) for (id in shelf.itemIds) {
            assertEquals(ItemPlace.OnShelf(shelf.id), itemsById.getValue(id).place)
        }
        for (id in demo.cart) assertEquals(cart, itemsById.getValue(id).place)
        assertEquals(demo.items.size, demo.shelves.sumOf { it.itemIds.size } + demo.cart.size)
        for (item in demo.items) {
            assertEquals(item.place == cart, item.status == null)
            assertEquals(item.reads.sortedByDescending { it.date }, item.reads)
        }
        assertTrue(demo.items.any { it.status is StatusRef.Custom })
        assertEquals(demo.items.map { it.editionId }.toSet(), demo.editions.map { it.id }.toSet())
        assertEquals(demo, InMemoryGateway().library.getLibrary())
    }
}
