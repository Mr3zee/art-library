package io.github.mr3zee.artlibrary.federation

import ch.qos.logback.classic.Logger as LogbackLogger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.federation.v1.SharedStatus
import io.github.mr3zee.artlibrary.federation.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.Wing as LibraryWing
import io.github.mr3zee.artlibrary.federation.v1.presence
import io.github.mr3zee.artlibrary.friends.v1.FriendLibraryPage
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverResponse
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryResponse
import io.github.mr3zee.artlibrary.friends.v1.RoomClosedReason
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.github.mr3zee.artlibrary.library.v1.GetSharedOutlineResponse
import io.opentelemetry.sdk.OpenTelemetrySdk
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter
import io.opentelemetry.sdk.trace.SdkTracerProvider
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlin.time.measureTime
import kotlin.uuid.Uuid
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
import kotlinx.io.bytestring.toHexString
import kotlinx.rpc.grpc.GrpcStatusCode
import org.slf4j.Logger
import org.slf4j.LoggerFactory

/** Bob visits Ann. Cat isn't a friend. */
class VisitServiceTest {
    private class Visit(val app: TestFederation, val ann: Person, val bob: Person, val cat: Person, val friendId: String) {
        val owner get() = ann.owner

        suspend fun visit(version: ByteString? = null) = bob.visit(friendId, version)

        /** Runs [action] when the service checks the access after it read the page [number]. */
        fun beforePage(number: Int, action: suspend () -> Unit) {
            app.library.restartCounts()
            app.library.beforeCounter = { if (it == number) action() }
        }
    }

    private fun test(
        configure: (FederationConfig) -> FederationConfig = { it },
        wings: List<LibraryWing> = listOf(LibraryWing.BOOKS),
        block: suspend Visit.() -> Unit,
    ) = federationTest(library = FakeLibrary().apply { wingsOfInstance = wings }, configure = configure) {
        val (ann, bob, cat) = listOf("ann", "bob", "cat").map { person(it) }
        befriend(ann, bob)
        Visit(this, ann, bob, cat, bob.friendId("ann")).block()
    }

    /** About 300 KB, so a page has one of them. */
    private fun largeBook() = FakeBook(reviews = List(30) { "x".repeat(10_000) })

    // The room.

    @Test
    fun showsEachRoomOfAFriendOnThisInstance() = test(wings = ALL_WINGS) {
        val rooms = OwnerOfAllKinds(app, owner)
        for (wing in listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES)) {
            val items = rooms.fill(wing)
            val room = bob.visit(friendId, wing = wing)
            assertEquals(items.map { it.id }, room.items().map { it.id }, "$wing")
            assertEquals(listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES), room.header().wings)
            for (item in items) assertEquals(FakeCatalog.CHUNKS + 1, bob.cover(friendId, item.id).size)
            assertFalse(FakeRecords.PRIVATE in room.content || items.any { it.editionId in room.content } || owner.id in room.content)
        }
    }

    /** P-046: a closed room, one that the owner never opened, and a number that no release has. */
    @Test
    fun eachReasonForNoRoomLooksTheSame() = test(wings = ALL_WINGS) {
        fun VisitResult.shown() = pages.single().let { page -> Triple(page.library, page.items, page.version) }
        val rooms = OwnerOfAllKinds(app, owner)
        rooms.fill(Wing.VIDEO)
        owner.share(LibraryWing.BOOKS)
        val closed = bob.visit(friendId, wing = Wing.VIDEO)
        assertEquals(emptyList(), closed.items())
        assertEquals(listOf(Wing.BOOKS), closed.header().wings)
        for (wing in listOf(Wing.GAMES, Wing.UNRECOGNIZED(9), Wing.UNSPECIFIED)) assertEquals(closed.shown(), bob.visit(friendId, wing = wing).shown(), "$wing")
    }

    /** `library` gives no closed wing, and this instance asks for no wing that it doesn't have. */
    @Test
    fun anInstanceWithOnlyTheBooksShowsNoOtherRoom() = test {
        OwnerOfAllKinds(app, owner).fill(Wing.VIDEO)
        val room = bob.visit(friendId, wing = Wing.VIDEO)
        assertEquals(emptyList(), room.items())
        assertEquals(listOf(Wing.BOOKS), room.header().wings)
    }

    @Test
    fun showsTheRoom() = test {
        val status = owner.statuses.first()
        val shelf = FakeBook(statusId = status, ratingQuarters = 28, reviews = listOf("Good"))
        val cart = FakeBook(isOnCart = true)
        owner.setBooks { listOf(shelf, cart) }
        val room = visit()
        val header = room.header()
        assertEquals("ANN", header.ownerDisplayName)
        assertEquals(1, header.shelves.single().itemCount)
        assertEquals(1, header.cart.itemCount)
        assertEquals(listOf(status), header.customStatuses.map { it.id })
        assertEquals(2, header.itemCount)
        assertEquals(16, room.version.size)
        assertFalse(room.pages.single().unchanged)
        assertEquals(listOf(shelf.id, cart.id), room.items().map { it.id })

        val (first, second) = room.items()
        assertEquals(SharedStatus.Kind.CustomStatusId(status), first.status.kind)
        assertEquals("Good" to 28, first.reads.single().let { it.review to it.ratingQuarters })
        assertFalse(second.presence.hasStatus)
        val edition = assertNotNull(first.edition)
        assertEquals("Author", edition.authors.single())
        // A manual edition has no key: it is the ID of the edition.
        assertFalse(edition.presence.hasSourceKey)
        assertTrue(edition.presence.hasCover)
        val text = room.content
        for (secret in listOf(shelf.editionId, cart.editionId, owner.id, "key-")) assertFalse(secret in text)
        assertFalse(owner.outline().version == room.version)
    }

    @Test
    fun emptyRoomHasOnlyHeader() = test {
        val room = visit()
        assertEquals(0, room.header().itemCount)
        assertEquals(1, room.pages.size)
    }

    @Test
    fun onlyActiveFriendsVisit() = test {
        assertEquals(RoomClosedReason.NOT_FRIENDS, cat.visit(friendId).closed())
        val request = cat.send("ann").sentRequests.single().id
        val letter = ann.view().letters.single().id
        for ((person, id) in listOf(bob to "wrong", bob to Uuid.random().toString(), cat to request, ann to letter)) {
            assertEquals(RoomClosedReason.NOT_FRIENDS, person.visit(id).closed())
        }
        ann.removeFriend("bob")
        assertEquals(RoomClosedReason.NOT_FRIENDS, visit(ByteString(ByteArray(16))).closed())
    }

    @Test
    fun confirmsOpenRoom() = test {
        val book = FakeBook()
        owner.setBooks { listOf(book) }
        val version = visit().version
        val same = visit(version)
        assertTrue(same.isUnchanged)
        assertEquals(version, same.version)
        assertFalse(same.pages.single().presence.hasLibrary)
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
        assertEquals(visit().content, hidden.content)
        assertEquals(visit().version, hidden.version)
        assertEquals(listOf(owner.statuses[0]), hidden.header().customStatuses.map { it.id })
    }

    @Test
    fun switchesChangeTheRoom() = test {
        owner.setBooks { listOf(FakeBook(ratingQuarters = 28, reviews = listOf("Good")), FakeBook(isOnCart = true)) }
        val version = visit().version
        owner.setSwitches(ratings = false, cart = false)
        val room = visit(version)
        assertFalse(room.header().presence.hasCart)
        assertEquals(1, room.items().size)
        assertFalse(room.items().single().reads.single().presence.hasRatingQuarters)
    }

    @Test
    fun showsTheOpinion() = test {
        owner.setBooks { listOf(FakeBook(opinion = 17 to "Too slow"), FakeBook(reviews = listOf("Good"))) }
        val room = visit()
        val (first, second) = room.items()
        assertEquals(17 to "Too slow", first.opinion.let { it.ratingQuarters to it.review })
        assertEquals(0, first.reads.size)
        assertFalse(second.presence.hasOpinion)

        owner.setBooks { all -> all.map { book -> book.copy(opinion = book.opinion?.copy(first = 18)) } }
        val changed = visit(room.version)
        assertEquals(18, changed.items().first().opinion.ratingQuarters)
        owner.setSwitches(ratings = false)
        assertFalse(visit(changed.version).items().first().opinion.presence.hasRatingQuarters)
    }

    /** A page counts the text of an opinion, and an item in more than one page keeps its opinion. */
    @Test
    fun splitsLongOpinionsIntoPages() = test {
        val text = "ж".repeat(10_000)
        val books = List(40) { FakeBook(opinion = 17 to text) } + largeBook().copy(opinion = 20 to text, reviews = List(60) { "$it".padEnd(10_000, 'x') })
        owner.setBooks { books }
        val room = visit()
        assertTrue(room.pages.size >= 4, "${room.pages.size}")
        assertEquals(books.map { it.opinion }, room.items().map { it.opinion.ratingQuarters to it.opinion.review })
        assertEquals(60, room.items().last().reads.size)
        for (page in room.pages) assertTrue(page.items.sumOf { it.opinion.review.encodeToByteArray().size } <= 384 * 1024)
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
        assertEquals(1, header.shelves.single().itemCount)
        assertTrue(header.presence.hasCart)
        assertEquals(0, header.cart.itemCount + header.customStatuses.size)
        assertEquals(1, header.itemCount)
        assertEquals(listOf(shown.id), room.items().map { it.id })
        assertStatus(GrpcStatusCode.NOT_FOUND) { bob.cover(friendId, lost.id) }

        app.catalog.missing.clear()
        assertEquals(3, visit(room.version).items().size)
    }

    @Test
    fun versionCoversTheEditions() = test {
        owner.setBooks { listOf(FakeBook()) }
        val version = visit().version
        app.catalog.padding = "new"
        assertNotEquals(version, visit(version).version)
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
    fun splitsTheRoomIntoPages() = test {
        val books = List(3) { largeBook() } + List(600) { FakeBook() } + FakeBook(reviews = List(1_000) { "$it".padEnd(2_000, 'x') })
        owner.setBooks { books }
        val room = visit()
        assertTrue(room.pages.size >= 8, "${room.pages.size}")
        assertTrue(room.pages.drop(1).none { it.presence.hasLibrary })
        assertEquals(books.map { it.id }, room.items().map { it.id })
        assertEquals(books.last().reviews, room.items().last().reads.map { it.review })
        for (page in room.pages) {
            assertTrue(page.items.size <= 500 && page.continuedReads.size + page.items.sumOf { it.reads.size } <= 2_500)
            assertTrue((page.continuedReads + page.items.flatMap { it.reads }).sumOf { it.review.length } <= 384 * 1024)
        }
    }

    @Test
    fun closesTooLargeRoom() = test {
        owner.extraShelves = 1_999
        assertEquals(2_000, visit().header().shelves.size)
        owner.extraShelves = 2_000
        assertEquals(RoomClosedReason.TOO_LARGE, visit().closed())
    }

    /** The editions aren't in the size of a part of `library`, so the page counts them again. */
    @Test
    fun countsTheEditionsForTheSizeOfAPage() = test {
        owner.setBooks { List(20) { FakeBook() } }
        app.catalog.padding = "x".repeat(100_000)
        val room = visit()
        assertEquals(20, room.items().size)
        assertTrue(room.pages.all { it.items.size <= 3 })
    }

    // "Takes effect at once".

    /** The friendship ends before the last check of a page, or between two pages. */
    private fun endsTheVisit(end: suspend Visit.() -> Unit) = test {
        owner.setBooks { List(3) { largeBook() } }
        for (page in 1..3) {
            for (isDuringPage in listOf(true, false)) {
                val token = if (page == 1) null else pagesOf(bob.page(friendId), page - 1).last().nextPageToken
                app.library.restartCounts()
                if (isDuringPage) beforePage(1) { end() } else end()
                assertEquals(RoomClosedReason.NOT_FRIENDS, bob.page(friendId, token = token).closed(), "Page $page, $isDuringPage")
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
    }

    private suspend fun Visit.pagesOf(first: ReadFriendLibraryResponse.Result, count: Int): List<FriendLibraryPage> {
        val pages = mutableListOf(first.page())
        while (pages.size < count) pages += bob.page(friendId, token = pages.last().nextPageToken).page()
        return pages
    }

    @Test
    fun removalEndsTheVisit() = endsTheVisit { ann.removeFriend("bob") }

    @Test
    fun blockEndsTheVisit() = endsTheVisit { ann.block("bob") }

    /** The end of a friendship wins, so a visitor who isn't a friend learns nothing about a change. */
    @Test
    fun endWinsOverChange() = test {
        val books = List(3) { largeBook() }
        owner.setBooks { books }
        beforePage(2) {
            owner.hide(books.last())
            ann.removeFriend("bob")
        }
        assertEquals(RoomClosedReason.NOT_FRIENDS, visit().closed())
    }

    /** All pages of one visit belong to one version. */
    @Test
    fun visibleChangeEndsTheVisit() = test {
        val books = List(3) { largeBook() }
        owner.setBooks { books }
        for (page in 1..3) {
            beforePage(page) { owner.hide(books.last()) }
            val room = visit()
            assertEquals(RoomClosedReason.CHANGED, room.closed(), "Page $page")
            assertEquals(page - 1, room.pages.size)
            app.library.beforeCounter = {}
            assertEquals(2, visit().items().size)
            owner.hide(books.last(), isHidden = false)
        }
        // Between two pages.
        val token = bob.page(friendId).page().nextPageToken
        owner.setSwitches(ratings = false, cart = false)
        assertEquals(RoomClosedReason.CHANGED, bob.page(friendId, token = token).closed())
        // The old version is back.
        owner.setSwitches()
        assertEquals(1, bob.page(friendId, token = token).page().items.size)
    }

    @Test
    fun invisibleChangeKeepsTheVisit() = test {
        val hidden = FakeBook(isHidden = true)
        owner.setBooks { List(3) { largeBook() } + hidden }
        val quiet = visit()
        beforePage(2) {
            repeat(3) { owner.setBooks { books -> books.map { if (it.id == hidden.id) it.copy(ratingQuarters = 20) else it } } }
            owner.setBooks { it + FakeBook(isHidden = true) }
        }
        assertEquals(quiet.content, visit().content)
        // One read for the first page, one after the change, and one for the next page. Its token has the new counter.
        assertEquals(3, app.library.outlineReads.get())
    }

    @Test
    fun comparesAgainAfterAChangeDuringTheRead() = test {
        val books = List(3) { largeBook() }
        owner.setBooks { books }
        beforePage(2) { owner.setBooks { it + FakeBook(isHidden = true) } }
        app.library.aroundRead = { read ->
            read().also { if (it is GetSharedOutlineResponse && app.library.outlineReads.get() == 2) owner.hide(books.first()) }
        }
        assertEquals(RoomClosedReason.CHANGED, visit().closed())
        assertEquals(3, app.library.outlineReads.get())
    }

    /** The owner hides a book for a moment, and a page has the items of this moment. The version is the same before and after it. */
    @Test
    fun aPageNeverHasTheItemsOfAnotherVersion() = test {
        val books = List(3) { FakeBook() }
        owner.setBooks { books }
        var reads = 0
        app.library.aroundRead = { read ->
            if (app.library.outlineReads.get() == 1 && reads++ == 1) {
                owner.hide(books[1])
                read().also { owner.hide(books[1], isHidden = false) }
            } else read()
        }
        assertEquals(books.map { it.id }, visit().items().map { it.id })
        assertTrue(reads > 1)
        assertTrue(app.library.outlineReads.get() > 1)
    }

    /** The catalog has no counter. The last page finds a change of an edition in any page. */
    @Test
    fun aChangeInTheCatalogEndsTheVisit() = test {
        app.library.maxItemsOfPart = 1
        val books = List(4) { FakeBook() }
        owner.setBooks { books }
        beforePage(2) { app.catalog.padding = "new" }
        assertEquals(RoomClosedReason.CHANGED, visit().also { assertEquals(3, it.pages.size) }.closed())
        app.library.beforeCounter = {}
        assertEquals(4, visit().items().size)
        // An edition disappears after its page, and before it.
        for (book in listOf(books.first(), books.last())) {
            beforePage(2) { app.catalog.missing += book.editionId }
            val room = visit()
            if (book == books.last()) assertEquals(RoomClosedReason.CHANGED, room.closed())
            else assertEquals(4, room.items().size)
            app.library.beforeCounter = {}
            app.catalog.missing.clear()
        }
    }

    // The token of a page.

    @Test
    fun aTokenWorksOnlyForItsVisit() = test {
        app.library.maxItemsOfPart = 1
        owner.setBooks { List(3) { FakeBook() } }
        val token = bob.page(friendId).page().nextPageToken
        assertEquals(1, bob.page(friendId, token = token).page().firstItem)

        // Another visitor of the same owner, and another owner with the same visitor.
        befriend(ann, cat)
        befriend(cat, bob)
        cat.owner.setBooks { owner.books }
        assertEquals(RoomClosedReason.CHANGED, cat.page(cat.friendId("ann"), token = token).closed())
        assertEquals(RoomClosedReason.CHANGED, bob.page(bob.friendId("cat"), token = token).closed())
        // Without a friendship, a valid token and a wrong one have the same answer.
        val stranger = app.person("stranger")
        for (value in listOf(token, ByteString(1))) assertEquals(RoomClosedReason.NOT_FRIENDS, stranger.page(friendId, token = value).closed())

        val bytes = token.toByteArray()
        val wrong = bytes.indices.map { index -> bytes.copyOf().also { it[index]++ } } + bytes.copyOf(bytes.size - 1) +
            listOf(ByteArray(0), ByteArray(28), ByteArray(100), ByteArray(10_000))
        for (value in wrong) assertEquals(RoomClosedReason.CHANGED, bob.page(friendId, token = ByteString(value)).closed())
        // The token isn't used up, so a retry of the browser works.
        assertEquals(1, bob.page(friendId, token = token).page().firstItem)
    }

    @Test
    fun aTokenWorksOnlyForItsWing() = test(wings = ALL_WINGS) {
        app.library.maxItemsOfPart = 1
        owner.share(LibraryWing.BOOKS, LibraryWing.VIDEO)
        owner.setBooks { List(3) { FakeBook() } }
        val token = bob.page(friendId).page().nextPageToken
        assertEquals(RoomClosedReason.CHANGED, bob.page(friendId, token = token, wing = Wing.VIDEO).closed())
        assertEquals(1, bob.page(friendId, token = token).page().firstItem)
    }

    /** The place in the token has the sharing counter, and it changes with a hidden book. */
    @Test
    fun aTokenShowsNothingAboutHiddenBooks() = test {
        app.library.maxItemsOfPart = 1
        owner.setBooks { List(2) { FakeBook() } }
        val tokens = List(2) { bob.page(friendId).page().nextPageToken }
        assertNotEquals(tokens[0], tokens[1])
        repeat(300) { owner.setBooks { it + FakeBook(isHidden = true) } }
        val later = bob.page(friendId).page()
        assertEquals(tokens[0].size, later.nextPageToken.size)
        assertFalse(later.version.toHexString() in later.nextPageToken.toHexString())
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

    /** Stops each visit before its first page leaves, until [release]. Then the page is ready and holds its memory. */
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

    /** A budget of 16 MiB. Each page reserves 8 MiB. */
    @Test
    fun visitsShareTheMemory() = test({ it.copy(visitMemoryMib = 16, visitMaxWait = 500.milliseconds) }) {
        owner.setBooks { List(3) { largeBook() } }
        val (first, second, third) = List(3) { newVisitor("visitor$it") }
        val gate = Gate(app)
        coroutineScope {
            val running = mutableListOf(async { first.first.visit(first.second) })
            gate.awaitVisits(1)
            running += async { second.first.visit(second.second) }
            gate.awaitVisits(2)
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
            assertTrue(running.awaitAll().all { it.closed() == null && it.items().size == 3 })
        }
        // All memory is back, also the one of the visit that gave up.
        repeat(3) { assertEquals(null, third.first.visit(third.second).closed()) }
    }

    @Test
    fun visitWaitsForMemory() = test({ it.copy(visitMemoryMib = 16) }) {
        val (other, id) = newVisitor("visitor")
        val gate = Gate(app)
        coroutineScope {
            val first = List(2) { async { visit() } }
            gate.awaitVisits(2)
            val second = async { other.visit(id) }
            delay(300.milliseconds)
            assertEquals(2, gate.waiting.get())
            gate.release()
            assertTrue((first + second).awaitAll().all { it.closed() == null })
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
    fun canceledVisitGivesBackItsPlace() = test({ it.copy(visitMemoryMib = 16, visitMaxWait = 5.seconds) }) {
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
                val version = bob.visit(friendId).version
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
        assertEquals(RoomClosedReason.CHANGED, visit().closed())
    }
}
