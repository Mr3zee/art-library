package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.library.v1.AddItemRequest
import io.github.mr3zee.artlibrary.library.v1.BookFormat
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.CustomStatus
import io.github.mr3zee.artlibrary.library.v1.Item
import io.github.mr3zee.artlibrary.library.v1.ItemKind
import io.github.mr3zee.artlibrary.library.v1.ItemStatus
import io.github.mr3zee.artlibrary.library.v1.LibraryChange
import io.github.mr3zee.artlibrary.library.v1.MoveItemRequest
import io.github.mr3zee.artlibrary.library.v1.Opinion
import io.github.mr3zee.artlibrary.library.v1.Place
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.uuid.Uuid
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import org.junit.jupiter.api.AfterAll

/** The rules of `MemoryLibraryApiTest` in `shared/client`, and the rules that only the service has. */
class LibraryServiceTest {
    companion object {
        private val server = TestServer()
        private val accounts = AtomicInteger()

        @AfterAll
        @JvmStatic
        fun stop() = server.close()
    }

    private val unread = builtIn(BuiltInStatus.NOT_STARTED)
    private val read = builtIn(BuiltInStatus.FINISHED)
    private val unknown = Uuid.random().toString()

    private lateinit var calls: AccountCalls
    private lateinit var client: ClientLibrary

    private suspend fun newAccount() =
        AccountCalls(server.library, server.register("user${accounts.incrementAndGet()}").account.id)

    /** At the end, the state from the changes is the stored state. So a call that failed changed nothing. */
    private fun test(block: suspend () -> Unit) = runBlocking {
        calls = newAccount()
        client = ClientLibrary(calls.get())
        block()
        assertEquals(ClientLibrary(calls.get()), client)
    }

    private fun LibraryChange.applied(): LibraryChange = also { client = client.with(it) }

    /** Checks the parts of the change. */
    private fun LibraryChange.assertParts(
        items: Collection<String> = emptyList(),
        removed: Collection<String> = emptyList(),
        shelves: Collection<String> = emptyList(),
        order: Boolean = false,
        cart: Boolean = false,
        statuses: Boolean = false,
    ) {
        assertEquals(items.toSet(), this.items.map { it.id }.toSet())
        assertEquals(removed.toList(), removedItemIds)
        assertEquals(shelves.toSet(), this.shelves.map { it.id }.toSet())
        assertEquals(shelves.size, this.shelves.size)
        assertEquals(order, presence.hasShelfOrder)
        assertEquals(cart, presence.hasCart)
        assertEquals(statuses, presence.hasCustomStatuses)
    }

    private fun firstShelf() = client.shelves.first().id
    private fun onShelf(id: String = firstShelf()) = shelf(id)
    private fun item(id: String): Item = client.items.getValue(id)
    private fun itemsOf(shelfId: String) = client.shelves.single { it.id == shelfId }.itemIds
    private fun Item.statusOrNull() = if (presence.hasStatus) status else null

    private suspend fun add(place: Place = onShelf(), index: Int = Int.MAX_VALUE): String =
        calls.addItem(place, index).also { it.change.applied() }.itemId

    private suspend fun addShelf(index: Int = Int.MAX_VALUE): String =
        calls.createShelf("S", index).also { it.change.applied() }.shelfId

    private suspend fun move(itemId: String, place: Place, index: Int) = calls.moveItem(itemId, place, index).applied()

    private suspend fun addRead(itemId: String, date: String?, ratingQuarters: Int? = null, review: String? = null): String =
        calls.addRead(itemId, content(date, ratingQuarters, review)).also { it.change.applied() }.experienceId

    private suspend fun addStatus(name: String = "Lent", color: String = "#aabbcc"): String =
        calls.createStatus(name, color).also { it.change.applied() }.statusId

    private suspend fun invalid(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.INVALID_ARGUMENT, call)
    private suspend fun notFound(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.NOT_FOUND, call)
    private suspend fun conflict(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.FAILED_PRECONDITION, call)

    // Items.

    @Test
    fun addsItemAtIndex() = test {
        val first = add()
        val second = add(index = 0)
        val third = add(index = 1)
        assertEquals(listOf(second, third, first), itemsOf(firstShelf()))
        assertEquals(unread, item(first).status)
        assertFalse(item(first).presence.hasFormat)

        val added = calls.addItem(CART, 0)
        added.change.applied().assertParts(items = listOf(added.itemId), cart = true)
        assertEquals(listOf(added.itemId), client.cart)
        assertEquals(null, item(added.itemId).statusOrNull())
        assertEquals(CART, item(added.itemId).place)
        calls.addItem(onShelf(), 0).let {
            it.change.applied().assertParts(items = listOf(it.itemId), shelves = listOf(firstShelf()))
        }
    }

    @Test
    fun rejectsSecondItemWithSameEdition() = test {
        val edition = Uuid.random().toString()
        calls.addItem(CART, 0, edition).change.applied()
        for (place in listOf(CART, onShelf())) for (id in listOf(edition, edition.uppercase())) {
            assertStatus(GrpcStatusCode.ALREADY_EXISTS) { calls.addItem(place, 0, id) }
        }
        notFound { calls.addItem(shelf(unknown), 0, edition) }
    }

    @Test
    fun rejectsWrongTarget() = test {
        val item = add()
        invalid { calls.addItem(CART, -1) }
        invalid { calls.addItem(shelf("x"), -1) }
        invalid { calls.addItem(shelf("x"), 0, record = "x") }
        invalid { calls.addItem(Place {}, 0) }
        invalid { calls.moveItem(item, CART, -1) }
        invalid { calls.moveItem("x", Place {}, 0) }
        invalid { server.library.addItem(AddItemRequest {
            recordId = unknown
            kind = ItemKind.BOOK
        }) }
        invalid { server.library.moveItem(MoveItemRequest { itemId = item }) }
        for (id in listOf("x", "", unknown)) {
            notFound { calls.addItem(shelf(id), 0) }
            notFound { calls.moveItem(item, shelf(id), 0) }
            notFound { calls.moveItem(id, CART, 0) }
        }
    }

    @Test
    fun indexRefersToListWithoutMovedItem() = test {
        val (a, b, c) = List(3) { add() }
        for ((index, expected) in listOf(
            1 to listOf(b, a, c),
            2 to listOf(b, c, a),
            0 to listOf(a, b, c),
            100 to listOf(b, c, a),
            2 to listOf(b, c, a),
        )) {
            move(a, onShelf(), index).assertParts(items = listOf(a), shelves = listOf(firstShelf()))
            assertEquals(expected, itemsOf(firstShelf()))
        }
    }

    @Test
    fun movesInsideCart() = test {
        val (a, b) = List(2) { add(CART) }
        move(b, CART, index = 0).assertParts(items = listOf(b), cart = true)
        assertEquals(listOf(b, a), client.cart)
        assertEquals(null, item(b).statusOrNull())
    }

    @Test
    fun keepsStatusBetweenShelves() = test {
        val other = addShelf()
        val (first, item, last) = List(3) { add() }
        val dropped = builtIn(BuiltInStatus.DROPPED)
        calls.setStatus(item, dropped).applied().assertParts(items = listOf(item))
        move(item, onShelf(other), index = 0).assertParts(items = listOf(item), shelves = listOf(firstShelf(), other))
        assertEquals(dropped, item(item).status)
        assertEquals(onShelf(other), item(item).place)
        assertEquals(listOf(first, last), itemsOf(firstShelf()))
    }

    @Test
    fun changesStatusBetweenCartAndShelf() = test {
        val item = add(CART)
        val addedAt = item(item).addedAt
        calls.setFormat(item, BookFormat.PAPER).applied()
        move(item, onShelf(), index = 0).assertParts(listOf(item), shelves = listOf(firstShelf()), cart = true)
        assertEquals(unread, item(item).status)

        calls.setStatus(item, custom(addStatus())).applied()
        move(item, CART, index = 0)
        assertEquals(null, item(item).statusOrNull())
        assertEquals(BookFormat.PAPER, item(item).format)
        move(item, onShelf(), index = 0)
        assertEquals(unread, item(item).status)
        assertEquals(addedAt, item(item).addedAt)
    }

    @Test
    fun rejectsMoveToCartWithReads() = test {
        val item = add()
        val readId = addRead(item, "2020")
        conflict { calls.moveItem(item, CART, 0) }
        calls.crossOutRead(readId).applied()
        move(item, CART, index = 0)
        assertEquals(listOf(item), client.cart)
    }

    @Test
    fun rejectsMoveToCartWithAnOpinion() = test {
        val item = add()
        for (value in listOf(opinion(8), opinion(review = "Slow"))) {
            calls.setOpinion(item, value).applied()
            conflict { calls.moveItem(item, CART, 0) }
        }
        // A read doesn't change the rule.
        val readId = addRead(item, "2020")
        calls.crossOutRead(readId).applied()
        conflict { calls.moveItem(item, CART, 0) }
        assertEquals(opinion(review = "Slow"), item(item).opinion)
        move(item, onShelf(addShelf()), 0)
        assertEquals(opinion(review = "Slow"), item(item).opinion)
        calls.setOpinion(item, null).applied()
        move(item, CART, index = 0)
        move(item, onShelf(), index = 0)
        assertFalse(item(item).presence.hasOpinion)
    }

    @Test
    fun removesItem() = test {
        val (first, wish, last) = List(3) { add(CART) }
        // The format is no text of the user.
        calls.setFormat(wish, BookFormat.EBOOK).applied()
        calls.removeItem(wish).applied().assertParts(removed = listOf(wish), cart = true)
        assertEquals(listOf(first, last), calls.get().cart.itemIds)
        for (id in listOf(wish, "x")) notFound { calls.removeItem(id) }
    }

    /** Each other book goes through the crate, so one step never deletes a text (P-116). */
    @Test
    fun removesOnlyAnUntouchedItemOfTheCart() = test {
        val withLine = add().also { calls.crossOutRead(addRead(it, "2020")).applied() }
        move(withLine, CART, index = 0)
        val withNotes = add(CART).also { calls.setPrivateNotes(it, "Mine").applied() }
        val withOldNotes = add(CART).also {
            calls.setPrivateNotes(it, "Mine").applied()
            calls.setPrivateNotes(it, null).applied()
        }
        val withRead = add().also { addRead(it, "2020") }
        val withOpinion = add().also { calls.setOpinion(it, opinion(8)).applied() }
        val crated = add(CART).also { calls.putInCrate(it).applied() }
        val before = calls.get()
        for (item in listOf(withLine, withNotes, withOldNotes, withRead, withOpinion, add(), crated)) conflict { calls.removeItem(item) }
        assertEquals(before.items.size + 1, calls.get().items.size)
        assertEquals(before.crate, calls.get().crate)
    }

    // Status and format.

    @Test
    fun setsEveryStatus() = test {
        val item = add()
        for (status in BuiltInStatus.entries - setOf(BuiltInStatus.UNSPECIFIED, BuiltInStatus.WAITING, BuiltInStatus.ENDLESS)) {
            calls.setStatus(item, builtIn(status)).applied()
            assertEquals(builtIn(status), item(item).status)
        }
        val status = addStatus()
        calls.setStatus(item, custom(status.uppercase())).applied()
        assertEquals(custom(status), item(item).status)

        val unspecified = builtIn(BuiltInStatus.UNSPECIFIED)
        for (wrong in listOf(ItemStatus {}, unspecified, builtIn(BuiltInStatus.UNRECOGNIZED(9)))) {
            invalid { calls.setStatus("x", wrong) }
        }
        for (id in listOf("x", "", unknown)) notFound { calls.setStatus(item, custom(id)) }
        notFound { calls.setStatus("x", read) }
    }

    @Test
    fun itemOnCartHasNoStatusAndNoReads() = test {
        val wish = add(CART)
        conflict { calls.setStatus(wish, read) }
        conflict { calls.addRead(wish, content("2020")) }
        for (value in listOf(opinion(8, "Text"), opinion(), null)) conflict { calls.setOpinion(wish, value) }
        assertFalse(calls.get().items.single().presence.hasOpinion)
    }

    @Test
    fun setsAndDeletesFormat() = test {
        for (item in listOf(add(), add(CART))) {
            for (format in listOf(BookFormat.PAPER, BookFormat.EBOOK, BookFormat.AUDIOBOOK)) {
                calls.setFormat(item, format).applied().assertParts(items = listOf(item))
                assertEquals(format, item(item).format)
            }
            calls.setFormat(item, null).applied()
            assertFalse(item(item).presence.hasFormat)
        }
        for (wrong in listOf(BookFormat.UNSPECIFIED, BookFormat.UNRECOGNIZED(9))) {
            invalid { calls.setFormat("x", wrong) }
        }
        notFound { calls.setFormat("x", null) }
    }

    // The opinion.

    @Test
    fun setsAndDeletesTheOpinion() = test {
        val item = add()
        assertFalse(item(item).presence.hasOpinion)
        for (status in listOf(BuiltInStatus.NOT_STARTED, BuiltInStatus.IN_PROGRESS, BuiltInStatus.FINISHED, BuiltInStatus.POSTPONED, BuiltInStatus.DROPPED)) {
            calls.setStatus(item, builtIn(status)).applied()
            calls.setOpinion(item, opinion(16, " Too slow.\nToo long. ")).applied().assertParts(items = listOf(item))
            assertEquals(opinion(16, "Too slow.\nToo long."), item(item).opinion)
            assertEquals(builtIn(status), item(item).status)
            for (empty in listOf(null, opinion(), opinion(review = " \n"))) {
                calls.setOpinion(item, opinion(4)).applied()
                calls.setOpinion(item, empty).applied().assertParts(items = listOf(item))
                assertFalse(item(item).presence.hasOpinion)
            }
        }
        for (quarters in 4..40) {
            calls.setOpinion(item, opinion(quarters)).applied()
            assertEquals(opinion(quarters), item(item).opinion)
        }
        for (id in listOf("x", unknown)) notFound { calls.setOpinion(id, opinion(8)) }
    }

    @Test
    fun readsDoNotChangeTheOpinion() = test {
        val item = add()
        calls.setOpinion(item, opinion(16, "Too slow")).applied()
        val readId = addRead(item, "2020", ratingQuarters = 36)
        assertEquals(opinion(16, "Too slow"), item(item).opinion)
        calls.setOpinion(item, opinion(20)).applied()
        assertEquals(content("2020", 36), item(item).experiences.single().content)
        calls.updateRead(readId, content("2021")).applied()
        calls.crossOutRead(readId).applied()
        assertEquals(opinion(20), item(item).opinion)
        // An item with reads can get an opinion.
        val other = add()
        addRead(other, "2020")
        calls.setOpinion(other, opinion(8)).applied()
        assertEquals(1, item(other).experiences.size)
    }

    @Test
    fun rejectsWrongOpinion() = test {
        val item = add()
        val valid = opinion(40, "ж".repeat(LibraryLimits.REVIEW_MAX_LENGTH))
        calls.setOpinion(item, valid).applied()
        val wrong = listOf(-4, 0, 3, 41, 65_540).map { opinion(it) } +
            opinion(review = "a".repeat(LibraryLimits.REVIEW_MAX_LENGTH + 1)) + opinion(8, "a\u0000")
        for (value in wrong) invalid { calls.setOpinion(item, value) }
        assertEquals(valid, calls.get().items.single().opinion)
    }

    // The private notes.

    @Test
    fun setsChangesAndCrossesOutPrivateNotes() = test {
        for (item in listOf(add(), add(CART))) {
            assertFalse(item(item).presence.hasPrivateNotes)
            val before = item(item)
            calls.setPrivateNotes(item, " Lent to Bob.\n\tAsk in May. ").applied().assertParts(items = listOf(item))
            assertEquals("Lent to Bob.\n\tAsk in May.", item(item).privateNotes)
            calls.setPrivateNotes(item, "Bob has it").applied()
            assertEquals("Bob has it", item(item).privateNotes)
            for (empty in listOf(null, "", " \n")) {
                calls.setPrivateNotes(item, "Text").applied()
                calls.setPrivateNotes(item, empty).applied().assertParts(items = listOf(item))
                for (line in item(item).crossedOut) calls.rubOutLine(line.id).applied()
                assertEquals(before, item(item))
                // The item has no notes to cross out.
                calls.setPrivateNotes(item, empty).applied()
            }
        }
        for (id in listOf("x", unknown)) notFound { calls.setPrivateNotes(id, "Text") }
        assertEquals(emptyList(), storedNotes(client.items.keys))
    }

    @Test
    fun privateNotesStayInEachOtherChange() = test {
        val item = add()
        calls.setPrivateNotes(item, "Mine").applied()
        val second = addShelf()
        val status = addStatus()
        move(item, CART, 0)
        move(item, onShelf(second), 0)
        calls.setFormat(item, BookFormat.PAPER).applied()
        calls.setStatus(item, custom(status)).applied()
        calls.setOpinion(item, opinion(8, "Text")).applied()
        val readId = addRead(item, "2020")
        calls.updateRead(readId, content("2021")).applied()
        calls.crossOutRead(readId).applied()
        calls.deleteStatus(status, BuiltInStatus.FINISHED).applied()
        calls.deleteShelf(second, firstShelf()).applied()
        assertEquals("Mine", item(item).privateNotes)
        // The notes don't keep a book away from the cart.
        calls.setOpinion(item, null).applied()
        move(item, CART, 0)
        assertEquals("Mine", item(item).privateNotes)
    }

    @Test
    fun rejectsWrongPrivateNotes() = test {
        val item = add()
        val longest = "ж".repeat(10_000)
        calls.setPrivateNotes(item, " $longest ").applied()
        for (wrong in listOf(longest + "ж", "a\u0000")) invalid { calls.setPrivateNotes(item, wrong) }
        assertEquals(longest, calls.get().items.single().privateNotes)
    }

    @Test
    fun privateNotesGoAwayWithTheItemAndTheAccount() = test {
        val (removed, kept) = listOf(add(), add(CART))
        for (item in listOf(removed, kept)) calls.setPrivateNotes(item, "Notes").applied()
        assertEquals(setOf(removed, kept), storedNotes(client.items.keys).toSet())
        calls.putInCrate(removed).applied()
        calls.emptyCrate(listOf(removed)).applied()
        assertEquals(listOf(kept), storedNotes(listOf(removed, kept)))

        val other = newAccount()
        val item = other.addItem(CART, 0).itemId
        other.setPrivateNotes(item, "Notes")
        server.execute("DELETE FROM account WHERE id = (SELECT account_id FROM item WHERE id = '$item')")
        assertEquals(listOf(kept), storedNotes(listOf(item, removed, kept)))
    }

    /** Returns the IDs that have a row. */
    private fun storedNotes(items: Collection<String>): List<String> =
        server.select("SELECT item_id FROM private_notes") { it.getString(1) }.filter { it in items }

    // Reads.

    @Test
    fun newReadFinishesUnreadAndReadingBooks() = test {
        val custom = custom(addStatus())
        val postponed = builtIn(BuiltInStatus.POSTPONED)
        val dropped = builtIn(BuiltInStatus.DROPPED)
        val expected = listOf(
            unread to read,
            builtIn(BuiltInStatus.IN_PROGRESS) to read,
            read to read,
            postponed to postponed,
            dropped to dropped,
            custom to custom,
        )
        for ((before, after) in expected) {
            val item = add()
            calls.setStatus(item, before).applied()
            val added = calls.addRead(item, content("2020"))
            added.change.applied().assertParts(items = listOf(item))
            assertEquals(after, item(item).status)
        }
    }

    @Test
    fun returnsNewestReadFirst() = test {
        val item = add()
        val march = addRead(item, "2020-03")
        val year = addRead(item, "2020")
        val day = addRead(item, "2020-03-01")
        val old = addRead(item, "2019-12-31")
        val secondMarch = addRead(item, "2020-03")
        assertEquals(listOf(day, secondMarch, march, year, old), item(item).experiences.map { it.id })

        calls.updateRead(old, content("2020-03")).applied()
        assertEquals(listOf(day, secondMarch, old, march, year), item(item).experiences.map { it.id })
    }

    @Test
    fun readWithoutADateIsTheOldest() = test {
        val item = add()
        val first = addRead(item, null)
        assertEquals(content(null), item(item).experiences.single().content)
        val old = addRead(item, "0001")
        val second = addRead(item, null)
        assertEquals(listOf(old, second, first), item(item).experiences.map { it.id })
        calls.updateRead(old, content(null)).applied()
        assertEquals(listOf(second, old, first), item(item).experiences.map { it.id })
        // The library after a new start has the same order.
        assertEquals(item(item), calls.get().items.single { it.id == item })
    }

    @Test
    fun updateAndCrossOutOfReadKeepStatus() = test {
        val item = add()
        val readId = addRead(item, "2020", ratingQuarters = 32, review = " Good.\nVery. ")
        assertEquals(content("2020", 32, "Good.\nVery."), item(item).experiences.single().content)
        calls.setStatus(item, unread).applied()

        calls.updateRead(readId, content("2021", review = " ")).applied().assertParts(items = listOf(item))
        assertEquals(content("2021"), item(item).experiences.single().content)
        assertEquals(unread, item(item).status)

        calls.setStatus(item, read).applied()
        calls.crossOutRead(readId).applied().assertParts(items = listOf(item))
        assertEquals(emptyList(), item(item).experiences)
        assertEquals(read, item(item).status)
        for (id in listOf(readId, "x")) {
            notFound { calls.crossOutRead(id) }
            notFound { calls.updateRead(id, content("2021")) }
        }
    }

    @Test
    fun savesEachRating() = test {
        val item = add()
        val readId = addRead(item, "2020")
        for (quarters in 4..40) {
            calls.updateRead(readId, content("2020", quarters)).applied()
            assertEquals(content("2020", quarters), item(item).experiences.single().content)
        }
    }

    @Test
    fun rejectsWrongRead() = test {
        val item = add()
        val readId = addRead(item, "9999-12-31", ratingQuarters = 40, review = "ж".repeat(LibraryLimits.REVIEW_MAX_LENGTH))
        val wrong = listOf(
            content(""),
            content("2020-02-30"),
            content("0000"),
            content("2020", ratingQuarters = -4),
            content("2020", ratingQuarters = 0),
            content("2020", ratingQuarters = 3),
            content("2020", ratingQuarters = 41),
            // As a smallint, this number is 4.
            content("2020", ratingQuarters = 65_540),
            content("2020", review = "a".repeat(LibraryLimits.REVIEW_MAX_LENGTH + 1)),
            content("2020", review = "a\u0000"),
        )
        for (read in wrong) {
            invalid { calls.addRead(item, read) }
            invalid { calls.updateRead(readId, read) }
        }
    }

    // Shelves.

    @Test
    fun createsAndMovesShelves() = test {
        val a = firstShelf()
        val b = addShelf()
        val created = calls.createShelf(" S ", 0)
        val c = created.shelfId
        created.change.applied().assertParts(shelves = listOf(c), order = true)
        assertEquals("S", client.shelves.first().name)
        assertEquals(listOf(c, a, b), client.shelves.map { it.id })
        calls.moveShelf(c, 1).applied().assertParts(order = true)
        assertEquals(listOf(a, c, b), client.shelves.map { it.id })
        calls.moveShelf(a, 100).applied()
        assertEquals(listOf(c, b, a), client.shelves.map { it.id })

        invalid { calls.createShelf("S", -1) }
        invalid { calls.createShelf(" ", 0) }
        invalid { calls.moveShelf("x", -1) }
        notFound { calls.moveShelf("x", 0) }
    }

    @Test
    fun renamesShelf() = test {
        val item = add()
        calls.renameShelf(firstShelf(), " Poetry ").applied().assertParts(shelves = listOf(firstShelf()))
        assertEquals("Poetry", client.shelves.single().name)
        assertEquals(listOf(item), client.shelves.single().itemIds)
        invalid { calls.renameShelf("x", " ") }
        invalid { calls.renameShelf(firstShelf(), "a".repeat(LibraryLimits.SHELF_NAME_MAX_LENGTH + 1)) }
        notFound { calls.renameShelf("x", "Poetry") }
    }

    @Test
    fun reordersShelfWithAllItemsOnly() = test {
        val (a, b, c) = List(3) { add() }
        val wish = add(CART)
        calls.reorderShelf(firstShelf(), listOf(c, a, b)).applied().assertParts(shelves = listOf(firstShelf()))
        assertEquals(listOf(c, a, b), itemsOf(firstShelf()))
        val wrong = listOf(listOf(a, b), listOf(a, b, b), listOf(a, b, c, c), listOf(a, b, "x"), listOf(a, b, wish))
        for (order in wrong + listOf(emptyList())) conflict { calls.reorderShelf(firstShelf(), order) }
        notFound { calls.reorderShelf("x", emptyList()) }
    }

    @Test
    fun deletesShelfAndMovesItems() = test {
        val a = firstShelf()
        val b = addShelf()
        val onB = add(shelf(b))
        val (first, second) = List(2) { add(shelf(a)) }
        addRead(first, "2020")

        conflict { calls.deleteShelf(a) }
        conflict { calls.deleteShelf(a, " ") }
        for (same in listOf(a, a.uppercase(), " $a ")) invalid { calls.deleteShelf(a, same) }
        invalid { calls.deleteShelf("x", "x") }
        notFound { calls.deleteShelf(a, "x") }
        notFound { calls.deleteShelf("x", b) }
        calls.deleteShelf(a, b).applied()
            .assertParts(items = listOf(first, second), shelves = listOf(b), order = true)
        assertEquals(listOf(b), client.shelves.map { it.id })
        assertEquals(listOf(onB, first, second), itemsOf(b))
        assertEquals(shelf(b), item(first).place)
    }

    @Test
    fun deletesEmptyShelfButNotTheOnlyShelf() = test {
        val a = firstShelf()
        val b = addShelf(0)
        val c = addShelf()
        calls.deleteShelf(b).applied().assertParts(order = true)
        calls.deleteShelf(c, a).applied().assertParts(order = true)
        assertEquals(listOf(a), client.shelves.map { it.id })
        conflict { calls.deleteShelf(a) }
        notFound { calls.deleteShelf(a, b) }
        notFound { calls.deleteShelf(b) }
    }

    // Custom statuses.

    @Test
    fun managesCustomStatuses() = test {
        val created = calls.createStatus(" Lent ", "#AABBCC")
        created.change.applied().assertParts(statuses = true)
        val first = created.statusId
        val second = addStatus("Lent", "#000000")
        calls.updateStatus(first, "Gift", "#FFFFFF").applied().assertParts(statuses = true)
        assertEquals(listOf(first to "Gift", second to "Lent"), client.statuses.map { it.id to it.name })
        assertEquals(CustomStatus {
            id = first
            name = "Gift"
            color = "#ffffff"
        }, client.statuses.first())
        invalid { calls.createStatus("", "#000000") }
        invalid { calls.createStatus("A", "red") }
        invalid { calls.updateStatus("x", "A", "red") }
        notFound { calls.updateStatus("x", "A", "#000000") }
    }

    @Test
    fun replacesDeletedCustomStatus() = test {
        val status = addStatus()
        val (lent, other) = List(2) { add() }
        calls.setStatus(lent, custom(status)).applied()
        addRead(lent, "2020")

        invalid { calls.deleteStatus("x", BuiltInStatus.UNSPECIFIED) }
        calls.deleteStatus(status, BuiltInStatus.DROPPED).applied().assertParts(items = listOf(lent), statuses = true)
        assertEquals(builtIn(BuiltInStatus.DROPPED), item(lent).status)
        assertEquals(unread, item(other).status)
        assertEquals(emptyList(), client.statuses)
        notFound { calls.deleteStatus(status, BuiltInStatus.FINISHED) }
        calls.deleteStatus(addStatus(), BuiltInStatus.FINISHED).applied().assertParts(statuses = true)
    }

    @Test
    fun limitsCustomStatuses() = test {
        repeat(LibraryLimits.MAX_CUSTOM_STATUSES) { addStatus() }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { calls.createStatus("A", "#aabbcc") }
        invalid { calls.createStatus("", "#aabbcc") }
    }

    // Revisions and the order of the checks.

    @Test
    fun revisionIncreasesByOneForEachStoredChange() = test {
        assertEquals(0, client.revision)
        val item = add()
        assertEquals(1, client.revision)
        // The same value again also counts.
        assertEquals(2, calls.setStatus(item, unread).applied().revision)
        assertEquals(3, move(item, onShelf(), 0).revision)
        notFound { calls.setStatus("x", unread) }
        assertEquals(3, calls.get().revision)
    }

    @Test
    fun reportsFirstErrorInDocumentedOrder() = test {
        val wish = add(CART)
        // A wrong value and an unknown ID.
        invalid { calls.addRead("x", content("2020", ratingQuarters = 41)) }
        invalid { calls.updateRead("x", content("2020", ratingQuarters = 41)) }
        invalid { calls.moveItem("x", CART, -1) }
        invalid { calls.setPrivateNotes("x", "a\u0000") }
        // A wrong value and a wrong state.
        invalid { calls.addRead(wish, content("tomorrow")) }
        invalid { calls.setOpinion(wish, opinion(41)) }
        // An unknown ID and a wrong state.
        notFound { calls.setStatus(wish, custom("x")) }
        notFound { calls.deleteShelf(firstShelf(), "x") }
    }

    // Accounts.

    @Test
    fun rejectsUnknownAccountInEveryCall() = test {
        for (account in listOf(unknown, "x", "")) with(AccountCalls(server.library, account)) {
            val item = "x"
            val calls = listOf<suspend () -> Unit>(
                { get() },
                { addItem(CART, 0) },
                { createShelf("S", 0) },
                { createStatus("A", "#aabbcc") },
                { emptyCrate(listOf(item)) },
            ) + entityCalls(item, item, item, item, item)
            assertEquals(1, calls.map { notFound(it) }.distinct().size)
            invalid { createShelf("", 0) }
        }
    }

    @Test
    fun entitiesOfAnotherAccountDoNotExist() = test {
        val item = add()
        calls.crossOutRead(addRead(item, "2019")).applied()
        val line = item(item).crossedOut.single().id
        val readId = addRead(item, "2020")
        val status = addStatus()
        val bob = newAccount()
        val before = ClientLibrary(bob.get())
        val own = bob.entityCalls(item, readId, firstShelf(), status, line).map { notFound(it) }
        val none = bob.entityCalls(unknown, unknown, unknown, unknown, unknown).map { notFound(it) }
        assertEquals(none, own)
        notFound { bob.addItem(onShelf(), 0) }
        assertEquals(before, ClientLibrary(bob.get()))

        // The second ID of a call.
        val bobsItem = bob.addItem(CART, 0, item(item).recordId).itemId
        notFound { bob.moveItem(bobsItem, onShelf(), 0) }
        bob.moveItem(bobsItem, shelf(before.shelves.single().id), 0)
        notFound { bob.setStatus(bobsItem, custom(status)) }
        val second = bob.createShelf("S", 0).shelfId
        notFound { bob.deleteShelf(second, firstShelf()) }
        conflict { bob.reorderShelf(before.shelves.single().id, listOf(item)) }
    }

    private fun AccountCalls.entityCalls(item: String, read: String, shelf: String, status: String, line: String) =
        listOf<suspend () -> Unit>(
            { moveItem(item, CART, 0) },
            { removeItem(item) },
            { putInCrate(item, emptyList()) },
            { setStatus(item, unread) },
            { setFormat(item, null) },
            { setOpinion(item, opinion(8), seen = null) },
            { setPrivateNotes(item, "Text", seen = null) },
            { addRead(item, content("2020")) },
            { updateRead(read, content("2020"), content("2020")) },
            { crossOutRead(read) },
            { restoreLine(line) },
            { rubOutLine(line) },
            { renameShelf(shelf, "S") },
            { moveShelf(shelf, 0) },
            { reorderShelf(shelf, listOf(item)) },
            { deleteShelf(shelf) },
            { updateStatus(status, "A", "#aabbcc") },
            { deleteStatus(status, BuiltInStatus.FINISHED) },
        )

    // Changes at the same time.

    @Test
    fun parallelChangesKeepRevisionAndPositions() = test {
        val other = addShelf()
        val items = List(12) { add() }
        val start = client.revision

        val changes = inParallel(60) { index ->
            val item = items[index % items.size]
            when (index % 5) {
                0 -> calls.addItem(if (index % 2 == 0) onShelf() else CART, index % 7).change
                1 -> calls.moveItem(item, onShelf(other), index % 4)
                2 -> calls.moveItem(item, onShelf(), index % 4)
                3 -> calls.setStatus(item, read)
                else -> calls.createShelf("S", index % 3).change
            }
        }.sortedBy { it.revision }
        assertEquals((1..60L).map { start + it }, changes.map { it.revision })
        // In the order of the revisions, the changes give the stored library.
        for (change in changes) change.applied()

        val account = client.items.keys.first()
        val positions = server.select(
            "SELECT shelf_id, position FROM item " +
                "WHERE account_id = (SELECT account_id FROM item WHERE id = '$account') ORDER BY position",
        ) { it.getString(1) to it.getInt(2) }.groupBy({ it.first }, { it.second })
        for ((_, list) in positions) assertEquals(list.indices.toList(), list)
    }

    @Test
    fun parallelAddOfOneEditionCreatesOneItem() = test {
        val edition = Uuid.random().toString()
        val results = inParallel(10) { runCatching { calls.addItem(if (it % 2 == 0) CART else onShelf(), 0, edition) } }
        results.mapNotNull { it.getOrNull() }.single().change.applied()
        val codes = results.mapNotNull { (it.exceptionOrNull() as GrpcStatusException?)?.status?.statusCode }
        assertEquals(List(9) { GrpcStatusCode.ALREADY_EXISTS }, codes)
        assertEquals(1, client.items.size)
    }

    @Test
    fun libraryAndRevisionAreFromTheSameMoment() = test {
        // The revision is the number of items, because each change adds one item.
        coroutineScope {
            val writes = async { repeat(60) { add(index = 0) } }
            while (writes.isActive) {
                val library = calls.get()
                assertEquals(library.revision, library.items.size.toLong())
                assertEquals(library.items.map { it.id }.toSet(), library.shelves.single().itemIds.toSet())
            }
            writes.await()
        }
    }

    @Test
    fun changeThatFailsAtCommitRunsOnce() = TestServer().use { server ->
        runBlocking {
            val calls = AccountCalls(server.library, server.register("ann").account.id)
            // A rollback doesn't reset a sequence, so it counts the attempts.
            server.execute("CREATE SEQUENCE attempts")
            server.execute(
                "CREATE FUNCTION fail_commit() RETURNS trigger LANGUAGE plpgsql AS " +
                    "'BEGIN PERFORM nextval(''attempts''); RAISE EXCEPTION ''No commit''; END'",
            )
            server.execute(
                "CREATE CONSTRAINT TRIGGER fail_commit AFTER INSERT ON item " +
                    "DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fail_commit()",
            )
            assertStatus(GrpcStatusCode.INTERNAL) { calls.addItem(CART, 0) }
            val attempts = server.select("SELECT last_value, is_called FROM attempts") {
                it.getInt(1) to it.getBoolean(2)
            }
            assertEquals(listOf(1 to true), attempts)
            assertEquals(0, calls.get().revision)
            assertEquals(0, calls.get().items.size)
        }
    }

    // The constraints of the database.

    @Test
    fun databaseRejectsBrokenInvariants() = test {
        val item = add()
        val second = add()
        val wish = add(CART)
        val readId = addRead(item, "2020")
        val status = addStatus()
        val bob = newAccount()
        val bobsShelf = bob.get().shelves.single().id
        val statements = listOf(
            "UPDATE item SET record_id = (SELECT record_id FROM item WHERE id = '$second') WHERE id = '$item'",
            "UPDATE item SET position = 1 WHERE id = '$item'",
            "UPDATE item SET position = -1 WHERE id = '$item'",
            "UPDATE item SET shelf_id = NULL WHERE id = '$item'",
            "UPDATE item SET shelf_id = '$bobsShelf' WHERE id = '$item'",
            "UPDATE item SET built_in_status = NULL WHERE id = '$item'",
            "UPDATE item SET custom_status_id = '$status' WHERE id = '$item'",
            "UPDATE experience SET rating_quarters = 3 WHERE id = '$readId'",
            "UPDATE experience SET rating_quarters = 41 WHERE id = '$readId'",
            "UPDATE experience SET date = '2020-3' WHERE id = '$readId'",
            "UPDATE experience SET date = '' WHERE id = '$readId'",
            "UPDATE item SET opinion_rating_quarters = 3 WHERE id = '$second'",
            "UPDATE item SET opinion_rating_quarters = 41 WHERE id = '$second'",
            "UPDATE item SET opinion_review = '' WHERE id = '$second'",
            // An item on the cart has no opinion.
            "UPDATE item SET opinion_rating_quarters = 8 WHERE id = '$wish'",
            "UPDATE item SET opinion_review = 'Text' WHERE id = '$wish'",
            "DELETE FROM shelf WHERE id = '${firstShelf()}'",
        )
        for (sql in statements) {
            val failure = runCatching { server.execute(sql) }.exceptionOrNull()
            // The class 23 is a violation of a constraint.
            assertTrue((failure as? java.sql.SQLException)?.sqlState?.startsWith("23") == true, "$sql: $failure")
        }
    }
}
