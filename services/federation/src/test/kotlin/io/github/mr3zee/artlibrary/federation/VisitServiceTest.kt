package io.github.mr3zee.artlibrary.federation

import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedStatus
import io.github.mr3zee.artlibrary.federation.v1.presence
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverResponse
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryResponse
import io.github.mr3zee.artlibrary.friends.v1.RoomClosedReason
import io.opentelemetry.sdk.OpenTelemetrySdk
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter
import io.opentelemetry.sdk.trace.SdkTracerProvider
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withTimeout
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import org.slf4j.Logger
import org.slf4j.LoggerFactory
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlin.time.measureTime
import kotlin.uuid.Uuid
import ch.qos.logback.classic.Logger as LogbackLogger

/** Bob visits Ann. Cat isn't a friend. */
class VisitServiceTest {
    private class Visit(val app: TestFederation, val ann: Person, val bob: Person, val cat: Person, val friendId: String) {
        val owner get() = ann.owner

        suspend fun visit(version: ByteString? = null) = bob.visit(friendId, version)

        /** Runs [action] when the service checks the access before the message [number]. The end of the stream counts too. */
        fun beforeMessage(number: Int, action: suspend () -> Unit) {
            app.library.restartCounts()
            app.library.beforeCounter = { if (it == number) action() }
        }
    }

    private fun test(
        configure: (FederationConfig) -> FederationConfig = { it },
        block: suspend Visit.() -> Unit,
    ) = federationTest(configure = configure) {
        val (ann, bob, cat) = listOf("ann", "bob", "cat").map { person(it) }
        befriend(ann, bob)
        Visit(this, ann, bob, cat, bob.friendId("ann")).block()
    }

    private fun List<ReadFriendLibraryResponse.Part>.header(): SharedLibraryHeader =
        assertIs<ReadFriendLibraryResponse.Part.Header>(first()).value

    private fun List<ReadFriendLibraryResponse.Part>.items() =
        filterIsInstance<ReadFriendLibraryResponse.Part.Batch>().flatMap { it.value.items }

    private fun List<ReadFriendLibraryResponse.Part>.closed(): RoomClosedReason? =
        (last() as? ReadFriendLibraryResponse.Part.Closed)?.value?.reason

    /** About 600 KB, so a batch has one of them. */
    private fun largeBook() = FakeBook(reviews = List(60) { "x".repeat(10_000) })

    // The room.

    @Test
    fun showsTheRoom() = test {
        val status = owner.statuses.first()
        val shelf = FakeBook(statusId = status, rating = 7, reviews = listOf("Good"))
        val cart = FakeBook(isOnCart = true)
        owner.setBooks { listOf(shelf, cart) }
        val room = visit()
        val header = room.header()
        assertEquals("ANN", header.ownerDisplayName)
        assertEquals(listOf(shelf.id), header.shelves.single().itemIds)
        assertEquals(listOf(cart.id), header.cart.itemIds)
        assertEquals(listOf(status), header.customStatuses.map { it.id })
        assertEquals(2, header.itemCount)
        assertEquals(16, header.version.size)
        assertFalse(header.unchanged)

        val (first, second) = room.items()
        assertEquals(SharedStatus.Kind.CustomStatusId(status), first.status.kind)
        assertEquals("Good" to 7, first.reads.single().let { it.review to it.rating })
        assertFalse(second.presence.hasStatus)
        assertEquals("Author", first.edition.authors.single())
        // A manual edition has no key: it is the ID of the edition.
        assertFalse(first.edition.presence.hasSourceKey)
        assertTrue(first.edition.presence.hasCover)
        val text = room.toString()
        for (secret in listOf(shelf.editionId, cart.editionId, owner.id, "key-")) assertFalse(secret in text)
        assertFalse(owner.shared().version == header.version)
    }

    @Test
    fun emptyRoomHasOnlyHeader() = test {
        val room = visit()
        assertEquals(0, room.header().itemCount)
        assertEquals(1, room.size)
    }

    @Test
    fun onlyActiveFriendsVisit() = test {
        assertEquals(RoomClosedReason.NOT_FRIENDS, cat.visit(friendId).closed())
        val request = cat.send("ann").sentRequests.single().id
        val letter = ann.view().letters.single().id
        for ((person, id) in listOf(bob to "wrong", bob to Uuid.random().toString(), cat to request, ann to letter)) {
            assertEquals(RoomClosedReason.NOT_FRIENDS, person.visit(id).also { assertEquals(1, it.size) }.closed())
        }
        ann.removeFriend("bob")
        assertEquals(RoomClosedReason.NOT_FRIENDS, visit(ByteString(ByteArray(16))).closed())
    }

    @Test
    fun confirmsOpenRoom() = test {
        val book = FakeBook()
        owner.setBooks { listOf(book) }
        val version = visit().header().version
        val same = visit(version)
        assertEquals(1, same.size)
        assertTrue(same.header().unchanged)
        assertEquals(version, same.header().version)
        assertEquals("" to 0, same.header().ownerDisplayName to same.header().shelves.size)
        assertEquals(1, visit(ByteString(1, 2)).items().size)
        owner.setBooks { it + FakeBook() }
        assertEquals(2, visit(version).items().size)
    }

    /** The most important rule: a hidden book and a deleted book give the same answer. */
    @Test
    fun hiddenBookLooksLikeDeletedBook() = test {
        val (first, second) = List(2) { FakeBook(statusId = owner.statuses[it]) }
        owner.setBooks { listOf(first, second) }
        owner.hide(second)
        val hidden = visit()
        owner.setBooks { listOf(first) }
        assertEquals(visit(), hidden)
        assertEquals(listOf(owner.statuses[0]), hidden.header().customStatuses.map { it.id })
    }

    @Test
    fun switchesChangeTheRoom() = test {
        owner.setBooks { listOf(FakeBook(rating = 7, reviews = listOf("Good")), FakeBook(isOnCart = true)) }
        val version = visit().header().version
        owner.setSwitches(ratings = false, cart = false)
        val room = visit(version)
        assertFalse(room.header().presence.hasCart)
        assertEquals(1, room.items().size)
        assertFalse(room.items().single().reads.single().presence.hasRating)
    }

    @Test
    fun dropsItemWithoutEdition() = test {
        val shown = FakeBook()
        val lost = FakeBook(statusId = owner.statuses.first())
        val lostWish = FakeBook(isOnCart = true)
        owner.setBooks { listOf(lost, shown, lostWish) }
        app.catalog.missing += listOf(lost.editionId, lostWish.editionId)
        val room = visit()
        val header = room.header()
        assertEquals(listOf(shown.id), header.shelves.single().itemIds)
        assertTrue(header.presence.hasCart)
        assertEquals(0, header.cart.itemIds.size + header.customStatuses.size)
        assertEquals(1, header.itemCount)
        assertEquals(listOf(shown.id), room.items().map { it.id })
        assertStatus(GrpcStatusCode.NOT_FOUND) { bob.cover(friendId, lost.id) }

        app.catalog.missing.clear()
        assertEquals(3, visit(header.version).items().size)
    }

    @Test
    fun versionCoversTheEditions() = test {
        owner.setBooks { listOf(FakeBook()) }
        val version = visit().header().version
        app.catalog.padding = "new"
        assertNotEquals(version, visit(version).header().version)
    }

    @Test
    fun updatesTheDisplayNameOfTheOwner() = test {
        visit()
        owner.rename("Ann B.")
        assertEquals("ANN", bob.view().friends.single().displayName)
        assertEquals("Ann B.", visit().header().ownerDisplayName)
        assertEquals("Ann B.", bob.view().friends.single().displayName)
    }

    /** The rule for a name of another instance also applies to a user of this one (T-101). */
    @Test
    fun cleansTheNameOfTheOwner() = test {
        for ((name, shown) in listOf("\u202EAnn\u200B" to "Ann", "\u200B" to "ann", "علی\u200Cرضا" to "علی\u200Cرضا")) {
            owner.rename(name)
            assertEquals(shown, visit().header().ownerDisplayName)
            assertEquals(shown, bob.view().friends.single().displayName)
        }
        val carl = app.person("carl").also { it.owner.rename("\u202ECarl\u2066") }
        carl.send("bob")
        assertEquals("Carl", bob.view().letters.single().displayName)
    }

    // The limits.

    @Test
    fun splitsTheRoomIntoBatches() = test {
        val books = List(3) { largeBook() } + List(600) { FakeBook() }
        owner.setBooks { books }
        val room = visit()
        assertTrue(room.size >= 4)
        assertEquals(books.map { it.id }, room.items().map { it.id })
        assertTrue(room.drop(1).all { part ->
            val batch = assertIs<ReadFriendLibraryResponse.Part.Batch>(part).value
            batch.moreReads.isEmpty() && batch.items.sumOf { item -> item.reads.sumOf { it.review.length } } <= 1024 * 1024
        })
    }

    @Test
    fun closesTooLargeRoom() = test {
        owner.extraShelves = 499
        assertEquals(500, visit().header().shelves.size)
        owner.extraShelves = 500
        assertEquals(RoomClosedReason.TOO_LARGE, visit().also { assertEquals(1, it.size) }.closed())
    }

    /** The library alone fits into 64 MiB, but the editions don't. */
    @Test
    fun countsTheEditionsForTheLimit() = test {
        owner.setBooks { List(500) { FakeBook() } }
        app.catalog.padding = "x".repeat(100_000)
        assertEquals(null, visit().closed())
        app.catalog.padding = "x".repeat(120_000)
        owner.setBooks { it + List(80) { FakeBook() } }
        assertEquals(RoomClosedReason.TOO_LARGE, visit().also { assertEquals(1, it.size) }.closed())
    }

    // "Takes effect at once".

    private fun endsInStream(end: suspend Visit.() -> Unit) = test {
        owner.setBooks { List(3) { largeBook() } }
        for ((message, sent) in listOf(1 to 0, 3 to 2, 5 to 4)) {
            beforeMessage(message) { end() }
            val room = visit()
            assertEquals(RoomClosedReason.NOT_FRIENDS, room.closed())
            assertEquals(sent + 1, room.size)
            app.library.beforeCounter = {}
            // A new friendship has a new ID, so the next pass needs the row of the old ID.
            ann.unblockAll()
            app.clock.advance(1.days)
            befriend(ann, bob)
            assertEquals(RoomClosedReason.NOT_FRIENDS, visit().closed())
            app.execute("UPDATE friendship SET id = gen_random_uuid() WHERE id = '$friendId'")
            app.execute("UPDATE friendship SET id = '$friendId' WHERE state = 'ACTIVE' AND account_id = '${bob.owner.id}'")
        }
    }

    @Test
    fun removalEndsTheStream() = endsInStream { ann.removeFriend("bob") }

    @Test
    fun blockEndsTheStream() = endsInStream { ann.block("bob") }

    /** The end of a friendship wins, so a visitor who isn't a friend learns nothing about a change. */
    @Test
    fun endWinsOverChange() = test {
        val books = List(3) { largeBook() }
        owner.setBooks { books }
        beforeMessage(2) {
            owner.hide(books.last())
            ann.removeFriend("bob")
        }
        assertEquals(RoomClosedReason.NOT_FRIENDS, visit().closed())
    }

    @Test
    fun visibleChangeEndsTheStream() = test {
        val books = List(3) { largeBook() }
        owner.setBooks { books }
        for (message in 2..5) {
            beforeMessage(message) { owner.hide(books.last()) }
            val room = visit()
            assertEquals(RoomClosedReason.CHANGED, room.closed(), "Message $message")
            assertEquals(message, room.size)
            app.library.beforeCounter = {}
            assertEquals(2, visit().items().size)
            owner.hide(books.last(), isHidden = false)
        }
    }

    /** Nothing was sent, so the service reads again by itself. */
    @Test
    fun changeBeforeTheHeaderIsInvisible() = test {
        val books = List(2) { FakeBook() }
        owner.setBooks { books }
        beforeMessage(1) { owner.hide(books.last()) }
        val room = visit()
        assertEquals(null, room.closed())
        assertEquals(listOf(books.first().id), room.items().map { it.id })
    }

    @Test
    fun invisibleChangeKeepsTheStream() = test {
        val hidden = FakeBook(isHidden = true)
        owner.setBooks { List(3) { largeBook() } + hidden }
        val quiet = visit()
        beforeMessage(3) {
            repeat(3) { owner.setBooks { books -> books.map { if (it.id == hidden.id) it.copy(rating = 5) else it } } }
            owner.setBooks { it + FakeBook(isHidden = true) }
        }
        assertEquals(quiet, visit())
        // One read at the start and one for all changes. The later messages compare with the new counter.
        assertEquals(2, app.library.libraryReads.get())
    }

    @Test
    fun comparesAgainAfterAChangeDuringTheRead() = test {
        val books = List(3) { largeBook() }
        owner.setBooks { books }
        beforeMessage(2) { owner.setBooks { it + FakeBook(isHidden = true) } }
        app.library.aroundRead = { read ->
            read().also { if (app.library.libraryReads.get() == 2) owner.hide(books.first()) }
        }
        val room = visit()
        assertEquals(RoomClosedReason.CHANGED, room.closed())
        assertEquals(3, app.library.libraryReads.get())
    }

    // The database of the owners.

    /** The fake library has 10 connections, as the real one. */
    @Test
    fun burstOfVisitsLeavesConnectionsForOwners() = test {
        val connections = Semaphore(10)
        val running = AtomicInteger()
        val most = AtomicInteger()
        app.library.aroundRead = { read ->
            connections.withPermit {
                most.accumulateAndGet(running.incrementAndGet(), ::maxOf)
                delay(100.milliseconds)
                running.decrementAndGet()
                read()
            }
        }
        val visitors = List(40) { newVisitor("visitor$it") }
        coroutineScope {
            val visits = visitors.map { (person, id) -> async { person.visit(id) } }
            // The owners work during the whole burst.
            var longest = 0.milliseconds
            while (visits.any { !it.isCompleted }) {
                longest = maxOf(longest, measureTime { connections.withPermit {} })
                delay(5.milliseconds)
            }
            assertTrue(visits.awaitAll().all { it.closed() == null })
            // With all 10 connections in use, an owner waits up to 100 ms.
            assertTrue(longest < 50.milliseconds, "$longest")
        }
        assertEquals(4, most.get())
    }

    // The memory of all visits, and the visits of one account.

    private suspend fun Visit.newVisitor(name: String): Pair<Person, String> {
        val person = app.person(name)
        person.send("ann", ann.invite())
        return person to person.friendId("ann")
    }

    /** Stops each visit before its header, until [release]. Then its room is ready and holds its memory. */
    private class Gate(private val app: TestFederation) {
        private val isOpen = CompletableDeferred<Unit>()
        val waiting = AtomicInteger()

        init {
            app.library.beforeCounter = {
                waiting.incrementAndGet()
                isOpen.await()
            }
        }

        suspend fun awaitVisits(count: Int) = withTimeout(30.seconds) { while (waiting.get() < count) delay(5.milliseconds) }

        fun release() {
            app.library.beforeCounter = {}
            isOpen.complete(Unit)
        }
    }

    /** A budget of 100 MiB. A visit reserves 64 MiB, and a room of about 30 MiB keeps its part. */
    @Test
    fun visitsShareTheMemory() = test({ it.copy(visitMemoryMib = 100, visitMaxWait = 500.milliseconds) }) {
        owner.setBooks { List(50) { largeBook() } }
        val (first, second, third) = List(3) { newVisitor("visitor$it") }
        val gate = Gate(app)
        coroutineScope {
            val running = mutableListOf(async { first.first.visit(first.second) })
            gate.awaitVisits(1)
            // 30 MiB and 64 MiB fit.
            running += async { second.first.visit(second.second) }
            gate.awaitVisits(2)
            // 60 MiB and 64 MiB don't.
            assertStatus(GrpcStatusCode.UNAVAILABLE) { third.first.visit(third.second) }
            assertEquals(2, gate.waiting.get())

            // The calls of the owner need no memory of the visits.
            val time = measureTime {
                ann.view()
                ann.send("cat")
                cat.acceptFrom("ann")
            }
            assertTrue(time < 2.seconds, "$time")
            gate.release()
            assertTrue(running.awaitAll().all { it.closed() == null && it.items().size == 50 })
        }
        // All memory is back, also the one of the visit that gave up.
        repeat(3) { assertEquals(null, third.first.visit(third.second).closed()) }
    }

    /** The room needs more than the whole budget: 200,000 short reads of 400 bytes. It still opens, alone. */
    @Test
    fun largestRoomGetsAllMemory() = test({ it.copy(visitMemoryMib = 64, visitMaxWait = 300.milliseconds) }) {
        val (other, id) = newVisitor("visitor")
        owner.setBooks { List(200) { FakeBook(reviews = List(1_000) { "x" }) } }
        val gate = Gate(app)
        coroutineScope {
            val first = async { visit() }
            gate.awaitVisits(1)
            assertStatus(GrpcStatusCode.UNAVAILABLE) { other.visit(id) }
            gate.release()
            assertEquals(200, first.await().items().size)
        }
        assertEquals(null, other.visit(id).closed())
    }

    @Test
    fun visitWaitsForMemory() = test({ it.copy(visitMemoryMib = 64) }) {
        val (other, id) = newVisitor("visitor")
        owner.setBooks { List(20) { largeBook() } }
        val gate = Gate(app)
        coroutineScope {
            val first = async { visit() }
            gate.awaitVisits(1)
            val second = async { other.visit(id) }
            delay(300.milliseconds)
            assertEquals(1, gate.waiting.get())
            gate.release()
            assertTrue(listOf(first, second).awaitAll().all { it.closed() == null })
        }
    }

    @Test
    fun accountHasTwoVisitsAtTheSameTime() = test({ it.copy(visitMaxWait = 300.milliseconds) }) {
        val (other, id) = newVisitor("visitor")
        val gate = Gate(app)
        coroutineScope {
            val running = List(2) { async { visit() } }
            gate.awaitVisits(2)
            assertStatus(GrpcStatusCode.UNAVAILABLE) { visit() }
            assertEquals(2, gate.waiting.get())
            // The limit is for one account.
            val others = async { other.visit(id) }
            gate.awaitVisits(3)
            gate.release()
            assertTrue((running + others).awaitAll().all { it.closed() == null })
        }
        assertEquals(null, visit().closed())
    }

    /** A visitor who closes the browser gives back the place and the memory. */
    @Test
    fun canceledVisitGivesBackItsPlace() = test({ it.copy(visitMemoryMib = 64, visitMaxWait = 5.seconds) }) {
        repeat(3) {
            val gate = Gate(app)
            coroutineScope {
                val canceled = async { visit() }
                gate.awaitVisits(1)
                canceled.cancel()
            }
            app.library.beforeCounter = {}
            assertEquals(null, visit().closed())
        }
    }

    // Covers.

    @Test
    fun readsCoverOfVisibleItem() = test {
        val book = FakeBook()
        owner.setBooks { listOf(book) }
        val large = bob.cover(friendId, book.id)
        assertEquals(FakeCatalog.CHUNKS + 1, large.size)
        assertEquals(100, assertIs<ReadFriendCoverResponse.Part.Header>(large.first()).value.width)
        val small = bob.cover(friendId, book.id, SharedCoverSize.SMALL)
        assertEquals(10, assertIs<ReadFriendCoverResponse.Part.Header>(small.first()).value.width)
        assertFalse("key-" in large.toString())
    }

    @Test
    fun coverHasOneAnswerForEachReason() = test {
        val (shown, hidden, wish, plain) = listOf(FakeBook(), FakeBook(isHidden = true), FakeBook(isOnCart = true), FakeBook())
        owner.setBooks { listOf(shown, hidden, wish, plain) }
        owner.setSwitches(cart = false)
        app.catalog.withoutCover += plain.editionId
        val own = FakeBook()
        cat.owner.setBooks { listOf(own) }
        val calls = listOf(
            bob to (friendId to hidden.id), bob to (friendId to wish.id), bob to (friendId to plain.id), bob to (friendId to "wrong"),
            // Cat isn't a friend, and an item of another owner isn't an item of Ann.
            bob to (friendId to own.id), cat to (friendId to shown.id), bob to ("wrong" to shown.id),
            ann to (friendId to shown.id),
        )
        val texts = calls.map { (person, ids) -> assertStatus(GrpcStatusCode.NOT_FOUND) { person.cover(ids.first, ids.second) } }
        assertEquals(1, texts.toSet().size)
        ann.removeFriend("bob")
        assertEquals(texts.first(), assertStatus(GrpcStatusCode.NOT_FOUND) { bob.cover(friendId, shown.id) })
    }

    @Test
    fun coverStopsAtOnce() = test {
        val book = FakeBook()
        owner.setBooks { listOf(book) }
        // The first call finds the item, the second one is before the header, and the others are before the chunks.
        for (call in 2..FakeCatalog.CHUNKS + 2) {
            app.library.restartCounts()
            app.library.beforeItem = { if (it == call) owner.hide(book) }
            val code = if (call == 2) GrpcStatusCode.NOT_FOUND else GrpcStatusCode.ABORTED
            assertStatus(code) { bob.cover(friendId, book.id) }
            owner.hide(book, isHidden = false)
        }
        app.library.restartCounts()
        app.library.beforeItem = { if (it == 4) ann.removeFriend("bob") }
        assertStatus(GrpcStatusCode.ABORTED) { bob.cover(friendId, book.id) }
    }

    // P-049.

    @Test
    fun missingEditionLeavesNoLogLine() = test {
        val lost = FakeBook()
        owner.setBooks { listOf(lost) }
        app.catalog.missing += lost.editionId
        val root = LoggerFactory.getLogger(Logger.ROOT_LOGGER_NAME) as LogbackLogger
        val appender = ListAppender<ILoggingEvent>().apply { start() }
        root.addAppender(appender)
        try {
            assertEquals(0, visit().header().itemCount)
        } finally {
            root.detachAppender(appender)
        }
        assertEquals(emptyList(), appender.list.map { it.formattedMessage })
    }

    @Test
    fun visitLeavesNoTrace() {
        val exporter = InMemorySpanExporter.create()
        val tracing = SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build()
        TestFederation(telemetry = OpenTelemetrySdk.builder().setTracerProvider(tracing).build()).use { app ->
            runBlocking {
                val (ann, bob) = listOf("ann", "bob").map { app.person(it) }
                befriend(ann, bob)
                val book = FakeBook()
                ann.owner.setBooks { listOf(book) }
                val friendId = bob.friendId("ann")
                val before = app.dump()
                val view = ann.view()
                val version = bob.visit(friendId).header().version
                bob.visit(friendId, version)
                bob.cover(friendId, book.id)
                // `xmin` changes with each write of a row, also with an equal value.
                assertEquals(before, app.dump())
                assertEquals(view, ann.view())

                val spans = exporter.finishedSpanItems.toString()
                assertTrue("ReadFriendLibrary" in spans)
                for (secret in listOf(ann.owner.id, bob.owner.id, friendId, book.id, "bob", "\"ann\"")) assertFalse(secret in spans, secret)
            }
        }
    }

    private fun TestFederation.dump(): Map<String, List<String>> {
        val tables = select("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1") { it.getString(1) }
        return tables.associateWith { table -> select("SELECT t.xmin::text || t::text FROM $table t ORDER BY 1") { it.getString(1) } }
    }

    // Outages.

    @Test
    fun outageIsNoAnswerAboutTheFriend() = test {
        owner.setBooks { listOf(FakeBook()) }
        app.library.aroundRead = { throw io.grpc.Status.UNAVAILABLE.asRuntimeException() }
        assertStatus(GrpcStatusCode.UNAVAILABLE) { visit() }
        app.library.aroundRead = { error("Broken") }
        assertStatus(GrpcStatusCode.INTERNAL) { visit() }
    }

    @Test
    fun givesUpWhenTheLibraryNeverStopsChanging() = test {
        app.library.beforeCounter = { owner.setBooks { it + FakeBook() } }
        assertEquals(RoomClosedReason.OFFLINE, visit().also { assertEquals(1, it.size) }.closed())
    }
}
