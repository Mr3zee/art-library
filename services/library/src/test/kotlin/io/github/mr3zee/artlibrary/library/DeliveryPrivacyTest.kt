package io.github.mr3zee.artlibrary.library

import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import org.junit.jupiter.api.AfterAll

/** A delivery is private to its account: no other account of the instance can read or change it, and no friend can learn that something waits. */
class DeliveryPrivacyTest {
    companion object {
        private const val MARKER = "Canarydelivery"
        private val server = TestServer()
        private val accounts = AtomicInteger()

        @AfterAll
        @JvmStatic
        fun stop() = server.close()
    }

    private class Owner(val calls: AccountCalls, val sharing: SharingCalls)

    private suspend fun newOwner(): Owner {
        val account = server.register("owner${accounts.incrementAndGet()}").account.id
        return Owner(AccountCalls(server.library, account), SharingCalls(server.sharing, account)).also { it.sharing.confirm() }
    }

    /** Another account gets the same answer as for a delivery that doesn't exist, from each call, and the delivery stays as it is. */
    @Test
    fun anotherAccountCannotTellADeliveryFromAnUnknownOne(): Unit = runBlocking {
        val (ann, bob) = newOwner() to newOwner()
        val created = ann.calls.createDelivery(listOf("$MARKER 1", "$MARKER 2"))
        val lines = created.change.deliveries.single().lines
        ann.calls.settle(created.deliveryId, *lines.map { found(it) }.toTypedArray())
        ann.calls.take(created.deliveryId, listOf(lines[0].id), CART, canComeBack = true)
        val before = ann.calls.get()

        val calls = listOf<suspend (String) -> Unit>(
            { bob.calls.settle(it, correction(lines[1], "x")) },
            { bob.calls.settle(it, found(lines[1])) },
            { bob.calls.stopDelivery(it) },
            { bob.calls.postponeDelivery(it) },
            { bob.calls.take(it, listOf(lines[1].id), CART) },
            { bob.calls.take(it, listOf(lines[1].id), CRATE) },
            { bob.calls.bringBackDelivery(it) },
            { bob.calls.finishDelivery(it) },
            { bob.calls.drop(it, listOf(lines[1].id)) },
        )
        for ((index, call) in calls.withIndex()) {
            val answers = listOf(created.deliveryId, Uuid.random().toString(), "no ID").map { id -> assertStatus(GrpcStatusCode.NOT_FOUND) { call(id) } }
            assertEquals(1, answers.distinct().size, "$index: $answers")
        }
        assertEquals(before, ann.calls.get())
        assertEquals(emptyList(), bob.calls.get().deliveries)
    }

    /** The own delivery of the other account opens no way to the lines of the first one, and the same key names two deliveries. */
    @Test
    fun theLinesAndTheKeyOfAnotherAccountAreUnknownToo(): Unit = runBlocking {
        val (ann, bob) = newOwner() to newOwner()
        val anns = ann.calls.createDelivery(listOf(MARKER), "key")
        val bobs = bob.calls.createDelivery(listOf("mine"), "key")
        assertNotEquals(anns.deliveryId, bobs.deliveryId)
        assertFalse(MARKER in "${bobs.change.deliveries}")
        val line = anns.change.deliveries.single().lines.single()
        ann.calls.settle(anns.deliveryId, found(line))
        val before = ann.calls.get()
        bob.calls.settle(bobs.deliveryId, found(line))
        bob.calls.stopDelivery(bobs.deliveryId)
        for (id in listOf(line.id, Uuid.random().toString())) {
            assertStatus(GrpcStatusCode.ABORTED) { bob.calls.settle(bobs.deliveryId, correction(line, "x")) }
            assertStatus(GrpcStatusCode.ABORTED) { bob.calls.take(bobs.deliveryId, listOf(id), CART) }
            assertStatus(GrpcStatusCode.ABORTED) { bob.calls.drop(bobs.deliveryId, listOf(id)) }
        }
        // An item of one account never ends the wait of another one.
        bob.calls.addItem(CART, 0, ann.calls.get().deliveries.single().lines.single().recordId)
        assertEquals(before, ann.calls.get())
    }

    /**
     * The answers for a friend are the same bytes before and after each step of a delivery, and the sharing counter stays: a new counter costs
     * `federation` a comparison, which a friend can notice.
     */
    @Test
    fun noFriendLearnsThatSomethingWaits(): Unit = runBlocking {
        val owner = newOwner()
        val calls = owner.calls
        calls.addItem(shelf(calls.get().shelves.single().id), 0)
        calls.addItem(CART, 0)
        suspend fun answers() = ALL_SWITCHES.map { owner.sharing.setSwitches(it); owner.sharing.answers() }
        val before = answers()
        val counter = owner.sharing.counter()
        suspend fun private(name: String, step: suspend () -> Unit) {
            step()
            assertEquals(counter, owner.sharing.counter(), name)
        }
        lateinit var id: String
        private("create") { calls.createDelivery(List(5) { "$MARKER $it" }).also { id = it.deliveryId } }
        val lines = calls.get().deliveries.single().lines
        private("result") { calls.settle(id, found(lines[0]), found(lines[1]), notFound(lines[2])) }
        private("correction") { calls.settle(id, correction(lines[2], "$MARKER new")) }
        private("stop") { calls.stopDelivery(id) }
        private("later") { calls.postponeDelivery(id) }
        private("drop") { calls.drop(id, listOf(lines[4].id)) }
        private("into the crate") { calls.take(id, listOf(lines[0].id), CRATE) }
        private("finish") { calls.finishDelivery(id) }

        assertEquals(before, answers())
        val marker = MARKER.encodeToByteArray().toHexString()
        assertFalse(before.flatten().any { marker in it.toByteArray().toHexString() })
        assertEquals(3, calls.get().deliveries.single().lines.size)
    }

    /** Only the place is visible, as for each other new book. When the book goes back, the friend sees the library of before. */
    @Test
    fun aFriendSeesABookOnlyWhileItHasAPlace(): Unit = runBlocking {
        val owner = newOwner()
        val created = owner.calls.createDelivery(listOf(MARKER))
        val line = created.change.deliveries.single().lines.single()
        val record = Uuid.random().toString()
        owner.calls.settle(created.deliveryId, found(line, record))
        val before = owner.sharing.answers()
        val counter = owner.sharing.counter()

        owner.calls.take(created.deliveryId, listOf(line.id), CART, canComeBack = true)
        assertEquals(counter + 1, owner.sharing.counter())
        val item = owner.calls.get().items.single().id
        assertEquals(record, owner.sharing.record(item))
        owner.calls.bringBackDelivery(created.deliveryId)
        assertEquals(counter + 2, owner.sharing.counter())
        assertEquals(before, owner.sharing.answers())
        assertStatus(GrpcStatusCode.NOT_FOUND) { owner.sharing.record(item) }
    }
}
