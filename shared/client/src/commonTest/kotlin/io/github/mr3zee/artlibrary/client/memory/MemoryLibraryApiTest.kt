package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.Wings
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.suite.CardApiSuite
import io.github.mr3zee.artlibrary.client.suite.LibraryApiSuite
import io.github.mr3zee.artlibrary.client.suite.WingsApiSuite
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import kotlinx.coroutines.test.runTest

class MemoryCardApiTest : CardApiSuite() {
    override fun newGateway(mode: RegistrationMode) = newGateway(Wing.entries.toSet())
    override fun newGateway(wings: Set<Wing>) = InMemoryGateway(MemorySeed.EMPTY, clock = clock, openWings = wings)
    override fun run(test: suspend () -> Unit) = runTest { test() }
}

class MemoryWingsApiTest : WingsApiSuite() {
    override fun newGateway(mode: RegistrationMode) = newGateway(Wing.entries.toSet())
    override fun newGateway(wings: Set<Wing>) = InMemoryGateway(MemorySeed.EMPTY, clock = clock, openWings = wings)
    override fun run(test: suspend () -> Unit) = runTest { test() }

    /** The account opened each wing of the instance. The items are only for the development and the tests of a room. */
    @Test
    fun demoHasFilmsAndGames() = runTest {
        val demo = InMemoryGateway(openWings = Wing.entries.toSet())
        assertEquals(Wings(Wing.entries, emptyList()), demo.wings.getWings())
        assertEquals(InMemoryGateway().library.getLibrary(), demo.library.getLibrary())
        for ((wing, kinds) in mapOf(Wing.VIDEO to setOf(ItemKind.FILM, ItemKind.SERIES), Wing.GAMES to setOf(ItemKind.GAME))) {
            val library = demo.library(wing).getLibrary()
            assertEquals(kinds, library.items.map { it.kind }.toSet())
            assertEquals(library.items.map { it.id }.toSet(), (library.shelves.flatMap { it.itemIds } + library.cart).toSet())
            assertEquals(library.items.map { it.recordId }.toSet(), library.records.map { it.id }.toSet())
        }
    }

    @Test
    fun demoReaderWithOneRoomCanOpenTheOtherOne() = runTest {
        val demo = InMemoryGateway(openWings = setOf(Wing.BOOKS, Wing.VIDEO))
        demo.keepOpened(setOf(Wing.BOOKS))
        assertEquals(Wings(listOf(Wing.BOOKS), listOf(Wing.VIDEO)), demo.wings.getWings())
        assertEquals(Wings(listOf(Wing.BOOKS, Wing.VIDEO), emptyList()), demo.wings.openWing(Wing.VIDEO))
    }
}

/** The second wing. */
class MemoryFilmsApiTest : LibraryApiSuite(Wing.VIDEO) {
    override fun newGateway(mode: RegistrationMode) =
        InMemoryGateway(MemorySeed.EMPTY, registrationMode = mode, clock = clock, openWings = Wing.entries.toSet())

    override fun run(test: suspend () -> Unit) = runTest { test() }
}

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
    fun aRefusedRoomStaysClosedAndARefusedSignOutKeepsTheSession() = runTest {
        val gateway = InMemoryGateway(openWings = setOf(Wing.BOOKS, Wing.VIDEO)).apply { keepOpened(setOf(Wing.BOOKS)) }
        val before = gateway.wings.getWings()
        val closed = before.openable.first()
        gateway.failNextChange()
        assertEquals(503, assertFailsWith<GatewayException> { gateway.wings.openWing(closed) }.status)
        assertEquals(before, gateway.wings.getWings())
        gateway.failNextChange()
        assertEquals(503, assertFailsWith<GatewayException> { gateway.auth.logout() }.status)
        assertEquals(before, gateway.wings.getWings())
        assertEquals(before.opened + closed, gateway.wings.openWing(closed).opened)
        gateway.auth.logout()
        assertEquals(401, assertFailsWith<GatewayException> { gateway.wings.getWings() }.status)
    }

    /** The server has the same limit. The room refuses a book much earlier. */
    @Test
    fun theCrateHasALimit() = runTest {
        val gateway = InMemoryGateway()
        val shelf = ItemPlace.OnShelf(gateway.library.getLibrary().shelves.first().id)
        suspend fun crateIds() = gateway.library.getLibrary().crate.map { it.item.id }
        while (crateIds().size < LibraryLimits.MAX_CRATE_ITEMS) {
            val edition = gateway.books.createManual(ManualBookRequest("T"))
            gateway.library.putInCrate(gateway.library.addItem(edition.id, ItemTarget(shelf, 0)).itemId, crateIds())
        }
        val before = gateway.library.getLibrary()
        val failure = assertFailsWith<GatewayException> { gateway.library.putInCrate(before.items.first().id, crateIds()) }
        assertEquals(429 to ApiErrorCode.CRATE_FULL, failure.status to failure.error?.code)
        assertEquals(before, gateway.library.getLibrary())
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
        assertEquals(demo.items.map { it.recordId }.toSet(), demo.editions.map { it.id }.toSet())
        assertEquals(demo, InMemoryGateway().library.getLibrary())
    }
}
