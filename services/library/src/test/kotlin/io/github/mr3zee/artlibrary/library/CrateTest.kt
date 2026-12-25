package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.library.v1.BookFormat
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.CratedItem
import io.github.mr3zee.artlibrary.library.v1.DeleteAccountRequest
import io.github.mr3zee.artlibrary.library.v1.FindUsedRecordsRequest
import io.github.mr3zee.artlibrary.library.v1.InCrate
import io.github.mr3zee.artlibrary.library.v1.Item
import io.github.mr3zee.artlibrary.library.v1.ItemStatus
import io.github.mr3zee.artlibrary.library.v1.LibraryChange
import io.github.mr3zee.artlibrary.library.v1.Place
import io.github.mr3zee.artlibrary.library.v1.SetAccountOffRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import java.sql.SQLException
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import org.junit.jupiter.api.AfterAll

/** The items in the crate: what the owner gets, and that nobody else gets anything. */
class CrateTest {
    companion object {
        private val server = TestServer()
        private val accounts = AtomicInteger()

        @AfterAll
        @JvmStatic
        fun stop() = server.close()
    }

    private lateinit var account: String
    private lateinit var calls: AccountCalls
    private lateinit var sharing: SharingCalls
    private lateinit var client: ClientLibrary
    private lateinit var first: String
    private lateinit var second: String

    private suspend fun newAccount(): String = server.register("crate${accounts.incrementAndGet()}").account.id

    /** The library has two shelves. At the end, the state from the changes is the stored state. So a call that failed changed nothing. */
    private fun test(block: suspend () -> Unit) = runBlocking {
        account = newAccount()
        calls = AccountCalls(server.library, account)
        sharing = SharingCalls(server.sharing, account)
        sharing.confirm()
        first = calls.get().shelves.single().id
        second = calls.createShelf("Second", 1).shelfId
        client = ClientLibrary(calls.get())
        block()
        assertEquals(ClientLibrary(calls.get()), client)
        val lists = server.select("SELECT shelf_id, crated, position FROM item WHERE account_id = '$account' ORDER BY position") {
            (it.getString(1) to it.getBoolean(2)) to it.getInt(3)
        }.groupBy({ it.first }, { it.second })
        for ((list, positions) in lists) assertEquals(positions.indices.toList(), positions, "$list")
    }

    private fun LibraryChange.applied(): LibraryChange = also { client = client.with(it) }
    private suspend fun add(place: Place = shelf(first)): String = calls.addItem(place, Int.MAX_VALUE).also { it.change.applied() }.itemId
    private suspend fun put(item: String) = calls.putInCrate(item, crate()).applied()
    private suspend fun move(item: String, place: Place, index: Int = 0) = calls.moveItem(item, place, index).applied()

    private fun crate(): List<String> = client.crate.map { it.item.id }
    private fun crated(item: String): CratedItem = client.crate.single { it.item.id == item }
    private fun itemsOf(shelf: String) = client.shelves.single { it.id == shelf }.itemIds
    private fun CratedItem.oldPlace(): Pair<Place, Int>? = if (presence.hasFrom) from.place to from.index else null

    /** Takes the item back to its old place, as the client does. */
    private suspend fun takeBack(item: String) = crated(item).from.let { move(item, it.place, it.index) }

    /** An item without its place, for a comparison. */
    private fun Item.content() =
        listOf(id, kind, recordId, if (presence.hasStatus) status else null, format, experiences, addedAt, hidden, opinion, privateNotes, crossedOut)

    private suspend fun invalid(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.INVALID_ARGUMENT, call)
    private suspend fun notFound(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.NOT_FOUND, call)
    private suspend fun conflict(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.FAILED_PRECONDITION, call)

    /** A book with everything that a book can have. */
    private suspend fun fullBook(): String {
        val item = add()
        calls.setStatus(item, custom(calls.createStatus("Lent", "#aabbcc").also { it.change.applied() }.statusId)).applied()
        calls.setFormat(item, BookFormat.EBOOK).applied()
        calls.addRead(item, content("2020", 30, "Good")).change.applied()
        calls.addRead(item, content("2024-05", 20, "Worse")).change.applied()
        calls.crossOutRead(calls.addRead(item, content("2023", 8, "Bad")).also { it.change.applied() }.experienceId).applied()
        calls.setOpinion(item, opinion(16, "Slow")).applied()
        calls.setPrivateNotes(item, "Mine").applied()
        sharing.setHidden(item).applied()
        return item
    }

    // In and out.

    @Test
    fun aBookKeepsEverythingInTheCrateAndAfterIt() = test {
        val items = listOf(add(), fullBook(), add())
        val before = client.items.getValue(items[1])

        val change = put(items[1])
        assertEquals(listOf(items[1]), change.removedItemIds)
        assertEquals(emptyList(), change.items)
        assertEquals(listOf(first), change.shelves.map { it.id })
        assertFalse(change.presence.hasCart || change.presence.hasShelfOrder)
        assertEquals(listOf(items[0], items[2]), itemsOf(first))
        assertEquals(before.content(), crated(items[1]).item.content())
        assertEquals(shelf(first) to 1, crated(items[1]).oldPlace())
        assertFalse(items[1] in client.items)

        val back = takeBack(items[1])
        assertEquals(emptyList(), back.crate.items)
        assertTrue(back.presence.hasCrate)
        assertEquals(items, itemsOf(first))
        assertEquals(before, client.items.getValue(items[1]))
    }

    @Test
    fun theOldestBookIsFirstAndTheOthersCloseTheGap() = test {
        val items = List(4) { add(if (it % 2 == 0) shelf(first) else CART) }
        for (item in items) put(item)
        assertEquals(items, crate())
        takeBack(items[1])
        assertEquals(listOf(items[0], items[2], items[3]), crate())
        put(items[1])
        assertEquals(listOf(items[0], items[2], items[3], items[1]), crate())
        calls.emptyCrate(listOf(items[2])).applied()
        assertEquals(listOf(items[0], items[3], items[1]), crate())
    }

    // The way back.

    @Test
    fun aBookFromTheCartReturnsToTheCart() = test {
        val wishes = List(3) { add(CART) }
        put(wishes[1])
        assertEquals(CART to 1, crated(wishes[1]).oldPlace())
        assertFalse(crated(wishes[1]).item.presence.hasStatus)
        takeBack(wishes[1])
        assertEquals(wishes, client.cart)

        // On a shelf, it is a new book of the library.
        put(wishes[1])
        move(wishes[1], shelf(second))
        assertEquals(builtIn(BuiltInStatus.NOT_STARTED), client.items.getValue(wishes[1]).status)
    }

    /** The list has other books or fewer books now. */
    @Test
    fun aBookReturnsToItsPositionOrToTheEnd() = test {
        val items = List(4) { add() }
        put(items[2])
        val new = add()
        move(new, shelf(first), 2)
        takeBack(items[2])
        assertEquals(listOf(items[0], items[1], items[2], new, items[3]), itemsOf(first))

        put(items[3])
        for (item in listOf(items[0], items[1], new)) move(item, shelf(second))
        assertEquals(4, crated(items[3]).from.index)
        takeBack(items[3])
        assertEquals(listOf(items[2], items[3]), itemsOf(first))
    }

    @Test
    fun theBooksOfADeletedShelfAndTheirOldPlacesMoveTogether() = test {
        val items = List(3) { add() }
        val other = add(shelf(second))
        put(items[0])
        put(other)
        val change = calls.deleteShelf(first, second).applied()
        assertEquals(2, change.crate.items.size)
        assertEquals(shelf(second) to Int.MAX_VALUE, crated(items[0]).oldPlace())
        assertEquals(shelf(second) to 0, crated(other).oldPlace())
        // Also behind a book that comes later.
        val later = add(shelf(second))
        takeBack(items[0])
        assertEquals(listOf(items[1], items[2], later, items[0]), itemsOf(second))
        takeBack(other)
    }

    @Test
    fun aBookOfAnEmptyDeletedShelfHasNoOldPlace() = test {
        val (item, wish) = add(shelf(second)) to add(CART)
        put(item)
        put(wish)
        assertTrue(calls.deleteShelf(second).applied().presence.hasCrate)
        assertEquals(null, crated(item).oldPlace())
        // It isn't the same as a book from the cart.
        assertEquals(CART to 0, crated(wish).oldPlace())
        move(item, shelf(first))
        assertEquals(listOf(item), itemsOf(first))

        // The crate has nothing from the deleted shelf, so the change doesn't have the crate.
        val third = calls.createShelf("Third", 0).also { it.change.applied() }.shelfId
        assertFalse(calls.deleteShelf(third).applied().presence.hasCrate)
    }

    @Test
    fun aBookWithALineReturnsOnlyToAShelf() = test {
        val item = add()
        calls.setOpinion(item, opinion(16)).applied()
        val plain = add()
        put(item)
        put(plain)
        conflict { calls.moveItem(item, CART, 0) }
        move(item, shelf(second))
        // As a move from a shelf to the cart.
        move(plain, CART)
        assertFalse(client.items.getValue(plain).presence.hasStatus)
    }

    // The rules of the calls.

    @Test
    fun theClientMustKnowTheCrate() = test {
        val items = List(4) { add() }
        val text = conflict { calls.putInCrate(items[0], listOf(items[1])) }
        put(items[0])
        put(items[1])
        val wrong = listOf(emptyList(), listOf(items[0]), listOf(items[0], items[1], items[3]), listOf(items[0], items[3]), listOf(items[0], "x"))
        for (known in wrong) assertEquals(text, conflict { calls.putInCrate(items[2], known) })
        // The order isn't important, and an ID can have uppercase letters.
        calls.putInCrate(items[2], listOf(items[1].uppercase(), items[0])).applied()
        assertEquals(text, conflict { calls.putInCrate(items[2], crate()) })
    }

    @Test
    fun emptiesExactlyTheseBooks() = test {
        val items = List(4) { add() }
        for (item in items) calls.addRead(item, content("2020", review = "Review")).change.applied()
        calls.setPrivateNotes(items[0], "Old").applied()
        calls.setPrivateNotes(items[0], null).applied()
        calls.setPrivateNotes(items[0], "Mine").applied()
        for (item in items.take(3)) put(item)
        fun rows(table: String) = server.select(
            "SELECT count(*) FROM $table WHERE item_id IN (${items.joinToString { "'$it'" }})",
        ) { it.getInt(1) }.single()
        assertEquals(listOf(4, 1, 1), listOf("experience", "private_notes", "crossed_out_line").map(::rows))

        invalid { calls.emptyCrate(emptyList()) }
        val bobs = AccountCalls(server.library, newAccount()).let { bob -> bob.addItem(CART, 0).itemId.also { bob.putInCrate(it) } }
        val texts = listOf(items[3], Uuid.random().toString(), "x", "", bobs).map { wrong ->
            conflict { calls.emptyCrate(listOf(items[0], wrong)) }
        }
        assertEquals(1, texts.distinct().size)
        assertEquals(items.take(3), crate())

        // One book alone. An ID can be in the list twice.
        val change = calls.emptyCrate(listOf(items[0], items[0])).applied()
        assertEquals(emptyList(), change.removedItemIds + change.items.map { it.id } + change.shelves.map { it.id })
        assertEquals(items.slice(1..2), crate())
        assertEquals(listOf(3, 0, 0), listOf("experience", "private_notes", "crossed_out_line").map(::rows))
        conflict { calls.emptyCrate(items.take(3)) }
        calls.emptyCrate(items.slice(1..2)).applied()
        assertEquals(1, rows("experience"))
        notFound { calls.putInCrate(items[0], emptyList()) }
        notFound { calls.moveItem(items[0], shelf(first), 0) }
    }

    @Test
    fun noOtherCallTouchesABookInTheCrate() = test {
        val item = fullBook()
        val read = client.items.getValue(item).experiences.first().id
        val line = client.items.getValue(item).crossedOut.first().id
        put(item)
        val before = client
        val others = listOf<suspend () -> Unit>(
            { calls.removeItem(item) },
            { calls.setStatus(item, builtIn(BuiltInStatus.FINISHED)) },
            { calls.setFormat(item, null) },
            { calls.setOpinion(item, null) },
            { calls.setPrivateNotes(item, null) },
            { calls.addRead(item, content("2020")) },
            { calls.updateRead(read, content("2020")) },
            { calls.crossOutRead(read) },
            { calls.restoreLine(line) },
            { calls.rubOutLine(line) },
            { sharing.setHidden(item, false) },
        )
        assertEquals(listOf("This book is in the crate. Take it back first."), others.map { conflict(it) }.distinct())
        invalid { calls.moveItem(item, Place { kind = Place.Kind.Crate(InCrate {}) }, 0) }
        invalid { calls.addItem(Place { kind = Place.Kind.Crate(InCrate {}) }, 0) }
        conflict { calls.reorderShelf(first, listOf(item)) }
        assertEquals(before, ClientLibrary(calls.get()))
    }

    @Test
    fun anEditionInTheCrateIsNotAddedAgain() = test {
        val item = add()
        val edition = client.items.getValue(item).recordId
        val inLibrary = assertStatus(GrpcStatusCode.ALREADY_EXISTS) { calls.addItem(CART, 0, edition) }
        put(item)
        val inCrate = assertStatus(GrpcStatusCode.ALREADY_EXISTS) { calls.addItem(CART, 0, edition) }
        assertNotEquals(inLibrary, inCrate)
        assertContains(inCrate.orEmpty(), "in the crate")
        calls.emptyCrate(listOf(item)).applied()
        calls.addItem(CART, 0, edition).change.applied()
        assertEquals(0, client.items.values.single().experiences.size)
    }

    @Test
    fun aDeletedStatusIsReplacedInTheCrate() = test {
        val item = fullBook()
        val status = (client.items.getValue(item).status.kind as ItemStatus.Kind.CustomStatusId).value
        put(item)
        val change = calls.deleteStatus(status, BuiltInStatus.POSTPONED).applied()
        assertEquals(emptyList(), change.items)
        assertEquals(builtIn(BuiltInStatus.POSTPONED), crated(item).item.status)
        assertFalse(calls.renameShelf(first, "Other").applied().presence.hasCrate)
    }

    @Test
    fun theCrateHasALimit() = runBlocking {
        TestServer(maxCrateItems = 2).use { small ->
            val calls = AccountCalls(small.library, small.register("ann").account.id)
            val items = List(3) { calls.addItem(CART, 0).itemId }
            for (item in items.take(2)) calls.putInCrate(item)
            val before = calls.get()
            val text = assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { calls.putInCrate(items[2]) }
            assertContains(text.orEmpty(), "2 books")
            assertEquals(before, calls.get())
            calls.emptyCrate(items.take(1))
            assertEquals(2, calls.putInCrate(items[2]).crate.items.size)
        }
    }

    /** Two devices fill the crate at the same time. Only one of them knew the crate, so the other one must look at it again. */
    @Test
    fun onlyOneOfTwoDevicesPutsABookIntoTheSameCrate() = test {
        val items = List(8) { add() }
        val results = inParallel(items.size) { index -> runCatching { calls.putInCrate(items[index], emptyList()) } }
        results.mapNotNull { it.getOrNull() }.single().applied()
        assertEquals(1, crate().size)
    }

    @Test
    fun theDeleteOfAnAccountDeletesTheCrate() = runBlocking {
        TestServer().use { server ->
            val administrator = server.register("ann").account.id
            val bob = server.register("bob").account.id
            val calls = AccountCalls(server.library, bob)
            val item = calls.addItem(shelf(calls.get().shelves.single().id), 0).itemId
            calls.addRead(item, content("2020", review = "Mine"))
            for (text in listOf("Mine", null, "Mine")) calls.setPrivateNotes(item, text)
            val edition = calls.putInCrate(item).crate.items.single().item.recordId
            suspend fun used() = server.administration.findUsedRecords(FindUsedRecordsRequest { recordIds = listOf(edition) }).usedRecordIds
            assertEquals(listOf(edition), used())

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
            assertEquals(listOf(0, 0, 0, 0), listOf("item", "experience", "private_notes", "crossed_out_line").map(server::count))
        }
    }

    // What the friends see.

    @Test
    fun aFriendGetsTheSameAnswerForEachBookThatIsNotThere() = test {
        val (item, wish, hidden, deleted) = listOf(add(), add(CART), add(), add())
        val neighbor = add()
        val editions = calls.get().items.associate { it.id to it.recordId }
        assertEquals(editions[wish], sharing.record(wish))
        sharing.setHidden(hidden).applied()
        calls.putInCrate(deleted).applied()
        calls.emptyCrate(listOf(deleted)).applied()
        put(item)
        put(wish)
        val gone = listOf(item, wish, hidden, deleted, Uuid.random().toString())
        assertEquals(1, gone.map { notFound { sharing.record(it) } }.distinct().size)
        // A page of a visit that ended with one of these books.
        assertEquals(1, gone.map { sharing.items(after = it) }.distinct().size)
        assertTrue(sharing.items(after = item).unknownItem)
        assertEquals(listOf(neighbor), sharing.visit().library.items.map { it.id })
        assertEquals(emptyList(), sharing.visit().library.cart?.itemIds)
        takeBack(item)
        assertEquals(editions[item], sharing.record(item))
    }

    @Test
    fun aBookInTheCrateLeavesNoTraceForFriends() = test {
        val items = List(3) { add() } + add(CART)
        for ((index, item) in items.withIndex().take(3)) {
            calls.addRead(item, content("2020", 30, "Canarycrate $index")).change.applied()
            calls.setOpinion(item, opinion(16, "Canarycrate opinion $index")).applied()
        }
        val status = calls.createStatus("Canarycrate status", "#aabbcc").also { it.change.applied() }.statusId
        calls.setStatus(items[1], custom(status)).applied()
        for (item in items) calls.setPrivateNotes(item, "Canarycrate note").applied()
        val allSwitches = List(16) { bits -> switches(bits and 1 == 0, bits and 2 == 0, bits and 4 == 0, bits and 8 == 0) }
        suspend fun answers() = allSwitches.map { sharing.setSwitches(it); sharing.answers() }
        assertEquals(6, sharing.settings().reviewCount)

        for (item in items) put(item)
        val inCrate = answers()
        assertEquals(0, sharing.settings().reviewCount)
        val marker = "Canarycrate".encodeToByteArray().toHexString()
        assertFalse(inCrate.flatten().any { marker in it.toByteArray().toHexString() })
        calls.emptyCrate(items).applied()
        assertEquals(inCrate, answers())
    }

    /** A new counter costs `federation` a comparison, which a friend can notice. */
    @Test
    fun onlyTheVisibleStepsRaiseTheCounter() = test {
        val (item, other) = add() to add()
        val counter = sharing.counter()
        val version = sharing.outline().version
        put(item)
        assertEquals(counter + 1, sharing.counter())
        val inCrate = sharing.outline()
        assertNotEquals(version, inCrate.version)
        takeBack(item)
        assertEquals(counter + 2, sharing.counter())
        assertEquals(version, sharing.outline().version)

        put(item)
        put(other)
        val before = sharing.outline()
        assertEquals(counter + 4, before.sharingCounter)
        val revision = client.revision
        calls.emptyCrate(listOf(item)).applied()
        calls.emptyCrate(listOf(other)).applied()
        assertEquals(revision + 2, client.revision)
        assertEquals(before, sharing.outline())
        assertEquals(before.sharingCounter, sharing.counter())

        // The same for a hidden book: its way into the crate looks like each other change.
        val hidden = add()
        sharing.setHidden(hidden).applied()
        val start = sharing.outline()
        put(hidden)
        assertEquals(start.sharingCounter + 1, sharing.counter())
        assertEquals(start.version, sharing.outline().version)
    }

    @Test
    fun databaseRejectsBrokenInvariants() = test {
        val (item, onShelf) = add() to add()
        val (wish, onCart) = add(CART) to add(CART)
        put(item)
        put(wish)
        val foreign = AccountCalls(server.library, newAccount()).get().shelves.single().id
        val statements = listOf(
            "UPDATE item SET crated = false WHERE id = '$item'",
            "UPDATE item SET crated = true WHERE id = '$onShelf'",
            "UPDATE item SET crated = true WHERE id = '$onCart'",
            "UPDATE item SET shelf_id = '$first', position = 5 WHERE id = '$item'",
            "UPDATE item SET position = 1 WHERE id = '$item'",
            "UPDATE item SET crated_from_position = NULL WHERE id = '$item'",
            "UPDATE item SET crated_from_position = -1 WHERE id = '$item'",
            "UPDATE item SET crated_from_position = 0 WHERE id = '$onShelf'",
            "UPDATE item SET crated_from_shelf_id = '$first' WHERE id = '$onShelf'",
            "UPDATE item SET crated_from_shelf_id = '$foreign' WHERE id = '$item'",
            // An item from a shelf has a status, and an item from the cart has none.
            "UPDATE item SET built_in_status = NULL WHERE id = '$item'",
            "UPDATE item SET crated_from_shelf_id = '$first' WHERE id = '$wish'",
        )
        for (sql in statements) {
            val failure = runCatching { server.execute(sql) }.exceptionOrNull()
            assertTrue((failure as? SQLException)?.sqlState?.startsWith("23") == true, "$sql: $failure")
        }
    }
}
