package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.CrossedOutKind
import io.github.mr3zee.artlibrary.library.v1.CrossedOutLine
import io.github.mr3zee.artlibrary.library.v1.Item
import io.github.mr3zee.artlibrary.library.v1.LibraryChange
import io.github.mr3zee.artlibrary.library.v1.Place
import io.github.mr3zee.artlibrary.library.v1.ExperienceContent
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
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import org.junit.jupiter.api.AfterAll

/** The crossed-out lines of the library card and of the private note (P-125): what the owner gets, and that nobody else gets anything. */
class CrossedOutLinesTest {
    companion object {
        private val server = TestServer()
        private val accounts = AtomicInteger()

        @AfterAll
        @JvmStatic
        fun stop() = server.close()
    }

    private lateinit var calls: AccountCalls
    private lateinit var sharing: SharingCalls
    private lateinit var client: ClientLibrary
    private lateinit var shelf: Place

    private suspend fun newAccount(): String = server.register("lines${accounts.incrementAndGet()}").account.id

    /** At the end, the state from the changes is the stored state. So a call that failed changed nothing. */
    private fun test(block: suspend () -> Unit) = runBlocking {
        val account = newAccount()
        calls = AccountCalls(server.library, account)
        sharing = SharingCalls(server.sharing, account)
        sharing.confirm()
        client = ClientLibrary(calls.get())
        shelf = shelf(client.shelves.single().id)
        block()
        assertEquals(ClientLibrary(calls.get()), client)
    }

    private fun LibraryChange.applied(): LibraryChange = also { client = client.with(it) }
    private suspend fun add(place: Place = shelf): String = calls.addItem(place, Int.MAX_VALUE).also { it.change.applied() }.itemId
    private suspend fun addRead(item: String, date: String?, ratingQuarters: Int? = null, review: String? = null): String =
        calls.addRead(item, content(date, ratingQuarters, review)).also { it.change.applied() }.experienceId

    private fun item(id: String): Item = client.items[id] ?: client.crate.single { it.item.id == id }.item
    private fun lines(item: String): List<CrossedOutLine> = item(item).crossedOut

    private fun CrossedOutLine.content(): ExperienceContent = content(
        if (presence.hasDate) date else null, if (presence.hasRatingQuarters) ratingQuarters else null, if (presence.hasText) text else null,
    )

    /** The card from the top to the bottom, with the reviews as the names of the lines. "-" is before a crossed-out one. */
    private fun card(item: String): List<String> {
        val reads = item(item).experiences.map { it.content.review }
        val lines = lines(item).filter { it.kind == CrossedOutKind.EXPERIENCE }
        return (0..reads.size).flatMap { above -> lines.filter { it.experiencesAbove == above }.map { "-${it.text}" } + listOfNotNull(reads.getOrNull(above)) }
    }

    private suspend fun notFound(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.NOT_FOUND, call)
    private suspend fun conflict(call: suspend () -> Unit) = assertStatus(GrpcStatusCode.FAILED_PRECONDITION, call)

    // Cross out, write again, and rub out.

    @Test
    fun aReadStaysOnTheCardAndCountsForNothing() = test {
        val item = add()
        addRead(item, "2020", 40, "A")
        val read = addRead(item, "2024-05", 8, " B\nb ")
        val status = item(item).status
        val change = calls.crossOutRead(read).applied()
        assertEquals(listOf(item), change.items.map { it.id })
        assertEquals(content("2024-05", 8, "B\nb"), lines(item).single().content())
        assertEquals(CrossedOutKind.EXPERIENCE to 0, lines(item).single().let { it.kind to it.experiencesAbove })
        assertNotEquals(read, lines(item).single().id)
        assertEquals(listOf(content("2020", 40, "A")), item(item).experiences.map { it.content })
        assertEquals(status, item(item).status)
        // The read is gone for each other call.
        notFound { calls.crossOutRead(read) }
        notFound { calls.updateRead(read, content("2021")) }
    }

    @Test
    fun aReadReturnsToItsOldPlace() = test {
        val item = add()
        val reads = listOf("A", "B", "C").associateWith { addRead(item, "2020", review = it) }
        addRead(item, "2021", review = "New")
        addRead(item, null, review = "Old")
        assertEquals(listOf("New", "C", "B", "A", "Old"), card(item))
        for (name in listOf("B", "A", "C")) {
            calls.crossOutRead(reads.getValue(name)).applied()
        }
        assertEquals(listOf("New", "-C", "-B", "-A", "Old"), card(item))
        // A read that comes later with the same date is above the older ones.
        addRead(item, "2020", review = "D")
        assertEquals(listOf("New", "D", "-C", "-B", "-A", "Old"), card(item))
        val line = lines(item).single { it.text == "B" }
        calls.restoreLine(line.id).applied()
        assertEquals(listOf("New", "D", "-C", "B", "-A", "Old"), card(item))
        assertFalse(item(item).experiences.any { it.id in reads.values })
        // It is a line as each other one again, and a new crossing makes a new line.
        calls.crossOutRead(item(item).experiences.single { it.content.review == "B" }.id).applied()
        assertEquals(listOf("New", "D", "-C", "-B", "-A", "Old"), card(item))
        assertFalse(lines(item).any { it.id == line.id })
    }

    /** A client names what it saw: the ID of a line is only for one crossing. */
    @Test
    fun aLineIsWrittenAgainOrRubbedOutOnlyOnce() = test {
        val item = add()
        for (action in listOf<suspend (String) -> LibraryChange>(calls::restoreLine, calls::rubOutLine)) {
            calls.crossOutRead(addRead(item, "2020")).applied()
            val line = lines(item).single().id
            action(line).applied()
            assertEquals(emptyList(), lines(item))
            notFound { calls.restoreLine(line) }
            notFound { calls.rubOutLine(line) }
        }
        assertEquals(1, item(item).experiences.size)
        assertEquals(0, server.select("SELECT count(*) FROM crossed_out_line WHERE item_id = '$item'") { it.getInt(1) }.single())
        for (wrong in listOf("", "x", item)) notFound { calls.rubOutLine(wrong) }
    }

    @Test
    fun theOpinionAndTheNotesAreExchanged() = test {
        val item = add()
        calls.setOpinion(item, opinion(16, "Slow")).applied()
        calls.setPrivateNotes(item, "First").applied()
        calls.setOpinion(item, null).applied()
        calls.setPrivateNotes(item, " ").applied()
        assertFalse(item(item).presence.hasOpinion || item(item).presence.hasPrivateNotes)
        assertEquals(listOf(CrossedOutKind.NOTES to "First", CrossedOutKind.OPINION to "Slow"), lines(item).map { it.kind to it.text })
        // There is nothing to cross out now.
        calls.setOpinion(item, null).applied()
        calls.setPrivateNotes(item, null).applied()
        assertEquals(2, lines(item).size)

        calls.setOpinion(item, opinion(review = "Second")).applied()
        calls.setPrivateNotes(item, "Second").applied()
        for (line in lines(item)) calls.restoreLine(line.id).applied()
        assertEquals(opinion(16, "Slow") to "First", item(item).opinion to item(item).privateNotes)
        assertEquals(listOf("Second", "Second"), lines(item).map { it.text })
        // The last crossed-out one is first.
        calls.setPrivateNotes(item, null).applied()
        assertEquals(listOf("First", "Second"), lines(item).filter { it.kind == CrossedOutKind.NOTES }.map { it.text })
    }

    @Test
    fun aBookOnTheCartKeepsItsLines() = test {
        val item = add()
        calls.crossOutRead(addRead(item, "2020", review = "A")).applied()
        for (value in listOf(opinion(8), null)) calls.setOpinion(item, value).applied()
        for (value in listOf("Mine", null)) calls.setPrivateNotes(item, value).applied()
        val before = listOf(CrossedOutKind.EXPERIENCE, CrossedOutKind.OPINION, CrossedOutKind.NOTES).map { kind -> lines(item).single { it.kind == kind } }
        calls.moveItem(item, CART, 0).applied()
        assertEquals(before.toSet(), lines(item).toSet())
        // The cart has no reads and no opinions.
        for (line in before.take(2)) conflict { calls.restoreLine(line.id) }
        calls.restoreLine(before[2].id).applied()
        assertEquals("Mine", item(item).privateNotes)
        calls.rubOutLine(before[1].id).applied()
        calls.moveItem(item, shelf, 0).applied()
        calls.restoreLine(before[0].id).applied()
        assertEquals(builtIn(BuiltInStatus.NOT_STARTED), item(item).status)
        assertEquals(listOf("A"), card(item))
    }

    // The unseen text of another device.

    @Test
    fun aSaveKeepsTheTextThatTheClientNeverShowed() = test {
        val item = add()
        val read = addRead(item, "2020", 8, "Start")
        val start = content("2020", 8, "Start")
        calls.updateRead(read, content("2021", 9, "Phone"), start).applied()
        assertEquals(emptyList(), lines(item))
        calls.updateRead(read, content("2022", 10, "Desk"), start).applied()
        assertEquals(listOf("Desk", "-Phone"), card(item))
        assertEquals(content("2021", 9, "Phone"), lines(item).single().content())
        // The same text again, or a text that the client saw.
        calls.updateRead(read, content("2022", 10, "Desk"), start).applied()
        calls.updateRead(read, content("2023", 10, "Desk"), content("2022", 10, "Desk")).applied()
        assertEquals(1, lines(item).size)

        // The card can have both texts then.
        calls.restoreLine(lines(item).single().id).applied()
        assertEquals(listOf("Desk", "Phone"), card(item))

        calls.setOpinion(item, opinion(8, "Phone"), seen = null).applied()
        calls.setOpinion(item, opinion(8, "Desk"), seen = null).applied()
        calls.setPrivateNotes(item, "Phone", seen = null).applied()
        calls.setPrivateNotes(item, "Desk", "Start").applied()
        assertEquals(listOf("Phone", "Phone"), lines(item).map { it.text })
        assertEquals(opinion(8, "Desk") to "Desk", item(item).opinion to item(item).privateNotes)
    }

    /** The line is an older text of a read that the card still has, so it needs its own place. */
    @Test
    fun anOlderTextIsBelowItsReadAndCanBecomeASecondRead() = test {
        val item = add()
        val read = addRead(item, "2020", review = "Start")
        calls.updateRead(read, content("2020", review = "Desk"), content("2019")).applied()
        assertEquals(listOf("Desk", "-Start"), card(item))
        calls.restoreLine(lines(item).single().id).applied()
        assertEquals(listOf("Desk", "Start"), card(item).sorted())
    }

    // The limit.

    @Test
    fun aFullCardLosesNoText() = runBlocking {
        TestServer(maxCrossedOutLines = 2).use { small ->
            val calls = AccountCalls(small.library, small.register("ann").account.id)
            val item = calls.addItem(shelf(calls.get().shelves.single().id), 0).itemId
            for (text in listOf("One", null, "Two", null, "Three")) calls.setPrivateNotes(item, text)
            calls.setOpinion(item, opinion(8))
            val read = calls.addRead(item, content("2020")).experienceId
            val before = calls.get()
            val full = listOf<suspend () -> Unit>(
                { calls.setPrivateNotes(item, null) },
                { calls.setPrivateNotes(item, "Four", "Never saved") },
                { calls.setOpinion(item, null) },
                { calls.setOpinion(item, opinion(9), seen = null) },
                { calls.crossOutRead(read) },
                { calls.updateRead(read, content("2021"), content("2019")) },
            ).map { assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED, it) }
            assertContains(full.distinct().single().orEmpty(), "2 crossed-out lines")
            assertEquals(before, calls.get())

            // An exchange needs no space, and a text that the client saw is not kept.
            val line = before.items.single().crossedOut.first { it.text == "One" }.id
            assertEquals("One", calls.restoreLine(line).items.single().privateNotes)
            calls.setPrivateNotes(item, "Four")
            calls.rubOutLine(calls.get().items.single().crossedOut.first().id)
            assertEquals(2, calls.crossOutRead(read).items.single().crossedOut.size)
        }
    }

    // What the friends see.

    @Test
    fun aCrossedOutLineLeavesNoTraceForFriends() = test {
        val item = add()
        val read = addRead(item, "2020", 30, "Canaryline read")
        val kept = addRead(item, "2021", 20, "Good")
        calls.setOpinion(item, opinion(16, "Canaryline opinion")).applied()
        calls.setPrivateNotes(item, "Canaryline notes").applied()
        val allSwitches = List(16) { bits -> switches(bits and 1 == 0, bits and 2 == 0, bits and 4 == 0, bits and 8 == 0) }
        suspend fun answers() = allSwitches.map { sharing.setSwitches(it); sharing.answers() }
        val marker = "Canaryline".encodeToByteArray().toHexString()
        suspend fun isVisible() = answers().flatten().any { marker in it.toByteArray().toHexString() }
        assertTrue(isVisible())
        assertEquals(3, sharing.settings().reviewCount)

        calls.crossOutRead(read).applied()
        calls.setOpinion(item, null).applied()
        calls.setPrivateNotes(item, null).applied()
        calls.updateRead(kept, content("2021", 20, "Canaryline unseen")).applied()
        calls.updateRead(kept, content("2021", 20, "Good"), content("2021", 20, "Good")).applied()
        assertEquals(4, lines(item).size)
        assertFalse(isVisible())
        assertEquals(1, sharing.settings().reviewCount)
        val crossedOut = answers()
        for (line in lines(item)) calls.rubOutLine(line.id).applied()
        assertEquals(crossedOut, answers())
    }

    /** A new counter costs `federation` a comparison, which a friend can notice (T-104). */
    @Test
    fun onlyTheVisibleStepsRaiseTheCounter() = test {
        val item = add()
        val read = addRead(item, "2020", 30, "Text")
        calls.setOpinion(item, opinion(8)).applied()
        calls.setPrivateNotes(item, "Mine").applied()
        val start = sharing.outline()
        suspend fun raises(steps: Int, change: suspend () -> LibraryChange) {
            val before = sharing.counter()
            change().applied()
            assertEquals(before + steps, sharing.counter())
        }
        fun line(kind: CrossedOutKind) = lines(item).first { it.kind == kind }.id
        raises(1) { calls.crossOutRead(read) }
        assertNotEquals(start.version, sharing.outline().version)
        raises(1) { calls.restoreLine(line(CrossedOutKind.EXPERIENCE)) }
        raises(1) { calls.setOpinion(item, null) }
        raises(1) { calls.restoreLine(line(CrossedOutKind.OPINION)) }
        raises(0) { calls.setPrivateNotes(item, null) }
        raises(0) { calls.restoreLine(line(CrossedOutKind.NOTES)) }
        // The friends see the restored lines as before.
        assertEquals(start.version, sharing.outline().version)

        calls.crossOutRead(item(item).experiences.single().id).applied()
        calls.setOpinion(item, null).applied()
        calls.setPrivateNotes(item, null).applied()
        val before = sharing.outline()
        for (line in lines(item)) raises(0) { calls.rubOutLine(line.id) }
        assertEquals(before, sharing.outline())
    }

    @Test
    fun databaseRejectsBrokenInvariants() = test {
        val item = add()
        fun insert(columns: String, values: String) =
            "INSERT INTO crossed_out_line (id, item_id, item_kind, kind, $columns) VALUES (gen_random_uuid(), '$item', 'BOOK', $values)"
        val statements = listOf(
            insert("text", "'EXPERIENCE', 'x'"),
            insert("text", "'OTHER', 'x'"),
            insert("text, experience_sequence", "'OPINION', 'x', 1"),
            insert("text, date", "'OPINION', 'x', '2020'"),
            insert("text", "'OPINION', NULL"),
            insert("text", "'NOTES', NULL"),
            insert("text", "'NOTES', ''"),
            insert("text, rating_quarters", "'NOTES', 'x', 8"),
            insert("rating_quarters", "'OPINION', 3"),
            insert("date, experience_sequence", "'EXPERIENCE', '20', 1"),
        )
        for (sql in statements) {
            val failure = runCatching { server.execute(sql) }.exceptionOrNull()
            assertTrue((failure as? SQLException)?.sqlState?.startsWith("23") == true, "$sql: $failure")
        }
        server.execute(insert("date, experience_sequence", "'EXPERIENCE', '2020', 1"))
        client = ClientLibrary(calls.get())
    }
}
