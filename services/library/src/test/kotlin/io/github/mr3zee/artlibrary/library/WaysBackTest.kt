package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.DeleteAccountRequest
import io.github.mr3zee.artlibrary.library.v1.ItemStatus
import io.github.mr3zee.artlibrary.library.v1.LibraryChange
import io.github.mr3zee.artlibrary.library.v1.OldShelf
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

/** Old shelves, cut statuses, and the order by hand (P-126): what comes back, and that no friend gets anything. */
class WaysBackTest {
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
    private lateinit var third: String

    private suspend fun newAccount(): String = server.register("back${accounts.incrementAndGet()}").account.id

    /** The library has three shelves. At the end, the state from the changes is the stored state. So a call that failed changed nothing. */
    private fun test(block: suspend () -> Unit) = runBlocking {
        account = newAccount()
        calls = AccountCalls(server.library, account)
        sharing = SharingCalls(server.sharing, account)
        sharing.confirm()
        first = calls.get().shelves.single().id
        second = calls.createShelf("Second", 1).shelfId
        third = calls.createShelf("Third", 2).shelfId
        client = ClientLibrary(calls.get())
        block()
        assertEquals(ClientLibrary(calls.get()), client)
        val lists = server.select("SELECT shelf_id, crated, position FROM item WHERE account_id = '$account' ORDER BY position") {
            (it.getString(1) to it.getBoolean(2)) to it.getInt(3)
        }.groupBy({ it.first }, { it.second })
        for ((list, positions) in lists) assertEquals(positions.indices.toList(), positions, "$list")
        val byHand = server.select("SELECT shelf_id, count(*), count(hand_position) FROM item WHERE account_id = '$account' GROUP BY shelf_id") {
            Triple(it.getString(1), it.getInt(2), it.getInt(3))
        }
        for ((list, all, stored) in byHand) assertTrue(stored == 0 || stored == all, "$list has $stored of $all")
    }

    private fun LibraryChange.applied(): LibraryChange = also { client = client.with(it) }
    private suspend fun add(shelf: String = first): String = calls.addItem(shelf(shelf), Int.MAX_VALUE).also { it.change.applied() }.itemId
    private suspend fun move(item: String, place: Place, index: Int = 0) = calls.moveItem(item, place, index).applied()
    private suspend fun removeShelf(shelf: String, target: String) = calls.deleteShelf(shelf, target).applied()
    private suspend fun hangUp(old: OldShelf, index: Int? = null) = calls.restoreShelf(old.id, index).applied()
    private suspend fun addStatus(name: String = "Lent") = calls.createStatus(name, "#aabbcc").also { it.change.applied() }.statusId
    private suspend fun cut(status: String) = calls.deleteStatus(status, BuiltInStatus.FINISHED).applied()

    private fun itemsOf(shelf: String) = client.shelves.single { it.id == shelf }.itemIds
    private fun order() = client.shelves.map { it.name }
    private fun statusOf(item: String) = (client.items[item] ?: client.crate.single { it.item.id == item }.item).status

    private suspend fun changedElsewhere(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.ABORTED, call)
    private suspend fun conflict(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.FAILED_PRECONDITION, call)

    // Old shelves.

    @Test
    fun aRemovedShelfComesBackAtItsPlaceWithItsBooksInTheirOrder() = test {
        calls.renameShelf(second, "Poetry").applied()
        val books = List(3) { add(second) }
        val others = List(2) { add(third) }
        val removal = removeShelf(second, third)
        assertEquals(others + books, itemsOf(third))
        val old = removal.oldShelves.shelves.single()
        assertEquals("Poetry" to books, old.name to old.itemIds)
        assertNotEquals(second, old.id)

        val back = hangUp(old)
        assertEquals(listOf("My books", "Poetry", "Third"), order())
        assertEquals(books, itemsOf(old.id))
        assertEquals(others, itemsOf(third))
        assertEquals(books.toSet(), back.items.map { it.id }.toSet())
        assertEquals(emptyList(), back.oldShelves.shelves)
        assertEquals(shelf(old.id), client.items.getValue(books[0]).place)
    }

    @Test
    fun aShelfWithoutBooksLeavesNoLabel() = test {
        add(first)
        assertFalse(calls.deleteShelf(second).applied().presence.hasOldShelves)
        assertFalse(calls.deleteShelf(third, first).applied().presence.hasOldShelves)
        assertEquals(emptyList(), client.oldShelves)
    }

    @Test
    fun theUserHangsTheLabelUpAtAnotherPlace() = test {
        add(second)
        for ((index, expected) in listOf(0 to 0, 1 to 1, 100 to 2)) {
            removeShelf(client.shelves.single { it.name == "Second" }.id, third)
            hangUp(client.oldShelves.single(), index)
            assertEquals(expected, order().indexOf("Second"))
        }
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { calls.restoreShelf("x", -1) }
        // The bookcase has fewer shelves now than at the removal.
        removeShelf(client.shelves.single { it.name == "Second" }.id, third)
        calls.deleteShelf(first).applied()
        hangUp(client.oldShelves.single())
        assertEquals(listOf("Third", "Second"), order())
    }

    @Test
    fun aBookThatTheUserMovedSinceStaysWhereItIs() = test {
        val (stays, toOther, inside, crated, toCart, deleted, away) = List(7) { add(second) }
        val (last) = listOf(add(second))
        add(third)
        removeShelf(second, third)
        move(toOther, shelf(first))
        move(inside, shelf(third), 0)
        calls.putInCrate(crated).applied()
        move(toCart, CART)
        calls.putInCrate(deleted).applied()
        calls.emptyCrate(listOf(deleted)).applied()
        // Away and back to the shelf that got it: the user put it there.
        move(away, shelf(first))
        move(away, shelf(third), Int.MAX_VALUE)
        // These are no moves.
        calls.reorderShelf(third, itemsOf(third).reversed()).applied()
        calls.setStatus(stays, builtIn(BuiltInStatus.DROPPED)).applied()
        val at = itemsOf(third).indexOf(stays)
        assertFalse(move(stays, shelf(third), at).presence.hasOldShelves)

        val old = client.oldShelves.single()
        assertEquals(listOf(stays, last), old.itemIds)
        hangUp(old)
        assertEquals(listOf(stays, last), itemsOf(old.id))
        assertEquals(toOther, itemsOf(first).single())
        assertTrue(inside in itemsOf(third) && away in itemsOf(third))
        assertEquals(crated, client.crate.single().item.id)
        assertEquals(shelf(third), client.crate.single().from.place)
        assertEquals(listOf(toCart), client.cart)
    }

    /** The user put this book into the crate before the shelf went away. */
    @Test
    fun aBookInTheCrateStaysThereAndItsOldPlaceIsTheShelfAgain() = test {
        val books = List(3) { add(second) }
        calls.putInCrate(books[1]).applied()
        removeShelf(second, third)
        assertEquals(shelf(third), client.crate.single().from.place)
        val old = client.oldShelves.single()
        assertEquals(listOf(books[0], books[2]), old.itemIds)
        hangUp(old)
        val from = client.crate.single().from
        assertEquals(shelf(old.id) to 1, from.place to from.index)
        move(books[1], from.place, from.index)
        assertEquals(books, itemsOf(old.id))

        // The user takes the book out while the label hangs on the ring, and it stays there.
        calls.putInCrate(books[1]).applied()
        removeShelf(old.id, third)
        move(books[1], shelf(first))
        hangUp(client.oldShelves.single())
        assertEquals(listOf(books[1]), itemsOf(first))
    }

    @Test
    fun aBookComesBackFromTheShelfThatGotTheShelf() = test {
        val (book, neighbor) = add(first) to add(second)
        removeShelf(first, second)
        removeShelf(second, third)
        val (oldFirst, oldSecond) = client.oldShelves
        assertEquals(listOf(book) to listOf(neighbor, book), oldFirst.itemIds to oldSecond.itemIds)

        // In the opposite order, each step is undone.
        hangUp(oldSecond)
        assertEquals(listOf(neighbor, book), itemsOf(oldSecond.id))
        assertEquals(listOf(book), client.oldShelves.single().itemIds)
        hangUp(client.oldShelves.single())
        assertEquals(listOf(book) to listOf(neighbor), itemsOf(oldFirst.id) to itemsOf(oldSecond.id))
        assertEquals(listOf("My books", "Second", "Third"), order())

        // In the same order: the book is at home after the first step, so the second one leaves it there.
        removeShelf(oldFirst.id, oldSecond.id)
        removeShelf(oldSecond.id, third)
        hangUp(client.oldShelves.first())
        assertEquals(listOf(neighbor), client.oldShelves.single().itemIds)
        val home = client.shelves.first().id
        hangUp(client.oldShelves.single())
        assertEquals(listOf(book), itemsOf(home))
    }

    @Test
    fun aLabelGoesAwayForGoodAndTheBooksStay() = test {
        val book = add(second)
        removeShelf(second, third)
        val old = client.oldShelves.single()
        val change = calls.deleteOldShelf(old.id).applied()
        assertEquals(emptyList(), change.oldShelves.shelves)
        assertEquals(0, change.items.size + change.shelves.size)
        assertEquals(listOf(book), itemsOf(third))
        changedElsewhere { calls.restoreShelf(old.id) }
        assertEquals(0, server.select("SELECT count(*) FROM old_shelf_item JOIN old_shelf ON id = old_shelf_id WHERE account_id = '$account'") { it.getInt(1) }.single())
    }

    @Test
    fun theRingHasSpaceForTenLabels() = test {
        repeat(10) {
            val shelf = calls.createShelf("Shelf $it", 0).also { created -> created.change.applied() }.shelfId
            add(shelf)
            removeShelf(shelf, third)
        }
        assertEquals(List(10) { "Shelf $it" }, client.oldShelves.map { it.name })
        add(second)
        val text = assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { calls.deleteShelf(second, third) }
        assertContains(text.orEmpty(), "Throw one away first")
        // A shelf without books needs no label.
        calls.deleteShelf(first).applied()
        calls.deleteOldShelf(client.oldShelves[3].id).applied()
        removeShelf(second, third)
        assertEquals("Second", client.oldShelves.last().name)
    }

    @Test
    fun aCallWithOtherLabelsThanTheUserSawChangesNothing() = test {
        add(second)
        removeShelf(second, third)
        val old = client.oldShelves.single().id
        val unknown = Uuid.random().toString()
        for (seen in listOf(emptyList(), listOf(old, unknown), listOf(unknown), listOf("x"))) {
            changedElsewhere { calls.deleteShelf(third, first, seen) }
            changedElsewhere { calls.restoreShelf(old, null, seen) }
            changedElsewhere { calls.deleteOldShelf(old, seen) }
        }
        changedElsewhere { calls.restoreShelf(unknown) }
        changedElsewhere { calls.deleteOldShelf("x") }
        // A shelf without books doesn't use the ring.
        calls.deleteShelf(first, null, emptyList()).applied()
        // The same label comes to the ring only one time, so a client can't throw away more than it showed.
        hangUp(client.oldShelves.single())
        removeShelf(old, third)
        assertNotEquals(old, client.oldShelves.single().id)
        changedElsewhere { calls.deleteOldShelf(old, listOf(old)) }
    }

    @Test
    fun twoDevicesHangOneLabelUpOneTime() = test {
        add(second)
        removeShelf(second, third)
        val old = client.oldShelves.single().id
        val results = inParallel(6) { runCatching { calls.restoreShelf(old, null, listOf(old)) } }
        results.mapNotNull { it.getOrNull() }.single().applied()
        assertEquals(3, client.shelves.size)
    }

    // Cut statuses.

    @Test
    fun aCutStatusComesBackAtItsPlaceForItsBooks() = test {
        val (lent, gift) = addStatus("Lent") to addStatus("Gift")
        val books = List(5) { add() }
        for (book in books) calls.setStatus(book, custom(lent)).applied()
        val change = cut(lent)
        val cut = change.cutStatuses.statuses.single()
        assertEquals(Triple("Lent", "#aabbcc", books.toSet()), Triple(cut.name, cut.color, cut.itemIds.toSet()))
        assertNotEquals(lent, cut.id)
        assertEquals(builtIn(BuiltInStatus.FINISHED), statusOf(books[0]))

        // These books have another status since then, also when it is the same one again.
        calls.setStatus(books[1], builtIn(BuiltInStatus.IN_PROGRESS)).applied()
        calls.setStatus(books[2], builtIn(BuiltInStatus.FINISHED)).applied()
        move(books[3], CART)
        // These steps don't change the status.
        calls.addRead(books[0], content("2020")).change.applied()
        move(books[0], shelf(second))
        calls.putInCrate(books[4]).applied()
        assertEquals(setOf(books[0], books[4]), client.cutStatuses.single().itemIds.toSet())

        calls.restoreStatus(cut.id).applied()
        assertEquals(listOf("Lent", "Gift"), client.statuses.map { it.name })
        assertEquals(listOf(cut.id, gift), client.statuses.map { it.id })
        for (book in listOf(books[0], books[4])) assertEquals(custom(cut.id), statusOf(book))
        assertEquals(builtIn(BuiltInStatus.IN_PROGRESS), statusOf(books[1]))
        assertEquals(builtIn(BuiltInStatus.FINISHED), statusOf(books[2]))
        assertEquals(ItemStatus {}, statusOf(books[3]))
        assertEquals(emptyList(), client.cutStatuses)
    }

    @Test
    fun aNewReadThatChangesTheStatusEndsTheWayBack() = test {
        val status = addStatus()
        val book = add()
        calls.setStatus(book, custom(status)).applied()
        calls.deleteStatus(status, BuiltInStatus.NOT_STARTED).applied()
        assertEquals(listOf(book), client.cutStatuses.single().itemIds)
        assertTrue(calls.addRead(book, content("2020")).change.applied().presence.hasCutStatuses)
        assertEquals(emptyList(), client.cutStatuses.single().itemIds)
        calls.restoreStatus(client.cutStatuses.single().id).applied()
        assertEquals(builtIn(BuiltInStatus.FINISHED), statusOf(book))
    }

    @Test
    fun aCutStatusGoesAwayForGoodAndTheBooksKeepTheirStatus() = test {
        val status = addStatus()
        val book = add()
        calls.setStatus(book, custom(status)).applied()
        val cut = cut(status).cutStatuses.statuses.single().id
        assertEquals(0, calls.deleteCutStatus(cut).applied().items.size)
        assertEquals(builtIn(BuiltInStatus.FINISHED), statusOf(book))
        changedElsewhere { calls.restoreStatus(cut) }
        assertEquals(emptyList(), client.cutStatuses)
    }

    @Test
    fun theLimitsOfTheStatuses() = test {
        cut(addStatus("Old"))
        val full = List(20) { addStatus("Status $it") }
        // A cut status doesn't count, but at the limit it can't come back.
        val old = client.cutStatuses.single().id
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { calls.restoreStatus(old) }
        for (status in full.take(19)) cut(status)
        assertEquals(20, client.cutStatuses.size)
        val text = assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { calls.deleteStatus(full.last(), BuiltInStatus.FINISHED) }
        assertContains(text.orEmpty(), "Throw one away first")
        calls.restoreStatus(old).applied()
        cut(full.last())
    }

    @Test
    fun aCallWithOtherCutStatusesThanTheUserSawChangesNothing() = test {
        val status = addStatus("Gift")
        val cut = cut(addStatus()).cutStatuses.statuses.single().id
        val unknown = Uuid.random().toString()
        for (seen in listOf(emptyList(), listOf(cut, unknown), listOf("x"))) {
            changedElsewhere { calls.deleteStatus(status, BuiltInStatus.FINISHED, seen) }
            changedElsewhere { calls.restoreStatus(cut, seen) }
            changedElsewhere { calls.deleteCutStatus(cut, seen) }
        }
        changedElsewhere { calls.restoreStatus(unknown) }
        changedElsewhere { calls.deleteCutStatus("x") }
    }

    // The order by hand.

    private fun hasHandOrder(shelf: String = first) = client.shelves.single { it.id == shelf }.handItemIds.isNotEmpty()

    @Test
    fun theOrderByHandComesBackAfterTwoTidyUps() = test {
        val byHand = List(4) { add() }
        assertFalse(hasHandOrder())
        conflict { calls.restoreOrder(first) }
        calls.reorderShelf(first, byHand.reversed()).applied()
        assertTrue(hasHandOrder())
        calls.reorderShelf(first, listOf(byHand[2], byHand[0], byHand[3], byHand[1])).applied()
        calls.restoreOrder(first).applied()
        assertEquals(byHand, itemsOf(first))
        assertFalse(hasHandOrder())
        conflict { calls.restoreOrder(first) }
        assertStatus(GrpcStatusCode.NOT_FOUND) { calls.restoreOrder("x") }
    }

    @Test
    fun aTidyUpThatChangesNothingKeepsNoOrder() = test {
        val byHand = List(3) { add() }
        calls.reorderShelf(first, byHand).applied()
        assertFalse(hasHandOrder())
        calls.reorderShelf(first, byHand.reversed()).applied()
        calls.reorderShelf(first, byHand).applied()
        assertFalse(hasHandOrder())
    }

    /** After a tidy-up, each of these steps makes the present order the one of the user. */
    @Test
    fun aChangeOfTheShelfByHandEndsTheWayBack() = test {
        val steps = mapOf<String, suspend (List<String>) -> LibraryChange>(
            "move on the shelf" to { calls.moveItem(it[0], shelf(first), 2) },
            "move to another shelf" to { calls.moveItem(it[1], shelf(second), 0) },
            "move from another shelf" to { calls.moveItem(calls.get().shelves.single { shelf -> shelf.id == second }.itemIds.first(), shelf(first), 0) },
            "move to the cart" to { calls.moveItem(it[1], CART, 0) },
            "crate" to { calls.putInCrate(it[1]) },
            "add" to { calls.addItem(shelf(first), 1).change },
            "books of a removed shelf" to {
                calls.deleteShelf(calls.get().shelves.single { shelf -> shelf.id == second }.id, first)
            },
            "books go back to their shelf" to { calls.restoreShelf(calls.get().oldShelves.shelves.last().id) },
        )
        repeat(6) { add() }
        val other = add(third)
        calls.reorderShelf(third, listOf(other)).applied()
        add(second)
        for ((name, step) in steps) {
            calls.reorderShelf(first, itemsOf(first).reversed()).applied()
            assertTrue(hasHandOrder(), name)
            step(itemsOf(first)).applied()
            assertFalse(hasHandOrder(), name)
            conflict { calls.restoreOrder(first) }
        }
    }

    @Test
    fun otherChangesKeepTheOrderByHand() = test {
        val byHand = List(3) { add() }
        val status = addStatus()
        calls.reorderShelf(first, byHand.reversed()).applied()
        calls.moveItem(byHand[2], shelf(first), 0).applied()
        calls.setStatus(byHand[0], custom(status)).applied()
        cut(status)
        calls.renameShelf(first, "Poetry").applied()
        calls.moveShelf(first, 2).applied()
        add(second)
        sharing.setHidden(byHand[1]).applied()
        assertTrue(hasHandOrder())
        calls.restoreOrder(first).applied()
        assertEquals(byHand, itemsOf(first))
    }

    // What the friends see.

    @Test
    fun oldShelvesAndCutStatusesLeaveNoTraceForFriends() = test {
        val marker = "Canaryback"
        calls.renameShelf(second, "$marker shelf").applied()
        val status = addStatus("$marker status")
        val books = List(3) { add(second) }
        for (book in books) calls.setStatus(book, custom(status)).applied()
        val hex = marker.encodeToByteArray().toHexString()
        suspend fun hasMarker() = sharing.answers().any { hex in it.toByteArray().toHexString() }
        assertTrue(hasMarker())
        removeShelf(second, third)
        cut(status)
        // A tidy-up is visible, and the fact that an older order exists isn't.
        calls.reorderShelf(third, books.reversed()).applied()
        assertFalse(hasMarker())

        val allSwitches = List(16) { bits -> switches(bits and 1 == 0, bits and 2 == 0, bits and 4 == 0, bits and 8 == 0) }
        suspend fun answers() = allSwitches.map { sharing.setSwitches(it); sharing.answers() }
        val before = answers()
        val outline = sharing.outline()
        val revision = client.revision
        calls.deleteOldShelf(client.oldShelves.single().id).applied()
        calls.deleteCutStatus(client.cutStatuses.single().id).applied()
        assertEquals(revision + 2, client.revision)
        // Also the counter and the version.
        assertEquals(outline, sharing.outline())
        assertEquals(outline.sharingCounter, sharing.counter())
        assertEquals(before, answers())
    }

    /** For a friend, a shelf that comes back is a new shelf with the same name: nothing tells that it was there before. */
    @Test
    fun aShelfAndAStatusThatComeBackHaveNewIds() = test {
        val status = addStatus()
        val book = add(second)
        calls.setStatus(book, custom(status)).applied()
        val before = sharing.visit().library
        removeShelf(second, third)
        cut(status)
        hangUp(client.oldShelves.single())
        calls.restoreStatus(client.cutStatuses.single().id).applied()
        val after = sharing.visit().library
        assertEquals(before.shelves.map { it.name to it.itemIds }, after.shelves.map { it.name to it.itemIds })
        assertFalse(second in after.shelves.map { it.id })
        assertFalse(status in after.customStatuses.map { it.id })
    }

    @Test
    fun nobodyElseCanUseALabelOrACutStatus() = test {
        val status = addStatus()
        add(second)
        removeShelf(second, third)
        cut(status)
        val bob = AccountCalls(server.library, newAccount())
        val before = bob.get()
        val old = client.oldShelves.single().id
        val cut = client.cutStatuses.single().id
        val none = Uuid.random().toString()
        fun attempts(shelf: String, status: String) = listOf<suspend () -> Unit>(
            { bob.restoreShelf(shelf) }, { bob.deleteOldShelf(shelf) }, { bob.restoreShelf(shelf, null, listOf(shelf)) },
            { bob.restoreStatus(status) }, { bob.deleteCutStatus(status) }, { bob.deleteCutStatus(status, listOf(status)) },
        )
        assertEquals(attempts(none, none).map { changedElsewhere(it) }, attempts(old, cut).map { changedElsewhere(it) })
        assertEquals(before, bob.get())
        assertEquals(0, before.oldShelves.shelves.size + before.cutStatuses.statuses.size)
    }

    @Test
    fun theDeleteOfAnAccountDeletesItsOldThings() = runBlocking {
        TestServer().use { server ->
            val administrator = server.register("ann").account.id
            val bob = server.register("bob").account.id
            val calls = AccountCalls(server.library, bob)
            val first = calls.get().shelves.single().id
            val second = calls.createShelf("Second", 1).shelfId
            val status = calls.createStatus("Lent", "#aabbcc").statusId
            val item = calls.addItem(shelf(first), 0).itemId
            calls.setStatus(item, custom(status))
            calls.deleteStatus(status, BuiltInStatus.FINISHED)
            calls.deleteShelf(first, second)
            val tables = listOf("old_shelf", "old_shelf_item", "cut_status", "cut_status_item")
            assertEquals(listOf(1, 1, 1, 1), tables.map(server::count))
            server.administration.setAccountOff(SetAccountOffRequest {
                administratorId = administrator
                accountId = bob
                off = true
            })
            server.administration.deleteAccount(DeleteAccountRequest {
                administratorId = administrator
                accountId = bob
            })
            assertEquals(listOf(0, 0, 0, 0), tables.map(server::count))
        }
    }

    @Test
    fun databaseRejectsBrokenInvariants() = test {
        val wish = calls.addItem(CART, 0).also { it.change.applied() }.itemId
        val item = add()
        for (sql in listOf(
            "UPDATE item SET hand_position = 0 WHERE id = '$wish'",
            "UPDATE item SET hand_position = -1 WHERE id = '$item'",
        )) {
            val failure = runCatching { server.execute(sql) }.exceptionOrNull()
            assertTrue((failure as? SQLException)?.sqlState?.startsWith("23") == true, "$sql: $failure")
        }
    }
}

private operator fun <T> List<T>.component6(): T = this[5]
private operator fun <T> List<T>.component7(): T = this[6]
