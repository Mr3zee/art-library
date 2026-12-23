package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.DocumentLoadScheduler
import io.github.mr3zee.artlibrary.common.federation.DocumentLoader
import io.github.mr3zee.artlibrary.common.federation.FederationServerConfiguration
import io.github.mr3zee.artlibrary.common.federation.Frame
import io.github.mr3zee.artlibrary.common.federation.FrameProxy
import io.github.mr3zee.artlibrary.common.federation.TcpRelay
import io.github.mr3zee.artlibrary.common.federation.federationServer
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.SharedEdition
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryBatch
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryService
import io.github.mr3zee.artlibrary.federation.v1.SharedPageStart
import io.github.mr3zee.artlibrary.federation.v1.SharedShelf
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.FriendCondition as ProtoFriendCondition
import io.github.mr3zee.artlibrary.friends.v1.RoomClosedReason
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import io.opentelemetry.api.OpenTelemetry
import java.io.IOException
import java.util.concurrent.atomic.AtomicInteger
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource
import kotlin.time.measureTime
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.registerService
import org.junit.jupiter.api.Tag

/** Visits between two real services over TLS with real signatures. */
class TlsVisitTest {
    private val instances = TlsInstances()

    private class Visit(val a: TlsInstances.Instance, val b: TlsInstances.Instance, val ann: Person, val kim: Person, val friendId: String) {
        suspend fun visit(version: ByteString? = null) = ann.visit(friendId, version)
        suspend fun cover(item: String) = ann.cover(friendId, item)
        fun rows() = a.service.select("SELECT to_jsonb(t) FROM friendship t") { it.getString(1) }
    }

    private fun test(block: suspend Visit.() -> Unit) = instances.Instance("a.example").use { a ->
        instances.Instance("b.example").use { b ->
            runBlocking {
                val ann = a.service.person("ann")
                val kim = b.service.person("kim")
                b.service.catalog.image = testImage()
                val ticket = kim.createInvite().ticket
                ann.send("kim@b.example", ticket.code, ticket.keyId)
                for (person in listOf(ann, kim)) person.waitFor { it.friends.singleOrNull()?.condition == ProtoFriendCondition.OPEN }
                Visit(a, b, ann, kim, ann.friendId("kim")).block()
            }
        }
    }

    /** About 1.8 MB, so it needs some pages. The compression can't make the text small. */
    private fun largeBook(seed: Int) = Random(seed).let { random ->
        FakeBook(reviews = List(60) { String(CharArray(10_000) { random.nextInt(0x4E00, 0x9000).toChar() }) })
    }

    @Test
    fun visitsAFriendOverTheNetwork() = test {
        val book = FakeBook(rating = 4)
        kim.owner.setBooks { listOf(book, largeBook(1), largeBook(2), FakeBook(isHidden = true)) }
        val room = visit()
        assertEquals(kim.owner.visible().map { it.id }, room.items().map { it.id })
        assertEquals(kim.owner.visible().map { it.reviews }, room.items().map { item -> item.reads.map { it.review } })
        assertTrue(room.pages.size > 5, "${room.pages.size}")
        assertTrue(visit(room.version).isUnchanged)
        // The covers and the visits use one connection.
        val before = b.site.connections.get()
        coroutineScope { List(20) { async { cover(book.id) } }.awaitAll() }.forEach { assertTrue(it.size > 1) }
        assertTrue(b.site.connections.get() - before <= 1, "${b.site.connections.get() - before}")

        // After a restart of the way to the other instance, the next visit connects again.
        kim.block("ann@a.example")
        ann.waitFor { it.friends.isEmpty() }
        assertEquals(RoomClosedReason.NOT_FRIENDS, visit().closed())
    }

    /** Somebody with a false certificate, or the reverse proxy, changes the answer. */
    @Test
    fun aChangedAnswerShowsNothingAndChangesNothing() = test {
        kim.owner.setBooks { listOf(largeBook(1), largeBook(2)) }
        val book = kim.owner.books.first().id
        val rows = rows()
        val changes = mapOf<String, (Frame) -> List<Frame>>(
            "changed byte" to { frame -> listOf(frame.with(payload = frame.payload.copyOf().also { it[it.size / 2]++ })) },
            "removed frame" to { emptyList() },
            "frame two times" to { frame -> listOf(frame, frame) },
            "cut connection" to { throw IOException("The test ends the connection.") },
        )
        for ((name, change) in changes) {
            val changed = AtomicInteger()
            val proxy = FrameProxy(checkNotNull(b.service.server.externalPort), changeAnswer = { frame ->
                // The empty frames and the small ones of the start arrive without a change.
                if (frame.type != Frame.DATA || frame.payload.size < 1_000) listOf(frame)
                else change(frame).also { changed.incrementAndGet() }
            })
            proxy.use {
                b.site.otherPort = it.port
                a.service.contact.closeConnections()
                assertEquals(RoomClosedReason.OFFLINE, visit().also { room -> assertEquals(emptyList(), room.pages, name) }.closed(), name)
                assertStatus(GrpcStatusCode.UNAVAILABLE) { cover(book) }
                assertTrue(changed.get() > 0 || name == "cut connection", name)
            }
        }
        b.site.otherPort = null
        a.service.contact.closeConnections()
        assertEquals(rows, rows())
        assertEquals(2, visit().items().size)
    }

    /** A server with the key of Kim's instance that sends what it wants. */
    private suspend fun Visit.withHostileOwner(library: suspend FlowCollector<ReadSharedLibraryResponse>.() -> Unit, action: suspend () -> Unit) {
        val hostile = object : SharedLibraryService by unused() {
            override fun readSharedLibrary(message: ReadSharedLibraryRequest) = flow { library() }
        }
        val contact = b.service.contact
        val loads = DocumentLoadScheduler(contact.peers, { DocumentLoader { DocumentLoad.Failed(DocumentLoad.Problem.CONNECTION) } }) { _, _ -> }
        val server = federationServer(
            LOOPBACK, 0, OpenTelemetry.noop(),
            FederationServerConfiguration(domain("b.example"), { contact.keys.current }, contact.peers, loads, { _, _ -> }, emptyList(), sourceLimits = false),
        ) { registerService<SharedLibraryService> { hostile } }.start()
        try {
            b.site.otherPort = server.port
            a.service.contact.closeConnections()
            action()
        } finally {
            b.site.otherPort = null
            server.shutdownNow()
            loads.close()
        }
    }

    /**
     * An empty author has 2 bytes. The page is small, valid, and signed, and the reader keeps only 50 authors. So nothing except the number of
     * objects stops this page, and the parser makes 500,000 objects from it.
     */
    @Test
    fun manySmallObjectsDoNotReachTheParser() = test {
        suspend fun visitWith(count: Int): VisitResult {
            var result: VisitResult? = null
            val library: suspend FlowCollector<ReadSharedLibraryResponse>.() -> Unit = {
                emit(ReadSharedLibraryResponse {
                    part = ReadSharedLibraryResponse.Part.Start(SharedPageStart {
                        version = ByteString(ByteArray(16))
                        library = SharedLibraryHeader {
                            shelves = listOf(SharedShelf { id = "s"; itemCount = 1 })
                            itemCount = 1
                        }
                    })
                })
                emit(ReadSharedLibraryResponse {
                    part = ReadSharedLibraryResponse.Part.Batch(SharedLibraryBatch {
                        items = listOf(SharedItem { id = "1"; edition = SharedEdition { title = "Title"; authors = List(count) { "" } } })
                    })
                })
            }
            withHostileOwner(library) { result = visit() }
            return checkNotNull(result)
        }
        assertEquals(1, visitWith(1_000).items().size)
        assertEquals(RoomClosedReason.OFFLINE, visitWith(500_000).closed())
        assertNull(visit().closed())
    }

    /** The router of the friend restarts. The kept connection looks open, and no byte arrives any more. */
    @Test
    @Tag("slow")
    fun aDeadConnectionStopsNoVisitForLong() = test {
        kim.owner.setBooks { listOf(FakeBook()) }
        TcpRelay(checkNotNull(b.service.server.externalPort)).use { relay ->
            b.site.otherPort = relay.port
            a.service.contact.closeConnections()
            assertEquals(1, visit().items().size)
            val before = relay.connections
            relay.cutSilently()
            // The ping finds the dead connection, and the same visit makes a new one.
            val time = measureTime { assertEquals(1, visit().items().size) }
            assertTrue(time < 25.seconds, "$time")
            assertEquals(before + 1, relay.connections)
            assertTrue(measureTime { assertEquals(1, visit().items().size) } < 5.seconds)
        }
        b.site.otherPort = null
        a.service.contact.closeConnections()
    }

    /** The time limit of the visit is shorter than the time that the ping needs here. The next visit doesn't use the same connection. */
    @Test
    fun aConnectionWithoutAnAnswerIsNotUsedAgain() = test {
        kim.owner.setBooks { listOf(FakeBook()) }
        TcpRelay(checkNotNull(b.service.server.externalPort)).use { relay ->
            b.site.otherPort = relay.port
            a.service.contact.closeConnections()
            assertEquals(1, visit().items().size)
            relay.cutSilently()
            // The visitor closes the page before the end of the time.
            assertNull(withTimeoutOrNull(1.seconds) { visit() })
            assertEquals(1, withTimeout(8.seconds) { visit() }.items().size)
        }
        b.site.otherPort = null
        a.service.contact.closeConnections()
    }

    /**
     * 50,000 books, and more visitors at the same time than one owner has places. `slowTest` runs with the heap of the default container, and this
     * process has both services, the fake ones, and the client.
     */
    @Test
    @Tag("slow")
    fun aLargeLibraryArrivesWithTheDefaultHeap() = test {
        val heap = Runtime.getRuntime().maxMemory() / (1024 * 1024)
        assertTrue(heap in 400..470, "$heap MiB")
        kim.owner.setBooks { List(50_000) { FakeBook(rating = it % 10 + 1, reviews = listOf("Review $it".padEnd(200, 'x'))) } }
        val visitors = listOf(ann to friendId) + List(4) { index ->
            val visitor = a.service.person("visitor$index")
            val ticket = kim.createInvite().ticket
            visitor.send("kim@b.example", ticket.code, ticket.keyId)
            visitor.waitFor { it.friends.singleOrNull()?.condition == ProtoFriendCondition.OPEN }
            visitor to visitor.friendId("kim")
        }
        val ids = kim.owner.visible().map { it.id }
        val time = measureTime {
            coroutineScope {
                visitors.map { (person, id) -> async { person.countPages(id, ids) } }.awaitAll().forEach { assertTrue(it >= 100, "$it") }
            }
        }
        println("Five visits of 50,000 books at the same time: $time, with a heap of $heap MiB")
    }

    /** Reads all pages without keeping them, as many browsers do. */
    private suspend fun Person.countPages(friendId: String, ids: List<String>): Int {
        var page = page(friendId).page()
        var items = 0
        var pages = 1
        while (true) {
            assertEquals(items, page.firstItem)
            assertEquals(ids.subList(items, items + page.items.size), page.items.map { it.id })
            items += page.items.size
            page = page(friendId, token = if (page.presence.hasNextPageToken) page.nextPageToken else break).page()
            pages++
        }
        assertEquals(ids.size, items)
        return pages
    }

    /** One message each second: no pause is long, so only the time for the complete answer ends it. The other friends don't wait. */
    @Test
    @Tag("slow")
    fun aSlowOwnerStopsOnlyItsOwnVisit() = test {
        val carl = a.service.person("carl")
        befriend(ann, carl)
        carl.owner.setBooks { listOf(FakeBook()) }
        val library: suspend FlowCollector<ReadSharedLibraryResponse>.() -> Unit = {
            while (true) {
                emit(ReadSharedLibraryResponse {})
                delay(1.seconds)
            }
        }
        withHostileOwner(library) {
            coroutineScope {
                val start = TimeSource.Monotonic.markNow()
                val slow = async { visit().closed() to start.elapsedNow() }
                delay(5.seconds)
                val carlsId = ann.friendId("carl")
                repeat(5) { assertEquals(1, ann.visit(carlsId).items().size) }
                assertTrue(start.elapsedNow() < 15.seconds)
                val (reason, time) = slow.await()
                assertEquals(RoomClosedReason.OFFLINE, reason)
                assertTrue(time < 32.seconds, "$time")
            }
        }
    }

    /** The peer reads nothing after the first bytes and doesn't end the call. Its places are free again after the time limit. */
    @Test
    @Tag("slow")
    fun aPeerThatDoesNotReadLosesItsPlace() = test {
        kim.owner.setBooks { List(6) { largeBook(it) } }
        val proxy = FrameProxy(
            checkNotNull(b.service.server.externalPort),
            // No window update and no reset reaches the owner.
            changeRequest = { if (it.type == WINDOW_UPDATE || it.type == RESET) emptyList() else listOf(it) },
        )
        proxy.use {
            b.site.otherPort = it.port
            a.service.contact.closeConnections()
            val libraries = b.service.contact.sharedLibraries
            // The time limit of the call is 30 seconds, and the owner gives up long before it.
            coroutineScope {
                val start = TimeSource.Monotonic.markNow()
                val stuck = async { visit().closed() }
                withTimeout(20.seconds) { while (libraries.heldMemoryMib == 0) delay(10.milliseconds) }
                delay(5.seconds)
                assertTrue(libraries.heldMemoryMib > 0, "The stream must wait for the peer")
                withTimeout(20.seconds - start.elapsedNow()) { while (libraries.heldMemoryMib > 0) delay(100.milliseconds) }
                assertEquals(RoomClosedReason.OFFLINE, stuck.await())
            }
            withTimeout(40.seconds) { while (libraries.heldMemoryMib > 0) delay(200.milliseconds) }
        }
        b.site.otherPort = null
        a.service.contact.closeConnections()
        assertEquals(6, visit().items().size)
    }

    private companion object {
        const val RESET = 3
        const val WINDOW_UPDATE = 8
    }
}
