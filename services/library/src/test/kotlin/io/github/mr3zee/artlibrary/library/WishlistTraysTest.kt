package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.RefusalReason
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import org.junit.jupiter.api.AfterAll

/** Each item of the wishlist stays on its tray until the user moves it (P-235). */
class WishlistTraysTest {
    companion object {
        private val server = TestServer()
        private val accounts = AtomicInteger()

        @AfterAll
        @JvmStatic
        fun stop() = server.close()
    }

    private lateinit var calls: AccountCalls
    private lateinit var client: ClientLibrary

    private suspend fun newAccount() = AccountCalls(server.library, server.register("wisher${accounts.incrementAndGet()}").account.id)

    /** At the end, the state from the changes is the stored state. So a call that failed changed nothing. */
    private fun test(block: suspend () -> Unit) = runBlocking {
        calls = newAccount()
        client = ClientLibrary(calls.get())
        block()
        assertEquals(ClientLibrary(calls.get()), client)
    }

    private suspend fun AccountCalls.wish(tray: Int): String = addItem(CART, Int.MAX_VALUE, tray = tray(tray)).itemId

    /** Adds items at the end of the wishlist, one for each tray number. */
    private suspend fun wishes(vararg trays: Int): List<String> = trays.map { calls.wish(it) }.also { client = ClientLibrary(calls.get()) }

    private suspend fun onShelf() = shelf(calls.get().shelves.single().id)

    private fun assertTrays(vararg expected: Pair<String, Int>) = assertEquals(expected.toList(), client.cart.zip(client.trays))

    private suspend fun changedElsewhere(call: suspend () -> Unit) = assertRefusal(GrpcStatusCode.ABORTED, RefusalReason.WISHLIST_CHANGED, call)

    private suspend fun wrongTray(call: suspend () -> Unit) = assertRefusal(GrpcStatusCode.INVALID_ARGUMENT, RefusalReason.WRONG_TRAY, call)

    @Test
    fun theOtherItemsStayWhenOneLeaves() = test {
        val (a, b, c, d) = wishes(0, 0, 1, 2)
        client = client.with(calls.moveItem(a, onShelf(), 0))
        assertTrays(b to 0, c to 1, d to 2)
        // The tray in the middle is empty now, and it stays.
        client = client.with(calls.putInCrate(c))
        assertTrays(b to 0, d to 2)
        client = client.with(calls.removeItem(b))
        assertTrays(d to 2)
    }

    @Test
    fun anItemComesToTheTrayOfTheTarget() = test {
        val (a, b) = wishes(0, 1)
        val c = calls.addItem(CART, 1, tray = tray(0)).also { client = client.with(it.change) }.itemId
        assertTrays(a to 0, c to 0, b to 1)
        // The same position in the list is the start of the next tray too.
        client = client.with(calls.moveItem(c, CART, 1, tray = tray(1)))
        assertTrays(a to 0, c to 1, b to 1)
    }

    @Test
    fun withoutATrayTheItemGoesToItsNeighbor() = test {
        val (a, b) = wishes(0, 1)
        val c = calls.addItem(CART, Int.MAX_VALUE).also { client = client.with(it.change) }.itemId
        val d = calls.addItem(CART, 0).also { client = client.with(it.change) }.itemId
        assertTrays(d to 0, a to 0, b to 1, c to 1)
    }

    @Test
    fun theLastItemsOfAFullTrayCross() = test {
        val (a, b, c, d) = wishes(0, 0, 0, 1)
        val e = calls.addItem(CART, 1, tray = tray(0, crossing = listOf(b, c))).also { client = client.with(it.change) }.itemId
        assertTrays(a to 0, e to 0, b to 1, c to 1, d to 1)
    }

    @Test
    fun aNewTrayTakesTheCrossingItems() = test {
        val (a, b, c, d) = wishes(0, 0, 1, 2)
        val e = calls.addItem(CART, 0, tray = tray(0, opened = 1, crossing = listOf(b))).also { client = client.with(it.change) }.itemId
        assertTrays(e to 0, a to 0, b to 1, c to 2, d to 3)
        // The item itself can be the one that needs a new tray.
        val f = calls.addItem(CART, 2, tray = tray(1, opened = 1)).also { client = client.with(it.change) }.itemId
        assertTrays(e to 0, a to 0, f to 1, b to 2, c to 3, d to 4)
    }

    @Test
    fun onlyTheLastItemsOfTheTrayCross() = test {
        val (a, b, c, d) = wishes(0, 0, 0, 1)
        val shelved = calls.addItem(onShelf(), 0).also { client = client.with(it.change) }.itemId
        val refused = listOf(listOf(a), listOf(b), listOf(c, b), listOf(b, b), listOf(d), listOf(c, d), listOf(shelved), listOf(Uuid.random().toString()), listOf("x"))
        for (crossing in refused) changedElsewhere { calls.addItem(CART, 0, tray = tray(0, crossing = crossing)) }
        // An item doesn't cross because of itself.
        changedElsewhere { calls.moveItem(c, CART, 0, tray = tray(0, crossing = listOf(c))) }
    }

    /** The answer is the same as for an ID that nobody has. Nothing changes in either library. */
    @Test
    fun anItemOfAnotherAccountNeverCrosses() = test {
        val (own, ownLast) = wishes(0, 0)
        val other = newAccount()
        val foreign = other.wish(0)
        val before = ClientLibrary(other.get())
        for (crossing in listOf(listOf(foreign), listOf(ownLast, foreign), listOf(foreign, ownLast))) {
            changedElsewhere { calls.addItem(CART, 0, tray = tray(0, crossing = crossing)) }
            changedElsewhere { calls.moveItem(own, CART, 0, tray = tray(0, crossing = crossing)) }
        }
        assertEquals(before, ClientLibrary(other.get()))
        assertTrays(own to 0, ownLast to 0)
    }

    @Test
    fun rejectsATrayThatDoesNotFit() = test {
        val (a, _, c) = wishes(0, 1, 2)
        // The numbers would go down in the list.
        changedElsewhere { calls.moveItem(a, CART, 2, tray = tray(0)) }
        changedElsewhere { calls.moveItem(c, CART, 0, tray = tray(2)) }
        // There is at most one new tray at the end.
        changedElsewhere { calls.addItem(CART, Int.MAX_VALUE, tray = tray(4)) }
        changedElsewhere { calls.addItem(CART, Int.MAX_VALUE, tray = tray(Int.MAX_VALUE)) }
    }

    @Test
    fun rejectsAnInvalidTray() = test {
        val (a) = wishes(0)
        val shelf = onShelf()
        wrongTray { calls.addItem(shelf, 0, tray = tray(0)) }
        wrongTray { calls.moveItem(a, shelf, 0, tray = tray(0)) }
        assertRefusal(GrpcStatusCode.INVALID_ARGUMENT, RefusalReason.OUT_OF_RANGE) { calls.moveItem(a, CART, 0, tray = tray(-1)) }
        // Only the tray of the item is new, or the one of the items that cross.
        for (opened in listOf(-1, 1, 2)) wrongTray { calls.addItem(CART, 0, tray = tray(0, opened = opened)) }
        wrongTray { calls.addItem(CART, 0, tray = tray(0, opened = 2, crossing = listOf(a))) }
    }
}
