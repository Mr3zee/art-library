package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.refusal
import io.github.mr3zee.artlibrary.domain.Wing as DomainWing
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.DeleteAccountRequest
import io.github.mr3zee.artlibrary.library.v1.Delivery
import io.github.mr3zee.artlibrary.library.v1.DeliveryLine
import io.github.mr3zee.artlibrary.library.v1.DeliveryLineState
import io.github.mr3zee.artlibrary.library.v1.FindUsedRecordsRequest
import io.github.mr3zee.artlibrary.library.v1.ItemKind
import io.github.mr3zee.artlibrary.library.v1.LibraryChange
import io.github.mr3zee.artlibrary.library.v1.Place
import io.github.mr3zee.artlibrary.library.v1.SetAccountOffRequest
import io.github.mr3zee.artlibrary.library.v1.TakeFromDeliveryResponse
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import java.sql.SQLException
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import org.junit.jupiter.api.AfterAll

/** The lists of new books that wait until the reader gives each book its place. `DeliveryPrivacyTest` has what nobody else may learn. */
class DeliveriesTest {
    companion object {
        private val server = TestServer(instanceWings = DomainWing.entries.toSet())
        private val accounts = AtomicInteger()

        @AfterAll
        @JvmStatic
        fun stop() = server.close()
    }

    private lateinit var account: String
    private lateinit var calls: AccountCalls
    private lateinit var client: ClientLibrary
    private lateinit var shelf: String

    private suspend fun newAccount(): String = server.register("delivery${accounts.incrementAndGet()}").account.id

    /** At the end, the state from the changes is the stored state. So a call that failed changed nothing. */
    private fun test(block: suspend () -> Unit) = runBlocking {
        account = newAccount()
        calls = AccountCalls(server.library, account)
        client = ClientLibrary(calls.get())
        shelf = client.shelves.single().id
        block()
        assertEquals(ClientLibrary(calls.get()), client)
    }

    private fun LibraryChange.applied(): LibraryChange = also { client = client.with(it) }
    private fun TakeFromDeliveryResponse.applied(): TakeFromDeliveryResponse = also { it.change.applied() }

    private suspend fun create(vararg texts: String): Delivery = calls.createDelivery(texts.toList()).also { it.change.applied() }.let { delivery(it.deliveryId) }

    /** A delivery with found books that is ready. */
    private suspend fun ready(count: Int): Delivery {
        val delivery = create(*Array(count) { "book $it" })
        calls.settle(delivery.id, *delivery.lines.map { found(it) }.toTypedArray()).applied()
        return delivery(delivery.id)
    }

    private fun delivery(id: String): Delivery = client.deliveries.single { it.id == id }
    private fun states(id: String): List<DeliveryLineState> = delivery(id).lines.map { it.state }
    private fun itemsOf(shelf: String): List<String> = client.shelves.single { it.id == shelf }.itemIds
    private fun recordsOf(items: List<String>): List<String> = items.map { client.items.getValue(it).recordId }
    private val Delivery.ids: List<String> get() = lines.map { it.id }
    private val Delivery.records: List<String> get() = lines.map { it.recordId }

    private suspend fun invalid(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.INVALID_ARGUMENT, call)
    private suspend fun gone(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.NOT_FOUND, call)
    private suspend fun changed(call: suspend () -> Unit) = assertRefusal(GrpcStatusCode.ABORTED, reason = null, call)

    // The list and its search.

    @Test
    fun aListWaitsWithAllItsLinesBeforeTheSearchStarts(): Unit = test {
        val delivery = create(" 9780261103573 ", "978-0-00-000000-0", "not a number")
        assertEquals(listOf("9780261103573", "978-0-00-000000-0", "not a number"), delivery.lines.map { it.text })
        assertEquals(List(3) { DeliveryLineState.OPEN }, states(delivery.id))
        assertFalse(delivery.ready)
        assertEquals(emptyMap(), client.items)
    }

    @Test
    fun theSameKeyGivesTheSameDelivery(): Unit = test {
        val first = calls.createDelivery(listOf("one"), "key").also { it.change.applied() }.deliveryId
        assertEquals(first, calls.createDelivery(listOf("one", "two"), "key").also { it.change.applied() }.deliveryId)
        assertEquals(listOf("one"), client.deliveries.single().lines.map { it.text })
        // Two tries at the same time are one delivery too.
        val ids = inParallel(6) { calls.createDelivery(listOf("one"), "other").deliveryId }
        assertEquals(1, ids.distinct().size)
        client = ClientLibrary(calls.get())
        assertEquals(2, client.deliveries.size)
    }

    @Test
    fun aDeliveryIsReadyWhenItsSearchIsComplete(): Unit = test {
        val (a, b, c) = create("a", "b", "c").lines
        val id = client.deliveries.single().id
        calls.settle(id, found(a), notFound(b)).applied()
        assertFalse(delivery(id).ready)
        assertStatus(GrpcStatusCode.FAILED_PRECONDITION) { calls.take(id, listOf(a.id), shelf(shelf)) }
        calls.settle(id, notAvailable(c)).applied()
        assertTrue(delivery(id).ready)
        assertEquals(listOf(DeliveryLineState.FOUND, DeliveryLineState.NOT_FOUND, DeliveryLineState.NOT_AVAILABLE), states(id))

        // A corrected line doesn't take the delivery away from the reader.
        calls.settle(id, correction(b, "bb")).applied()
        assertEquals(DeliveryLineState.OPEN, states(id)[1])
        assertTrue(delivery(id).ready)
        calls.take(id, listOf(a.id), shelf(shelf)).applied()
    }

    /** P-271. */
    @Test
    fun stopHereEndsTheSearchAndTheFoundBooksCome(): Unit = test {
        val delivery = create("a", "b", "c")
        val (a, b, c) = delivery.lines
        calls.settle(delivery.id, found(a)).applied()
        calls.stopDelivery(delivery.id).applied()
        assertTrue(delivery(delivery.id).ready)
        assertEquals(listOf(DeliveryLineState.FOUND, DeliveryLineState.STOPPED, DeliveryLineState.STOPPED), states(delivery.id))
        // An answer that comes later changes nothing.
        calls.settle(delivery.id, found(b)).applied()
        assertEquals(DeliveryLineState.STOPPED, states(delivery.id)[1])
        // The reader can look for a line again.
        calls.settle(delivery.id, correction(c, "c")).applied()
        calls.settle(delivery.id, found(c)).applied()
        assertEquals(DeliveryLineState.FOUND, states(delivery.id)[2])
    }

    @Test
    fun theFirstResultOfALineCountsAndALateResultForAnOldTextDoesNot(): Unit = test {
        val delivery = create("a", "b")
        val (a, b) = delivery.lines
        val record = Uuid.random().toString()
        calls.settle(delivery.id, found(a, record)).applied()
        calls.settle(delivery.id, found(a), notFound(a)).applied()
        assertEquals(record, delivery(delivery.id).lines[0].recordId)

        calls.settle(delivery.id, correction(b, "better")).applied()
        calls.settle(delivery.id, found(b)).applied()
        assertEquals("better" to DeliveryLineState.OPEN, delivery(delivery.id).lines[1].let { it.text to it.state })
        // A card by hand: the correction and its result come together.
        calls.settle(delivery.id, correction(b, "by hand"), found(DeliveryLine {
            id = b.id
            text = "by hand"
        }, record = Uuid.random().toString())).applied()
        assertEquals(DeliveryLineState.FOUND, states(delivery.id)[1])
        // A line with a book has nothing to correct.
        changed { calls.settle(delivery.id, correction(b, "x")) }
        changed { calls.settle(delivery.id, correction(DeliveryLine { id = Uuid.random().toString() }, "x")) }
    }

    @Test
    fun theSameBookWaitsOnlyOnce(): Unit = test {
        val record = Uuid.random().toString()
        val first = create("a", "a again")
        val second = create("a in another list")
        calls.settle(first.id, *first.lines.map { found(it, record) }.toTypedArray()).applied()
        calls.settle(second.id, found(second.lines.single(), record)).applied()
        assertEquals(listOf(DeliveryLineState.FOUND, DeliveryLineState.TWICE), states(first.id))
        assertEquals(listOf(DeliveryLineState.TWICE), states(second.id))
        changed { calls.take(second.id, second.ids, shelf(shelf)) }

        // The reader sends the first list back, but still wants the book of the second one.
        calls.drop(first.id, first.ids).applied()
        assertEquals(listOf(second.id), client.deliveries.map { it.id })
        assertEquals(listOf(DeliveryLineState.FOUND), states(second.id))
    }

    // The order of the lists (P-267).

    @Test
    fun theOldestListComesFirstAndLaterPutsItBehindTheOthers(): Unit = test {
        val (a, b, c) = List(3) { ready(1).id }
        assertEquals(listOf(a, b, c), client.deliveries.map { it.id })
        val change = calls.postponeDelivery(a).applied()
        assertEquals(listOf(b, c, a), client.deliveries.map { it.id })
        assertEquals(listOf(a), change.deliveries.map { it.id })
        calls.postponeDelivery(c).applied()
        assertEquals(listOf(b, a, c), client.deliveries.map { it.id })
        assertEquals(ready(1).id, client.deliveries.last().id)
    }

    // A place for a book.

    @Test
    fun aTakenBookIsANewItemAndItsLineIsGone(): Unit = test {
        val old = calls.addItem(shelf(shelf), 0).also { it.change.applied() }.itemId
        val delivery = ready(3)
        val change = calls.take(delivery.id, listOf(delivery.ids[2], delivery.ids[0]), shelf(shelf), 0).applied().change
        val new = itemsOf(shelf).take(2)
        assertEquals(new.toSet(), change.items.map { it.id }.toSet())
        assertEquals(listOf(delivery.records[2], delivery.records[0]), recordsOf(new))
        assertEquals(old, itemsOf(shelf).last())
        assertEquals(List(2) { builtIn(BuiltInStatus.NOT_STARTED) }, new.map { client.items.getValue(it).status })
        assertEquals(listOf(delivery.ids[1]), delivery(delivery.id).ids)

        calls.take(delivery.id, listOf(delivery.ids[1]), CART).applied()
        assertFalse(client.items.getValue(client.cart.single()).presence.hasStatus)
        // Without a line, nothing of the delivery is left.
        assertEquals(emptyList(), client.deliveries)
        gone { calls.take(delivery.id, listOf(delivery.ids[1]), CART) }
        assertEquals(0, server.select("SELECT count(*) FROM delivery WHERE account_id = '$account'") { it.getInt(1) }.single())
    }

    @Test
    fun aBookGoesIntoTheCrateAndFromThereToAShelf(): Unit = test {
        val delivery = ready(2)
        val change = calls.take(delivery.id, delivery.ids, CRATE).applied().change
        assertEquals(emptyList(), change.items)
        val crated = client.crate
        assertEquals(delivery.records, crated.map { it.item.recordId })
        assertTrue(crated.none { it.presence.hasFrom })
        calls.moveItem(crated.first().item.id, shelf(shelf), 0).applied()
        assertEquals(builtIn(BuiltInStatus.NOT_STARTED), client.items.getValue(crated.first().item.id).status)
        calls.emptyCrate(listOf(crated.last().item.id)).applied()
    }

    @Test
    fun aBookThatIsInTheLibraryAlreadyIsSkippedAndNamed(): Unit = test {
        val delivery = create("a", "b", "c")
        val (a, b, c) = delivery.lines
        val (onShelf, inCrate) = List(2) { calls.addItem(shelf(shelf), 0).also { it.change.applied() }.itemId }
        val records = recordsOf(listOf(onShelf, inCrate))
        calls.putInCrate(inCrate).applied()
        calls.settle(delivery.id, found(a, records[0]), found(b, records[1]), found(c)).applied()
        val taken = calls.take(delivery.id, delivery.ids, CART, canComeBack = true).applied()
        assertEquals(listOf(a.id, b.id), taken.skippedLineIds)
        assertEquals(1, client.cart.size)
        // The slip counts them until the trolley leaves.
        assertEquals(listOf(DeliveryLineState.FOUND, DeliveryLineState.FOUND, DeliveryLineState.TAKEN), states(delivery.id))
        calls.finishDelivery(delivery.id).applied()
        assertEquals(emptyList(), client.deliveries)
    }

    /** The reader finds the waiting book in the drawers and gives it a place there. */
    @Test
    fun anAddedItemTakesItsWaitingLineAway(): Unit = test {
        val delivery = ready(2)
        calls.addItem(CART, 0, delivery.records[0]).change.applied()
        assertEquals(listOf(delivery.ids[1]), delivery(delivery.id).ids)
        calls.addItem(CART, 0, delivery.records[1]).change.applied()
        assertEquals(emptyList(), client.deliveries)
    }

    // The trays of the wishlist (P-235, P-242).

    @Test
    fun allToTheWheelGoesBehindTheLastThingAndMovesNoOther(): Unit = test {
        val old = List(3) { calls.addItem(CART, Int.MAX_VALUE, tray = tray(it / 2)).also { added -> added.change.applied() }.itemId }
        val delivery = ready(5)
        calls.take(delivery.id, delivery.ids, CART, index = 3, trays = listOf(1, 1, 2, 2, 3), canComeBack = true).applied()
        assertEquals(old, client.cart.take(3))
        assertEquals(delivery.records, recordsOf(client.cart.drop(3)))
        assertEquals(listOf(0, 0, 1, 1, 1, 2, 2, 3), client.trays)
        calls.bringBackDelivery(delivery.id).applied()
        assertEquals(old to listOf(0, 0, 1), client.cart to client.trays)
    }

    @Test
    fun oneBookFollowsTheRulesOfAFullTray(): Unit = test {
        val old = List(4) { calls.addItem(CART, Int.MAX_VALUE, tray = tray(it / 2)).also { added -> added.change.applied() }.itemId }
        val delivery = ready(2)
        // The tray 0 is full, and so is the next one: a new tray comes between the two (P-242).
        calls.take(delivery.id, listOf(delivery.ids[0]), CART, index = 1, tray = tray(0, opened = 1, crossing = listOf(old[1]))).applied()
        assertEquals(listOf(0, 0, 1, 2, 2), client.trays)
        assertEquals(old, client.cart - client.cart[1])
        assertRefusal(GrpcStatusCode.ABORTED, RefusalReason.WISHLIST_CHANGED) {
            calls.take(delivery.id, listOf(delivery.ids[1]), CART, index = 1, tray = tray(0, crossing = listOf(old[3])))
        }
    }

    @Test
    fun theTraysMustFitTheWishlistOfTheServer(): Unit = test {
        repeat(2) { calls.addItem(CART, Int.MAX_VALUE, tray = tray(it)).change.applied() }
        val delivery = ready(2)
        suspend fun take(index: Int, vararg trays: Int, place: Place = CART) = calls.take(delivery.id, delivery.ids, place, index, trays.toList())
        for (call in listOf<suspend () -> Unit>({ take(1, 1, 1) }, { take(2, 0, 1) }, { take(2, 3, 3) })) {
            assertRefusal(GrpcStatusCode.ABORTED, RefusalReason.WISHLIST_CHANGED, call)
        }
        for (call in listOf<suspend () -> Unit>({ take(2, 1) }, { take(2, 2, 1) }, { take(2, 1, 3) }, { take(2, -1, 0) }, { take(0, 0, 0, place = shelf(shelf)) })) {
            assertRefusal(GrpcStatusCode.INVALID_ARGUMENT, RefusalReason.WRONG_TRAY, call)
        }
        assertRefusal(GrpcStatusCode.INVALID_ARGUMENT, RefusalReason.WRONG_TRAY) { calls.take(delivery.id, delivery.ids, CART, 2, tray = tray(1)) }
        // Without trays, all books go to the last tray, as one book does.
        calls.take(delivery.id, delivery.ids, CART, 2).applied()
        assertEquals(listOf(0, 1, 1, 1), client.trays)
    }

    // The way back (P-269).

    @Test
    fun bringThemBackReturnsAllBooksToTheDelivery(): Unit = test {
        val old = calls.addItem(shelf(shelf), 0).also { it.change.applied() }.itemId
        val delivery = ready(3)
        calls.take(delivery.id, delivery.ids, shelf(shelf), 1, canComeBack = true).applied()
        assertEquals(itemsOf(shelf).drop(1), delivery(delivery.id).lines.map { it.itemId })
        changed { calls.take(delivery.id, delivery.ids, CART) }
        changed { calls.drop(delivery.id, delivery.ids) }
        // "Later" isn't the end of the way back.
        calls.postponeDelivery(delivery.id).applied()

        calls.bringBackDelivery(delivery.id).applied()
        assertEquals(listOf(old), itemsOf(shelf))
        assertEquals(delivery, delivery(delivery.id))
        changed { calls.bringBackDelivery(delivery.id) }
        calls.take(delivery.id, delivery.ids, CART, canComeBack = true).applied()
        assertEquals(delivery.records, recordsOf(client.cart))
    }

    @Test
    fun aBookThatTheReaderChangedStays(): Unit = test {
        val other = calls.createShelf("Other", 1).also { it.change.applied() }.shelfId
        val sharing = SharingCalls(server.sharing, account)
        val changes = listOf<suspend (String) -> LibraryChange>(
            { calls.moveItem(it, CART, 0) },
            { calls.moveItem(it, shelf(shelf), 0) },
            { calls.setStatus(it, builtIn(BuiltInStatus.IN_PROGRESS)) },
            { calls.setFormat(it, null) },
            { calls.addRead(it, content("2020", review = "Good")).change },
            { calls.setOpinion(it, opinion(16, "Slow")) },
            { calls.setPrivateNotes(it, "Mine") },
            { calls.setCrops(it, crops(crop(0, 0, 5_000))) },
            { sharing.setHidden(it) },
            { calls.putInCrate(it) },
        )
        val delivery = ready(changes.size + 1)
        calls.take(delivery.id, delivery.ids, shelf(other), 0, canComeBack = true).applied()
        val items = itemsOf(other)
        for ((index, change) in changes.withIndex()) change(items[index]).applied()
        calls.bringBackDelivery(delivery.id).applied()
        val stayed = client.items.keys + client.crate.map { it.item.id }
        assertEquals(items.take(changes.size).toSet(), stayed)
        assertEquals(listOf(delivery.ids.last()), delivery(delivery.id).ids)
        assertEquals("Good", client.items.getValue(items[4]).experiences.single().content.review)
    }

    @Test
    fun aRemovedWishAndADeletedShelfEndTheWayBack(): Unit = test {
        val delivery = ready(2)
        calls.take(delivery.id, delivery.ids, CART, canComeBack = true).applied()
        calls.removeItem(client.cart[0]).applied()
        assertEquals(listOf(delivery.ids[1]), delivery(delivery.id).ids)
        calls.removeItem(client.cart[0]).applied()
        assertEquals(emptyList(), client.deliveries)

        val next = ready(1)
        val other = calls.createShelf("Other", 1).also { it.change.applied() }.shelfId
        calls.take(next.id, next.ids, shelf(other), 0, canComeBack = true).applied()
        calls.deleteShelf(other, shelf).applied()
        assertEquals(emptyList(), client.deliveries)
        assertEquals(1, itemsOf(shelf).size)
    }

    /** The reader tidies the shelf up. This changes the order, and no book. */
    @Test
    fun aTidyUpDoesNotEndTheWayBack(): Unit = test {
        val delivery = ready(3)
        calls.take(delivery.id, delivery.ids, shelf(shelf), 0, canComeBack = true).applied()
        calls.reorderShelf(shelf, itemsOf(shelf).reversed()).applied()
        calls.bringBackDelivery(delivery.id).applied()
        assertEquals(emptyList(), itemsOf(shelf))
    }

    @Test
    fun theWayBackEndsWhenTheTrolleyLeavesForGood(): Unit = test {
        val delivery = create("a", "b", "c")
        val (a, b, c) = delivery.lines
        calls.settle(delivery.id, found(a), notFound(b), found(c)).applied()
        calls.take(delivery.id, listOf(a.id), shelf(shelf), canComeBack = true).applied()
        calls.finishDelivery(delivery.id).applied()
        // A waiting book and a line without a book stay: only the reader gives them up.
        assertEquals(listOf(b.id, c.id), delivery(delivery.id).ids)
        changed { calls.bringBackDelivery(delivery.id) }
        assertEquals(1, itemsOf(shelf).size)
    }

    /** An app that closes can't finish its delivery. The next list does it. */
    @Test
    fun theNextListClearsADeliveryThatIsUnpacked(): Unit = test {
        val unpacked = ready(1)
        val half = ready(2)
        calls.take(unpacked.id, unpacked.ids, CART, canComeBack = true).applied()
        calls.take(half.id, half.ids.take(1), CART, canComeBack = true).applied()
        val next = create("a")
        assertEquals(listOf(half.id, next.id), client.deliveries.map { it.id })
        assertEquals(listOf(DeliveryLineState.TAKEN, DeliveryLineState.FOUND), states(half.id))
    }

    // Lines that go away.

    @Test
    fun exactlyTheseLinesAreStruckOut(): Unit = test {
        val delivery = ready(3)
        invalid { calls.drop(delivery.id, emptyList()) }
        for (wrong in listOf("x", Uuid.random().toString(), ready(1).ids.single())) changed { calls.drop(delivery.id, listOf(delivery.ids[0], wrong)) }
        assertEquals(3, delivery(delivery.id).lines.size)
        calls.drop(delivery.id, listOf(delivery.ids[1], delivery.ids[1])).applied()
        assertEquals(listOf(delivery.ids[0], delivery.ids[2]), delivery(delivery.id).ids)
        calls.drop(delivery.id, delivery(delivery.id).ids).applied()
        gone { calls.drop(delivery.id, delivery.ids) }
        // During the search, the last open line makes the delivery ready.
        val searching = create("a", "b")
        calls.settle(searching.id, found(searching.lines[0])).applied()
        calls.drop(searching.id, listOf(searching.ids[1])).applied()
        assertTrue(delivery(searching.id).ready)
    }

    // Values and limits.

    @Test
    fun wrongValuesAreRefused(): Unit = test {
        for (texts in listOf(emptyList(), listOf(" "), listOf("1".repeat(41)), listOf("a\u0000b"), List(501) { "$it" })) invalid { calls.createDelivery(texts) }
        for (key in listOf("", "a b", "k".repeat(65))) invalid { calls.createDelivery(listOf("a"), key) }
        val delivery = create("a", "b")
        val line = delivery.lines.first()
        invalid { calls.settle(delivery.id) }
        invalid { calls.settle(delivery.id, correction(line, " ")) }
        invalid { calls.settle(delivery.id, found(line, "x")) }
        invalid { calls.settle(delivery.id, found(line, itemKind = ItemKind.FILM)) }
        calls.stopDelivery(delivery.id).applied()
        val waiting = ready(2)
        invalid { calls.take(waiting.id, emptyList(), CART) }
        invalid { calls.take(waiting.id, listOf(waiting.ids[0], waiting.ids[0]), CART) }
        invalid { calls.take(waiting.id, waiting.ids, CART, index = -1) }
        invalid { calls.take(waiting.id, waiting.ids, CRATE, canComeBack = true) }
        gone { calls.take(waiting.id, waiting.ids, shelf(Uuid.random().toString())) }
        changed { calls.take(waiting.id, waiting.ids + delivery.ids, CART) }
    }

    @Test
    fun theDeliveriesOfAWingHaveALimit(): Unit = runBlocking {
        TestServer(maxDeliveryLines = 5, maxCrateItems = 2).use { small ->
            val calls = AccountCalls(small.library, small.register("ann").account.id)
            val first = calls.createDelivery(listOf("a", "b", "c"), "first")
            val before = calls.get()
            val refusal = assertFailsWith<GrpcStatusException> { calls.createDelivery(listOf("d", "e", "f")) }.refusal
            assertEquals(5, refusal.max)
            assertEquals(before, calls.get())
            // The second try of a call never meets the limit.
            calls.createDelivery(listOf("a", "b", "c"), "first")
            val lines = first.change.deliveries.single().lines
            calls.settle(first.deliveryId, *lines.map { found(it) }.toTypedArray())
            assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { calls.take(first.deliveryId, lines.map { it.id }, CRATE) }
            calls.take(first.deliveryId, lines.take(2).map { it.id }, CRATE)
            calls.createDelivery(listOf("d", "e", "f", "g"))
        }
    }

    @Test
    fun aWholeListOfFiveHundredBooksGoesInOneCall(): Unit = test {
        val delivery = ready(500)
        calls.take(delivery.id, delivery.ids, CART, index = 0, trays = List(500) { it / 20 }, canComeBack = true).applied()
        assertEquals(delivery.records, recordsOf(client.cart))
        calls.bringBackDelivery(delivery.id).applied()
        calls.take(delivery.id, delivery.ids, shelf(shelf)).applied()
        assertEquals(delivery.records, recordsOf(itemsOf(shelf)))
    }

    /** Two devices unpack the same list at the same time. */
    @Test
    fun onlyOneOfTwoDevicesTakesABook(): Unit = test {
        val delivery = ready(1)
        val results = inParallel(8) { runCatching { calls.take(delivery.id, delivery.ids, shelf(shelf)) } }
        results.mapNotNull { it.getOrNull() }.single().applied()
        assertEquals(1, itemsOf(shelf).size)
    }

    // Wings and accounts.

    @Test
    fun eachRoomHasItsOwnDeliveries(): Unit = test {
        val films = AccountCalls(server.library, account, Wing.VIDEO)
        films.openWing()
        val books = ready(1)
        val delivery = films.createDelivery(listOf("a film"), "key")
        assertEquals(Wing.VIDEO, delivery.change.wing)
        calls.createDelivery(listOf("a book"), "key").change.applied()
        assertEquals(1, films.get().deliveries.size)
        val line = delivery.change.deliveries.single().lines.single()
        invalid { films.settle(delivery.deliveryId, found(line)) }
        films.settle(delivery.deliveryId, found(line, itemKind = ItemKind.FILM))
        // A shelf of another room is as unknown as a shelf that doesn't exist.
        gone { films.take(delivery.deliveryId, listOf(line.id), shelf(shelf)) }
        changed { films.take(delivery.deliveryId, books.ids, CART) }
        films.take(delivery.deliveryId, listOf(line.id), CART)
        assertEquals(ItemKind.FILM, films.get().items.single().kind)
    }

    /** The catalog deletes the cards of a deleted account that nobody uses. */
    @Test
    fun aWaitingBookKeepsItsRecordAndLeavesWithTheAccount(): Unit = runBlocking {
        TestServer().use { server ->
            val administrator = server.register("ann").account.id
            val bob = server.register("bob").account.id
            val calls = AccountCalls(server.library, bob)
            val delivery = calls.createDelivery(listOf("a", "b", "c"))
            val lines = delivery.change.deliveries.single().lines
            val (waiting, taken) = List(2) { Uuid.random().toString() }
            calls.settle(delivery.deliveryId, found(lines[0], waiting), found(lines[1], waiting), found(lines[2], taken))
            suspend fun used() = server.administration.findUsedRecords(FindUsedRecordsRequest { recordIds = listOf(waiting, taken) }).usedRecordIds
            assertEquals(setOf(waiting, taken), used().toSet())
            calls.take(delivery.deliveryId, listOf(lines[2].id), CART, canComeBack = true)
            assertEquals(listOf(waiting, taken).sorted(), used().sorted())

            server.administration.setAccountOff(SetAccountOffRequest {
                administratorId = administrator
                accountId = bob
                off = true
            })
            server.administration.deleteAccount(DeleteAccountRequest {
                administratorId = administrator
                accountId = bob
            })
            assertEquals(emptyList(), used())
            assertEquals(listOf(0, 0, 0), listOf("item", "delivery", "delivery_line").map(server::count))
        }
    }

    @Test
    fun databaseRejectsBrokenInvariants(): Unit = test {
        val delivery = ready(2)
        val (a, b) = delivery.ids
        val item = calls.addItem(CART, 0).also { it.change.applied() }.itemId
        val statements = listOf(
            "UPDATE delivery_line SET state = 'OPEN' WHERE id = '$a'",
            "UPDATE delivery_line SET state = 'TAKEN' WHERE id = '$a'",
            "UPDATE delivery_line SET item_id = '$item' WHERE id = '$a'",
            "UPDATE delivery_line SET record_id = NULL WHERE id = '$a'",
            "UPDATE delivery_line SET kind = NULL WHERE id = '$a'",
            "UPDATE delivery_line SET position = 1 WHERE id = '$a'",
            "UPDATE delivery_line SET text = '' WHERE id = '$b'",
            "UPDATE delivery SET wing = 'GAMES' WHERE id = '${delivery.id}'",
            "UPDATE delivery SET key = 'a b' WHERE id = '${delivery.id}'",
        )
        for (statement in statements) assertFailsWith<SQLException>(statement) { server.update(statement) }
    }
}
