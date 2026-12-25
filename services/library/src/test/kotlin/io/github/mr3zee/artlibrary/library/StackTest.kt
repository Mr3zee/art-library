package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.library.v1.Item
import io.github.mr3zee.artlibrary.library.v1.LibraryChange
import io.github.mr3zee.artlibrary.library.v1.Place
import io.github.mr3zee.artlibrary.library.v1.Pose
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import org.junit.jupiter.api.AfterAll

/** Items that stand or lie in a stack (P-140). */
class StackTest {
    companion object {
        private val server = TestServer()
        private val accounts = AtomicInteger()

        @AfterAll
        @JvmStatic
        fun stop() = server.close()
    }

    private lateinit var calls: AccountCalls
    private lateinit var client: ClientLibrary
    private lateinit var first: String

    /** At the end, the state from the changes is the stored state. So a call that failed changed nothing. */
    private fun test(block: suspend () -> Unit) = runBlocking {
        calls = AccountCalls(server.library, server.register("stack${accounts.incrementAndGet()}").account.id)
        client = ClientLibrary(calls.get())
        first = client.shelves.single().id
        block()
        assertEquals(ClientLibrary(calls.get()), client)
    }

    private fun LibraryChange.applied(): LibraryChange = also { client = client.with(it) }
    private suspend fun add(index: Int, pose: Pose? = null, place: Place = shelf(first)): String =
        calls.addItem(place, index, pose = pose).also { it.change.applied() }.itemId

    private suspend fun move(item: String, index: Int, pose: Pose? = null, place: Place = shelf(first)) =
        calls.moveItem(item, place, index, pose).applied()

    private fun Item.stack() = if (presence.hasStackId) stackId else null
    private fun stackOf(item: String) = (client.items[item] ?: client.crate.single { it.item.id == item }.item).stack()

    /** The runs of the shelf: 1 for a standing item, and the size of each stack. */
    private fun runs(shelf: String = first): List<Int> {
        val stacks = client.shelves.single { it.id == shelf }.itemIds.map(::stackOf)
        return buildList {
            for ((index, stack) in stacks.withIndex()) if (stack != null && index > 0 && stacks[index - 1] == stack) add(removeLast() + 1) else add(1)
        }
    }

    private suspend fun stack(size: Int): List<String> {
        val items = mutableListOf(add(Int.MAX_VALUE, NEW_STACK))
        repeat(size - 1) { items += add(Int.MAX_VALUE, onStackOf(items.last())) }
        return items
    }

    @Test
    fun aNewItemStands() = test {
        assertEquals(null, stackOf(add(0)))
        assertEquals(null, stackOf(add(0, STANDING)))
    }

    @Test
    fun twoStacksBesideEachOtherStayTwo() = test {
        val lower = stack(3)
        val upper = stack(2)
        assertEquals(listOf(3, 2), runs())
        assertNotEquals(stackOf(lower[0]), stackOf(upper[0]))
        // An item that leaves a stack pulls nothing from the next one.
        calls.putInCrate(lower[1]).applied()
        calls.emptyCrate(listOf(lower[1])).applied()
        assertEquals(listOf(2, 2), runs())
    }

    @Test
    fun anItemGoesOnlyIntoAStackBesideItsPlace() = test {
        val stack = stack(2)
        val standing = add(Int.MAX_VALUE)
        val last = add(Int.MAX_VALUE)
        val unknown = "00000000-0000-4000-8000-000000000000"
        for ((item, index, other) in listOf(
            Triple(last, 3, stack[0]), Triple(last, 3, standing), Triple(last, 0, unknown), Triple(last, 0, last), Triple(last, 0, "x"),
        )) {
            assertStatus(GrpcStatusCode.FAILED_PRECONDITION) { calls.moveItem(item, shelf(first), index, onStackOf(other)) }
        }
        move(last, 2, onStackOf(stack[1]))
        assertEquals(listOf(3, 1), runs())
        move(standing, 0, onStackOf(stack[0]))
        assertEquals(listOf(4), runs())
        move(standing, 0, STANDING)
        assertEquals(listOf(1, 3), runs())
    }

    @Test
    fun onlyAnItemOnAShelfGetsAPose() = test {
        val item = add(0)
        for (pose in listOf(STANDING, NEW_STACK, Pose {})) {
            assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { calls.moveItem(item, CART, 0, pose) }
            assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { calls.addItem(CART, 0, pose = pose) }
        }
    }

    @Test
    fun aStackSurvivesAMoveToAnotherShelf() = test {
        val second = calls.createShelf("Second", 1).also { it.change.applied() }.shelfId
        val stack = stack(3)
        for ((index, item) in stack.withIndex()) move(item, index, place = shelf(second))
        assertEquals(listOf(3), runs(second))
    }

    @Test
    fun aStackSurvivesTheCrateAndTheCart() = test {
        val stack = stack(3)
        calls.putInCrate(stack[1]).applied()
        assertEquals(listOf(2), runs())
        val from = client.crate.single().from
        move(stack[1], from.index, place = from.place)
        assertEquals(listOf(3), runs())
        move(stack[2], 0, place = CART)
        move(stack[2], 2)
        assertEquals(listOf(3), runs())
    }

    @Test
    fun aStackSurvivesARemovedShelfThatComesBack() = test {
        val second = calls.createShelf("Second", 1).also { it.change.applied() }.shelfId
        stack(3)
        add(0)
        calls.deleteShelf(first, second).applied()
        assertEquals(listOf(1, 3), runs(second))
        val old = client.oldShelves.single().id
        calls.restoreShelf(old).applied()
        assertEquals(listOf(1, 3), runs(old))
    }

    @Test
    fun aStackSurvivesATidyUpAndItsWayBack() = test {
        val stack = stack(3)
        val standing = add(3)
        val before = client.shelves
        calls.reorderShelf(first, listOf(stack[2], stack[0], standing, stack[1])).applied()
        assertEquals(listOf(2, 1, 1), runs())
        calls.restoreOrder(first).applied()
        assertEquals(listOf(3, 1), runs())
        assertEquals(before, client.shelves)
    }
}
