package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.library.v1.BookFormat
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.FindUsedRecordsRequest
import io.github.mr3zee.artlibrary.library.v1.ItemKind
import io.github.mr3zee.artlibrary.library.v1.OpenedWing
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.invoke
import java.util.concurrent.atomic.AtomicInteger
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue
import kotlin.uuid.Uuid
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import org.junit.jupiter.api.AfterAll
import io.github.mr3zee.artlibrary.domain.Wing as Wings

private const val MARKER = "Canaryfilm"

/** The rooms of a library: opening, order, the kinds of each room, its own counters, and what friends see. */
class WingsTest {
    companion object {
        private val server = TestServer(instanceWings = Wings.entries.toSet())
        private val accounts = AtomicInteger()

        @AfterAll
        @JvmStatic
        fun stop() = server.close()
    }

    private lateinit var account: String
    private lateinit var books: AccountCalls
    private lateinit var films: AccountCalls

    private fun test(block: suspend () -> Unit) = runBlocking {
        account = server.register("wings${accounts.incrementAndGet()}").account.id
        books = AccountCalls(server.library, account)
        films = AccountCalls(server.library, account, Wing.VIDEO)
        sharing(Wing.BOOKS).confirm()
        block()
    }

    private suspend fun conflict(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.FAILED_PRECONDITION, call)
    private suspend fun invalid(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.INVALID_ARGUMENT, call)
    private suspend fun AccountCalls.firstShelf() = shelf(get().shelves.first().id)
    private fun sharing(wing: Wing) = SharingCalls(server.sharing, account, wing)
    private fun List<OpenedWing>.order() = map { it.wing }

    private suspend fun revisions() = listOf(books, films).map { it.get().revision }
    private fun counters() = server.select("SELECT sharing_counter FROM wing_state WHERE account_id = '$account' ORDER BY wing") { it.getLong(1) }

    // Opening and order.

    @Test
    fun aNewAccountHasNoWing() = test {
        val calls = AccountCalls(server.library, server.registerWithoutWing("wings${accounts.incrementAndGet()}").account.id)
        assertEquals(emptyList(), calls.wings())
        assertEquals(listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES), calls.openableWings())
        assertStatus(GrpcStatusCode.NOT_FOUND) { calls.get() }
        assertEquals(emptyList(), calls.reorderWings(emptyList()))
    }

    /** The reader chooses the first room. Friends see each room as soon as it exists (P-163). */
    @Test
    fun anyWingCanBeTheFirstOne() = runBlocking {
        for (wing in listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES)) {
            val calls = AccountCalls(server.library, server.registerWithoutWing("wings${accounts.incrementAndGet()}").account.id, wing)
            assertEquals(listOf(wing to true), calls.openWing().map { it.wing to it.shared })
            assertEquals(1, calls.get().shelves.size)
            assertEquals(listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES) - wing, calls.openableWings())
            if (wing != Wing.BOOKS) assertEquals(listOf(true, true), calls.openWing(Wing.BOOKS).map { it.shared })
        }
    }

    @Test
    fun anOpenedWingIsLastAndHasOneShelf() = test {
        val opened = films.openWing()
        assertEquals(listOf(Wing.BOOKS to true, Wing.VIDEO to true), opened.map { it.wing to it.shared })
        assertEquals(opened, books.wings())
        val library = films.get()
        assertEquals(Wing.VIDEO, library.wing)
        assertEquals(listOf("My films"), library.shelves.map { it.name })
        assertEquals(0, library.items.size + library.cart.itemIds.size + library.crate.items.size)
        assertEquals(listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES), films.openWing(Wing.GAMES).order())
    }

    @Test
    fun openingAWingTwiceChangesNothing() = test {
        films.openWing()
        films.addItem(films.firstShelf(), 0)
        val before = films.get()
        val wings = films.wings()
        inParallel(5) { assertEquals(wings, films.openWing()) }
        assertEquals(before, films.get())
    }

    @Test
    fun parallelOpeningMakesOneWing() = test {
        inParallel(8) { films.openWing(if (it % 2 == 0) Wing.VIDEO else Wing.GAMES) }
        assertEquals(setOf(Wing.VIDEO, Wing.GAMES), films.wings().order().drop(1).toSet())
        assertEquals(3, films.wings().size)
        assertEquals(1, films.get().shelves.size)
    }

    @Test
    fun aWingThatIsNotOpenedIsRefused() = test {
        val messages = listOf<suspend () -> Unit>(
            { films.get() }, { films.addItem(CART, 0) }, { films.createShelf("S", 0) }, { films.createStatus("Lent", "#aabbcc") },
        ).map { assertStatus(GrpcStatusCode.NOT_FOUND, it) }
        assertEquals(setOf<String?>("This doesn't exist."), messages.toSet())
        val unknown = AccountCalls(server.library, Uuid.random().toString(), Wing.VIDEO)
        for (call in listOf<suspend () -> Unit>({ unknown.get() }, { unknown.wings() }, { unknown.openWing() })) {
            assertStatus(GrpcStatusCode.NOT_FOUND, call)
        }
    }

    @Test
    fun aRequestWithoutAWingOrAKindIsInvalid() = test {
        val none = AccountCalls(server.library, account, Wing.UNSPECIFIED)
        invalid { none.get() }
        invalid { none.openWing() }
        invalid { none.createShelf("S", 0) }
        invalid { none.createStatus("Lent", "#aabbcc") }
        invalid { books.addItem(CART, 0, itemKind = ItemKind.UNSPECIFIED) }
        invalid { books.reorderWings(listOf(Wing.UNSPECIFIED)) }
    }

    @Test
    fun aWingThatTheInstanceDoesNotHaveStaysClosed() = runBlocking {
        TestServer().use { small ->
            val id = small.register("ann").account.id
            val calls = AccountCalls(small.library, id, Wing.VIDEO)
            assertEquals("This doesn't exist.", assertStatus(GrpcStatusCode.NOT_FOUND) { calls.openWing() })
            assertEquals(emptyList(), calls.openableWings())
            // The administrator closed a wing: it keeps its data, and nobody gets it.
            small.execute("INSERT INTO wing_state (account_id, wing, position, is_shared) VALUES ('$id', 'VIDEO', 1, true)")
            assertStatus(GrpcStatusCode.NOT_FOUND) { calls.get() }
            assertEquals(listOf(Wing.BOOKS), calls.wings().order())
            SharingCalls(small.sharing, id).confirm()
            assertEquals(0, SharingCalls(small.sharing, id, Wing.VIDEO).outline().outline.shelves.size)
            assertEquals(listOf(Wing.BOOKS), calls.reorderWings(listOf(Wing.BOOKS)).order())
        }
    }

    @Test
    fun theOwnerOrdersTheWings() = test {
        films.openWing()
        films.openWing(Wing.GAMES)
        val order = listOf(Wing.GAMES, Wing.BOOKS, Wing.VIDEO)
        val before = counters()
        assertEquals(order, films.reorderWings(order).order())
        assertEquals(order, films.wings().order())
        assertEquals(before.map { it + 1 }, counters())
        assertEquals(listOf(0L, 0L), revisions())
        for (wrong in listOf(emptyList(), order.take(2), order + Wing.BOOKS, listOf(Wing.GAMES, Wing.GAMES, Wing.VIDEO))) {
            conflict { films.reorderWings(wrong) }
        }
        assertEquals(order, films.wings().order())
    }

    // The kinds.

    @Test
    fun eachKindGoesOnlyOnTheShelvesOfItsWing() = test {
        films.openWing()
        films.openWing(Wing.GAMES)
        val games = AccountCalls(server.library, account, Wing.GAMES)
        val kinds = mapOf(books to setOf(ItemKind.BOOK), films to setOf(ItemKind.FILM, ItemKind.SERIES), games to setOf(ItemKind.GAME))
        for ((calls, own) in kinds) for (kind in kinds.values.flatten()) {
            val shelf = calls.firstShelf()
            if (kind in own) assertEquals(kind, calls.addItem(shelf, 0, itemKind = kind).change.items.single().kind)
            else assertStatus(GrpcStatusCode.NOT_FOUND) { calls.addItem(shelf, 0, itemKind = kind) }
        }
        assertEquals(listOf(1, 2, 1), listOf(books, films, games).map { it.get().items.size })
    }

    @Test
    fun nothingMovesToAnotherWing() = test {
        films.openWing()
        val film = films.addItem(films.firstShelf(), 0).itemId
        val book = books.addItem(books.firstShelf(), 0).itemId
        val status = books.createStatus("Lent", "#aabbcc").statusId
        val second = films.createShelf("Second", 1).shelfId
        val before = listOf(books.get(), films.get())
        assertStatus(GrpcStatusCode.NOT_FOUND) { films.moveItem(film, books.firstShelf(), 0) }
        assertStatus(GrpcStatusCode.NOT_FOUND) { books.moveItem(book, films.firstShelf(), 0) }
        assertStatus(GrpcStatusCode.NOT_FOUND) { films.setStatus(film, custom(status)) }
        assertStatus(GrpcStatusCode.NOT_FOUND) { films.deleteShelf(second, books.get().shelves.single().id) }
        assertEquals(before, listOf(books.get(), films.get()))
    }

    @Test
    fun theSameRecordIdIsOneItemOfEachKind() = test {
        films.openWing()
        val record = Uuid.random().toString()
        books.addItem(CART, 0, record)
        films.addItem(CART, 0, record)
        films.addItem(CART, 0, record, ItemKind.SERIES)
        for (kind in listOf(ItemKind.BOOK, ItemKind.FILM)) {
            assertStatus(GrpcStatusCode.ALREADY_EXISTS) { films.addItem(CART, 0, record, kind) }
        }
    }

    /** The catalog deletes the manual records of a deleted account, except for the ones in this answer. */
    @Test
    fun aRecordOfEachKindIsUsedWhileAnotherAccountHasIt() = test {
        val other = server.register("wings${accounts.incrementAndGet()}").account.id
        val kinds = listOf(Wing.BOOKS to ItemKind.BOOK, Wing.VIDEO to ItemKind.FILM, Wing.VIDEO to ItemKind.SERIES, Wing.GAMES to ItemKind.GAME)
        val shared = kinds.map { Uuid.random().toString() }
        val own = kinds.map { Uuid.random().toString() }
        val itemsOfOther = kinds.mapIndexed { index, (wing, kind) ->
            val calls = AccountCalls(server.library, account, wing).also { it.openWing() }
            for (record in listOf(shared[index], own[index])) calls.addItem(CART, 0, record, kind)
            val othersCalls = AccountCalls(server.library, other, wing).also { it.openWing() }
            othersCalls to othersCalls.addItem(CART, 0, shared[index], kind).itemId
        }
        suspend fun used() = server.administration.findUsedRecords(FindUsedRecordsRequest { recordIds = shared + own }).usedRecordIds.toSet()
        assertEquals((shared + own).toSet(), used())

        server.execute("DELETE FROM account WHERE id = '$account'")
        assertEquals(shared.toSet(), used())
        // An item in the crate can come back, so it still needs its record.
        for ((calls, item) in itemsOfOther) calls.putInCrate(item)
        assertEquals(shared.toSet(), used())
        for ((calls, item) in itemsOfOther) calls.emptyCrate(listOf(item))
        assertEquals(emptySet(), used())
    }

    @Test
    fun onlyABookHasAFormat() = test {
        films.openWing()
        val film = films.addItem(films.firstShelf(), 0).itemId
        assertEquals("Only a book has a format.", conflict { films.setFormat(film, BookFormat.PAPER) })
    }

    @Test
    fun theDatabaseKeepsTheWingsApart() = test {
        films.openWing()
        val film = films.addItem(films.firstShelf(), 0).itemId
        val bookShelf = books.get().shelves.single().id
        val status = books.createStatus("Lent", "#aabbcc").statusId
        val statements = listOf(
            "UPDATE item SET shelf_id = '$bookShelf' WHERE id = '$film'",
            "UPDATE item SET built_in_status = NULL, custom_status_id = '$status' WHERE id = '$film'",
            "UPDATE item SET kind = 'BOOK' WHERE id = '$film'",
            "UPDATE item SET kind = 'GAME', wing = 'GAMES' WHERE id = '$film'",
            "UPDATE item SET format = 'PAPER' WHERE id = '$film'",
            "UPDATE wing_state SET position = 0 WHERE account_id = '$account'",
        )
        for (sql in statements) {
            val failure = runCatching { server.execute(sql) }.exceptionOrNull()
            assertTrue((failure as? java.sql.SQLException)?.sqlState?.startsWith("23") == true, "$sql: $failure")
        }
    }

    // Each wing has its own cart, crate, statuses, and counters.

    @Test
    fun aChangeInOneWingLeavesTheOtherOne() = test {
        films.openWing()
        val shelf = books.firstShelf()
        repeat(3) { books.addItem(shelf, 0) }
        books.addItem(CART, 0)
        val library = books.get()
        val answers = sharing(Wing.BOOKS).answersForFriends()
        val counter = sharing(Wing.BOOKS).counter()
        val actions = RandomOwner(Random(1), films, sharing(Wing.VIDEO))
        var switches = 0
        repeat(300) { if (actions.act() == "switch") switches++ }
        assertEquals(library, books.get())
        assertEquals(counter + switches, sharing(Wing.BOOKS).counter())
        assertTrue(films.get().revision > 100)
        sharing(Wing.BOOKS).setSwitches(switches())
        assertEquals(answers, sharing(Wing.BOOKS).answersForFriends())
    }

    @Test
    fun eachWingHasItsOwnCounters() = test {
        films.openWing()
        val (revision, counter) = revisions() to counters()
        val film = films.addItem(films.firstShelf(), 0).itemId
        assertEquals(revision.zip(listOf(0L, 1L), Long::plus), revisions())
        assertEquals(counter.zip(listOf(0L, 1L), Long::plus), counters())
        books.addItem(CART, 0)
        assertEquals(revision.zip(listOf(1L, 1L), Long::plus), revisions())
        assertEquals(counter.zip(listOf(1L, 1L), Long::plus), counters())
        // Friends can't see the notes.
        films.setPrivateNotes(film, "Notes")
        assertEquals(revision.zip(listOf(1L, 2L), Long::plus), revisions())
        assertEquals(counter.zip(listOf(1L, 1L), Long::plus), counters())
        // The switches are for all wings.
        sharing(Wing.BOOKS).setSwitches(switches(dates = false))
        assertEquals(revision.zip(listOf(1L, 2L), Long::plus), revisions())
        assertEquals(counter.zip(listOf(2L, 2L), Long::plus), counters())
    }

    @Test
    fun eachWingHasItsOwnCrateAndCart() = test {
        films.openWing()
        val wishes = listOf(books, films).map { it.addItem(CART, 0).itemId }
        val items = listOf(books, films).map { it.addItem(it.firstShelf(), 0).itemId }
        for ((calls, item) in listOf(books, films).zip(items)) calls.putInCrate(item, emptyList())
        assertEquals(wishes, listOf(books, films).map { it.get().cart.itemIds.single() })
        assertEquals(items, listOf(books, films).map { it.get().crate.items.single().item.id })
        // The crate of the books doesn't have the film.
        conflict { books.emptyCrate(items) }
        books.emptyCrate(items.take(1))
        assertEquals(items.drop(1), films.get().crate.items.map { it.item.id })
    }

    // Friends.

    /** Puts [MARKER] into each text of the wing that friends see. */
    private suspend fun AccountCalls.addMarkedItem(): String {
        val item = addItem(firstShelf(), 0).itemId
        setStatus(item, custom(createStatus("$MARKER status", "#aabbcc").statusId))
        addRead(item, content("2020", 40, "$MARKER review"))
        renameShelf(get().shelves.first().id, "$MARKER shelf")
        addItem(CART, 0)
        return item
    }

    @Test
    fun aVisitToOneWingNeverShowsAnotherOne() = test {
        films.openWing()
        val book = books.addItem(books.firstShelf(), 0).itemId
        val before = sharing(Wing.BOOKS).visit()
        films.addMarkedItem()
        val film = films.get()
        val after = sharing(Wing.BOOKS).visit()
        assertEquals(before.library, after.library)
        assertEquals(before.version, after.version)
        assertEquals(listOf(book), after.library.items.map { it.id })
        val text = after.library.toString() + after.outline.outline
        for (secret in film.items.map { it.id } + film.shelves.map { it.id } + MARKER) assertFalse(secret in text)
        // The other wing has it.
        assertTrue(MARKER in sharing(Wing.VIDEO).visit().library.toString())
        // An item of another wing is unknown, as an item that doesn't exist.
        assertEquals(sharing(Wing.BOOKS).items(Uuid.random().toString()), sharing(Wing.BOOKS).items(film.items.first().id))
    }

    /** For a friend, these are one case: not opened, closed, not in the instance, and a value that this release doesn't know (P-046). */
    @Test
    fun allWingsThatFriendsDoNotSeeGiveOneAnswer() = test {
        val unknownItem = Uuid.random().toString()
        suspend fun answers(wing: Wing) = with(sharing(wing)) { listOf(outline(), items(), items(unknownItem), items("x"), counter()) }
        val notOpened = answers(Wing.VIDEO)
        assertEquals(listOf(Wing.BOOKS), sharing(Wing.VIDEO).outline().outline.sharedWings)
        assertEquals(0L, sharing(Wing.VIDEO).counter())
        assertEquals(notOpened, answers(Wing.GAMES))
        assertEquals(notOpened, answers(Wing.UNSPECIFIED))
        films.openWing()
        val item = films.addMarkedItem()
        assertNotEquals(notOpened, answers(Wing.VIDEO))
        assertEquals(films.get().items.single { it.id == item }.recordId, sharing(Wing.VIDEO).record(item))
        assertEquals(1, sharing(Wing.BOOKS).settings().reviewCount)

        sharing(Wing.VIDEO).setShared(false)
        assertEquals(notOpened, answers(Wing.VIDEO))
        assertEquals(notOpened, answers(Wing.GAMES))
        assertEquals(notOpened[2], sharing(Wing.VIDEO).items(item))
        assertEquals(
            assertStatus(GrpcStatusCode.NOT_FOUND) { sharing(Wing.VIDEO).record(unknownItem) },
            assertStatus(GrpcStatusCode.NOT_FOUND) { sharing(Wing.VIDEO).record(item) },
        )
        assertEquals(0, sharing(Wing.BOOKS).settings().reviewCount)
    }

    @Test
    fun aWingThatTheInstanceDoesNotHaveGivesTheAnswerOfAWingThatIsNotOpened() = runBlocking {
        TestServer().use { small ->
            val id = small.register("ann").account.id
            SharingCalls(small.sharing, id).confirm()
            suspend fun answers(wing: Wing) = with(SharingCalls(small.sharing, id, wing)) { listOf(outline(), items(), items("x"), counter()) }
            val notOpened = answers(Wing.VIDEO)
            small.execute("INSERT INTO wing_state (account_id, wing, position, is_shared) VALUES ('$id', 'VIDEO', 1, true)")
            assertEquals(notOpened, answers(Wing.VIDEO))
            assertEquals(notOpened, answers(Wing.UNSPECIFIED))
        }
    }

    /** The list has the shared wings in the order of the rooms. It never tells that there is another one. */
    @Test
    fun friendsGetTheListOfTheSharedWings() = test {
        suspend fun lists() = listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES).map { sharing(it).outline().outline.sharedWings }
        fun everywhere(vararg wings: Wing) = List(3) { wings.toList() }
        films.openWing()
        films.openWing(Wing.GAMES)
        assertEquals(everywhere(Wing.BOOKS, Wing.VIDEO, Wing.GAMES), lists())
        films.reorderWings(listOf(Wing.GAMES, Wing.VIDEO, Wing.BOOKS))
        assertEquals(everywhere(Wing.GAMES, Wing.VIDEO, Wing.BOOKS), lists())
        val books = sharing(Wing.BOOKS).visit()
        sharing(Wing.VIDEO).setShared(false)
        assertEquals(everywhere(Wing.GAMES, Wing.BOOKS), lists())
        // A visitor in another room gets the new list, because the version has the list.
        val after = sharing(Wing.BOOKS).visit()
        assertEquals(books.library.items, after.library.items)
        assertNotEquals(books.version, after.version)
        assertTrue(after.sharingCounter > books.sharingCounter)
        sharing(Wing.GAMES).setShared(false)
        sharing(Wing.BOOKS).setShared(false)
        assertEquals(everywhere(), lists())
        assertEquals(books.version, sharing(Wing.BOOKS).run { for (wing in listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES)) setShared(true, wing); visit().version })
    }

    @Test
    fun theOwnerClosesAndOpensAWing() = test {
        films.openWing()
        val revisions = revisions()
        val start = sharing(Wing.BOOKS).settings()
        assertEquals(films.wings(), start.wings)
        for (shared in listOf(false, false, true, true)) {
            val before = counters()
            val settings = sharing(Wing.VIDEO).setShared(shared)
            assertEquals(listOf(Wing.BOOKS to true, Wing.VIDEO to shared), settings.wings.map { it.wing to it.shared })
            assertEquals(settings, sharing(Wing.BOOKS).settings())
            assertEquals(settings.wings, films.wings())
            // The list of the shared wings is in the answer for each wing.
            assertEquals(before.map { it + 1 }, counters())
        }
        assertEquals(revisions, revisions())
        assertEquals(start, sharing(Wing.BOOKS).settings())
    }

    /**
     * An owner who never confirmed "What friends see" gives, for each wing, the bytes of an owner who confirmed it and closed all wings. So nobody sees a
     * library before its owner knows what friends see (P-163), and nothing tells a friend about the missing confirmation (P-046).
     */
    @Test
    fun friendsSeeNoWingBeforeTheOwnerConfirmsTheCard() = runBlocking {
        val allWings = listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES)
        val (unreviewed, closed) = List(2) { server.registerWithoutWing("wings${accounts.incrementAndGet()}").account.id }
        fun sharing(account: String, wing: Wing) = SharingCalls(server.sharing, account, wing)
        fun countersOf(account: String) = server.select("SELECT sharing_counter FROM wing_state WHERE account_id = '$account'") { it.getLong(1) }
        val items = allWings.associateWith { wing ->
            for (account in listOf(unreviewed, closed)) AccountCalls(server.library, account, wing).openWing()
            AccountCalls(server.library, unreviewed, wing).addMarkedItem()
        }
        sharing(closed, Wing.BOOKS).confirm()
        for (wing in allWings) sharing(closed, wing).setShared(false)

        suspend fun answers(account: String, wing: Wing) = with(sharing(account, wing)) {
            val item = items.getValue(wing)
            assertEquals(0L, counter())
            listOf(outline(), items(), items(item), items("x"), assertStatus(GrpcStatusCode.NOT_FOUND) { record(item) }) + answersForFriends()
        }
        suspend fun checkClosed() {
            for (wing in allWings) assertEquals(answers(closed, wing), answers(unreviewed, wing), "$wing")
        }
        checkClosed()
        // The card shows the number of reviews before the confirmation. To close or open a wing isn't a confirmation.
        assertEquals(3, sharing(unreviewed, Wing.BOOKS).settings().reviewCount)
        for (isShared in listOf(false, true)) {
            assertFalse(sharing(unreviewed, Wing.VIDEO).setShared(isShared).reviewedByOwner)
            checkClosed()
        }
        sharing(unreviewed, Wing.GAMES).setShared(false)

        val before = countersOf(unreviewed)
        assertTrue(sharing(unreviewed, Wing.BOOKS).confirm().reviewedByOwner)
        assertEquals(before.map { it + 1 }, countersOf(unreviewed))
        for (wing in listOf(Wing.BOOKS, Wing.VIDEO)) with(sharing(unreviewed, wing)) {
            assertTrue(counter() > 0)
            val library = visit().library
            assertEquals(listOf(Wing.BOOKS, Wing.VIDEO), library.sharedWings)
            assertTrue(MARKER in library.toString())
            record(items.getValue(wing))
        }
        // The confirmation opens only what the owner left open.
        assertEquals(0L, sharing(unreviewed, Wing.GAMES).counter())
        assertEquals(0, sharing(unreviewed, Wing.GAMES).visit().library.items.size)
    }

    @Test
    fun onlyAnOpenedWingCanBeClosed() = test {
        val unknown = SharingCalls(server.sharing, Uuid.random().toString(), Wing.BOOKS)
        val before = counters()
        assertEquals("This doesn't exist.", assertStatus(GrpcStatusCode.NOT_FOUND) { sharing(Wing.VIDEO).setShared(false) })
        assertStatus(GrpcStatusCode.NOT_FOUND) { unknown.setShared(false) }
        invalid { sharing(Wing.UNSPECIFIED).setShared(false) }
        assertEquals(before, counters())
        // Another account changes only its own wing.
        val other = server.register("wings${accounts.incrementAndGet()}").account.id
        SharingCalls(server.sharing, other).setShared(false)
        assertEquals(listOf(true), books.wings().map { it.shared })
    }

    /** `federation` compares counters. A shared wing with the counter 0 looks like a closed one, and a page after its closing then looks current. */
    @Test
    fun aSharedWingNeverHasTheCounterOfAClosedOne() = test {
        films.openWing()
        assertTrue(counters().all { it > 0 })
        val failure = runCatching { server.execute("UPDATE wing_state SET sharing_counter = 0 WHERE account_id = '$account'") }.exceptionOrNull()
        assertEquals("23514", (failure as? java.sql.SQLException)?.sqlState)
        sharing(Wing.VIDEO).setShared(false)
        assertEquals(0L, sharing(Wing.VIDEO).counter())
    }

    /** The answer for each wing has the list of the wings. So a new room must end a visit to another one, and only the counter tells it. */
    @Test
    fun aNewWingRaisesTheCounterOfEachOtherOne() = test {
        val before = sharing(Wing.BOOKS).run { counter() to outline().version }
        films.openWing()
        val after = sharing(Wing.BOOKS).run { counter() to outline().version }
        assertTrue(after.first > before.first, "$before, $after")
        assertNotEquals(before.second, after.second)
        // Nothing changes when the wing is open.
        films.openWing()
        assertEquals(after.first, sharing(Wing.BOOKS).counter())
    }

    /** An older app doesn't know the kind. For it, the item is absent, as a hidden one. */
    @Test
    fun aFriendGetsOnlyTheKindsThatTheirAppKnows() = test {
        films.openWing()
        val shelf = films.firstShelf()
        val film = films.addItem(shelf, 0).itemId
        val series = films.addItem(shelf, 1, itemKind = ItemKind.SERIES).itemId
        suspend fun shown(vararg kinds: ItemKind) = SharingCalls(server.sharing, account, Wing.VIDEO, kinds.toList()).visit().library.items.map { it.id }
        assertEquals(listOf(film, series), shown(ItemKind.BOOK, ItemKind.FILM, ItemKind.SERIES, ItemKind.GAME))
        assertEquals(listOf(film), shown(ItemKind.BOOK, ItemKind.FILM))
        assertEquals(emptyList(), shown(ItemKind.BOOK, ItemKind.UNSPECIFIED))
        assertEquals(emptyList(), shown())
    }

    @Test
    fun hiddenAndCratedFilmsAreAbsentToo() = test {
        films.openWing()
        val (hidden, crated, shown) = List(3) { films.addItem(films.firstShelf(), 0).itemId }
        sharing(Wing.VIDEO).setHidden(hidden)
        films.putInCrate(crated)
        assertEquals(listOf(shown), sharing(Wing.VIDEO).visit().library.items.map { it.id })
    }

    @Test
    fun aDeletedStatusOfAWingComesBackThere() = test {
        films.openWing()
        val film = films.addItem(films.firstShelf(), 0).itemId
        val status = films.createStatus("Lent", "#aabbcc").statusId
        films.setStatus(film, custom(status))
        films.deleteStatus(status, BuiltInStatus.FINISHED)
        assertEquals(0, books.get().cutStatuses.statuses.size)
        val cut = films.get().cutStatuses.statuses.single().id
        films.restoreStatus(cut)
        assertEquals(custom(cut), films.get().items.single().status)
        assertEquals(0, books.get().customStatuses.statuses.size)
    }
}
