@file:OptIn(ExperimentalRpcApi::class)

package io.github.mr3zee.artlibrary.federation

import kotlinx.rpc.internal.utils.ExperimentalRpcApi
import io.github.mr3zee.artlibrary.common.federation.FederationError
import io.github.mr3zee.artlibrary.common.federation.FederationException
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.federation.grpc.VisitMemory
import io.github.mr3zee.artlibrary.federation.remote.RemoteRoom
import io.github.mr3zee.artlibrary.federation.remote.readRemoteRoom
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.SetAccountFederationRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes
import kotlin.uuid.Uuid
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.io.bytestring.ByteString
import kotlinx.io.readByteArray
import kotlinx.rpc.grpc.marshaller.grpcMarshallerOf

/** What another instance gets from this one. Eve is a friend of Ann and writes her calls by hand. */
class SharedLibraryServiceTest {
    private class Visit(val app: TestFederation, val ann: Person, val eve: Stranger, val id: Uuid) {
        val owner get() = ann.owner
        suspend fun library(version: ByteString? = null) = eve.library(id, version = version).toList()
        suspend fun outcome(version: ByteString? = null) = eve.outcome(eve.library(id, version = version))
        suspend fun cover(item: String) = eve.outcome(eve.cover(id, item))

        /** Runs [action] when the service checks the library before the message [number]. The end of the stream counts too. */
        fun beforeMessage(number: Int, action: suspend () -> Unit) {
            app.library.restartCounts()
            app.library.beforeCounter = { if (it == number) action() }
        }
    }

    private fun test(block: suspend Visit.() -> Unit) = federationTest(domain = "b.example") {
        val ann = person("ann")
        val eve = Stranger(this, "evil.example")
        val id = eve.befriend(ann)
        Visit(this, ann, eve, id).block()
    }

    private fun List<ReadSharedLibraryResponse>.header() = assertIs<ReadSharedLibraryResponse.Part.Header>(first().part).value
    private fun List<ReadSharedLibraryResponse>.batches() = drop(1).map { assertIs<ReadSharedLibraryResponse.Part.Batch>(it.part).value }
    private fun List<ReadSharedLibraryResponse>.bytes() = map { grpcMarshallerOf<ReadSharedLibraryResponse>().encode(it).readByteArray().toList() }
    private fun largeBook() = FakeBook(reviews = List(60) { "$it".padEnd(10_000, 'x') })

    /** The condition for the release: hidden and deleted are equal byte for byte, also with an item that the catalog doesn't know. */
    @Test
    fun hiddenIsTheSameAsDeleted() = test {
        val shown = List(3) { FakeBook(rating = 5, reviews = listOf("Text")) }
        val hidden = listOf(FakeBook(isHidden = true, statusId = owner.statuses[0]), FakeBook(isHidden = true, isOnCart = true))
        val lost = FakeBook(statusId = owner.statuses[1])
        app.catalog.missing += lost.editionId
        owner.setBooks { listOf(shown[0], hidden[0], shown[1], lost, hidden[1], shown[2]) }
        val before = library()
        for (book in hidden + lost) assertFalse(book.id in before.toString() || book.editionId in before.toString())
        assertFalse(shown.any { it.editionId in before.toString() })
        owner.setBooks { shown }
        assertEquals(before.bytes(), library().bytes())
    }

    @Test
    fun anInvisibleChangeDoesNotEndTheStream() = test {
        // Its rating is a part of the library, so the version of `library` changes.
        val lost = FakeBook(reviews = listOf("Text"))
        app.catalog.missing += lost.editionId
        owner.setBooks { List(4) { largeBook() } + lost }
        val expected = library()
        assertEquals(5, expected.size)
        for (number in 1..6) {
            beforeMessage(number) {
                owner.setBooks { it + FakeBook(isHidden = true) }
                // The friend doesn't see the item without an edition either.
                owner.setBooks { books -> books.map { if (it.id == lost.id) it.copy(rating = number) else it } }
            }
            assertEquals(expected.bytes(), library().bytes(), "message $number")
        }
    }

    @Test
    fun aVisibleChangeEndsTheStream() = test {
        val books = List(4) { largeBook() }
        owner.setBooks { books }
        // Before the first message, the service reads again.
        beforeMessage(1) { owner.setBooks { it.drop(1) } }
        assertEquals("4 messages", outcome())
        for (number in 2..5) {
            owner.setBooks { books }
            beforeMessage(number) { owner.hide(books[3]) }
            assertEquals("ABORTED", outcome(), "message $number")
        }
        // It changes all the time.
        app.library.beforeCounter = { owner.rename("Ann $it") }
        assertEquals("ABORTED", outcome())
    }

    @Test
    fun theEndOfTheFriendshipEndsTheStream() = test {
        owner.setBooks { List(4) { largeBook() } }
        val friendId = ann.friendId("eve")
        beforeMessage(3) { app.settings.setAccountFederation(SetAccountFederationRequest { accountId = owner.id; enabled = false }) }
        // The check of the friendship is before the one of the library, so this message still leaves.
        assertEquals("FRIENDSHIP_PAUSED", outcome())
        app.settings.setAccountFederation(SetAccountFederationRequest { accountId = owner.id; enabled = true })
        var messages = 0
        beforeMessage(3) { ann.remove(friendId) }
        val end = assertFailsWith<FederationException> { eve.library(id).collect { messages++ } }
        assertEquals(FederationError.NOT_FRIENDS, end.error)
        assertEquals(3, messages)
        assertEquals("NOT_FRIENDS", outcome())
    }

    /** The friendship ends before the last check. Without it, the caller gets a signed OK for the complete library. */
    @Test
    fun checksTheFriendshipBeforeTheEnd() = test {
        owner.setBooks { listOf(FakeBook()) }
        val friendId = ann.friendId("eve")
        beforeMessage(2) { ann.remove(friendId) }
        assertEquals("NOT_FRIENDS", outcome())
    }

    @Test
    fun answersAKnownVersionWithOneMessage() = test {
        owner.setBooks { listOf(FakeBook()) }
        val version = library().header().version
        assertEquals(16, version.size)
        val same = library(version)
        assertTrue(same.single().let { listOf(it).header().unchanged })
        assertEquals("" to 0, same.header().ownerDisplayName to same.header().itemCount)
        assertEquals("2 messages", outcome(ByteString(ByteArray(16))))
        assertEquals("2 messages", outcome(ByteString(1)))
    }

    /** One book with 1,000 long reviews. */
    @Test
    fun splitsALargeBook() = test {
        val book = FakeBook(reviews = List(1_000) { "$it".padEnd(10_000, 'é') })
        owner.setBooks { listOf(FakeBook(), book) }
        val answer = library()
        assertTrue(answer.size > 15 && answer.bytes().all { it.size <= 1024 * 1024 }, "${answer.size}")
        val batches = answer.batches()
        val reads = batches.flatMap { it.items }.single { it.id == book.id }.reads + batches.flatMap { batch -> batch.moreReads.flatMap { it.reads } }
        assertEquals(book.reviews, reads.map { it.review })
        assertIs<RemoteRoom.Open>(readRemoteRoom(answer, null, "ann"))
    }

    /** The largest header of v1 fits into one message, and the reader accepts it. */
    @Test
    fun sendsTheLargestLibrary() = test {
        owner.setBooks { List(20_000) { FakeBook() } }
        owner.extraShelves = 499
        val answer = library()
        assertTrue(answer.bytes().all { it.size <= 1024 * 1024 })
        assertEquals(20_000, assertIs<RemoteRoom.Open>(readRemoteRoom(answer, null, "ann")).room.header.itemCount)
        owner.setBooks { it + FakeBook() }
        assertEquals("LIBRARY_TOO_LARGE", outcome())
    }

    @Test
    fun limitsTheReadsOfOneFriendship() = test {
        owner.setBooks { listOf(FakeBook()) }
        val version = library().header().version
        val bob = app.person("bob")
        val other = Stranger(app, "other.example")
        val otherId = other.befriend(bob)
        repeat(29) { assertEquals("2 messages", outcome()) }
        val limited = assertFailsWith<FederationException> { library() }
        assertEquals(FederationError.RATE_LIMITED, limited.error)
        assertTrue(checkNotNull(limited.retryAfter) in 1.minutes..10.minutes)
        // A wrong version doesn't open another way, and each try counts.
        assertEquals("RATE_LIMITED", outcome(ByteString(ByteArray(16))))
        repeat(119) { assertEquals("1 messages", outcome(version)) }
        assertEquals("RATE_LIMITED", outcome(version))
        assertEquals("1 messages", other.outcome(other.library(otherId)))
    }

    @Test
    fun limitsTheCoversOfOneFriendship() = test {
        repeat(300) { assertEquals("NO_COVER", cover("x")) }
        assertEquals("RATE_LIMITED", cover("x"))
    }

    @Test
    fun givesACoverOnlyForAVisibleItem() = test {
        val (shown, hidden, plain) = List(3) { FakeBook() }
        val onCart = FakeBook(isOnCart = true)
        app.catalog.withoutCover += plain.editionId
        owner.setBooks { listOf(shown, hidden, plain, onCart) }
        owner.hide(hidden)
        owner.setSwitches(cart = false)
        val bob = app.person("bob").also { person -> person.owner.setBooks { listOf(FakeBook()) } }
        assertEquals("4 messages", cover(shown.id))
        val without = listOf(hidden.id, plain.id, onCart.id, bob.owner.books.single().id, Uuid.random().toString(), "", "key-${shown.editionId}")
        for (item in without) assertEquals("NO_COVER", cover(item))

        for ((number, expected) in listOf(3 to "NO_COVER", 4 to "ABORTED", 6 to "ABORTED")) {
            owner.hide(shown, isHidden = false)
            app.library.restartCounts()
            app.library.beforeItem = { if (it == number - 1) owner.hide(shown) }
            assertEquals(expected, cover(shown.id), "check $number")
        }
        app.library.beforeItem = {}
        owner.hide(shown, isHidden = false)
        val friendId = ann.friendId("eve")
        app.library.restartCounts()
        app.library.beforeItem = { if (it == 3) ann.remove(friendId) }
        assertEquals("NOT_FRIENDS", cover(shown.id))
        assertEquals("NOT_FRIENDS", cover(shown.id))
    }

    /** The owner comes from the record. Another friendship, another reader, and another key get nothing. */
    @Test
    fun onlyTheFriendGetsAnAnswer() = test {
        val book = FakeBook()
        owner.setBooks { listOf(book) }
        val other = Stranger(app, "other.example").introduce()
        for (caller in listOf(other)) {
            assertEquals("NOT_FRIENDS", caller.outcome(caller.library(id)))
            assertEquals("NOT_FRIENDS", caller.outcome(caller.cover(id, book.id)))
        }
        assertEquals("NOT_FRIENDS", eve.outcome(eve.library(id, from = "mallory")))
        assertEquals("NOT_FRIENDS", eve.outcome(eve.library(Uuid.random())))
        val key = eve.key
        eve.key = InstanceKey.generate()
        assertEquals("FRIENDSHIP_PAUSED", outcome())
        assertEquals("FRIENDSHIP_PAUSED", cover(book.id))
        eve.key = key
        assertEquals("2 messages", outcome())
    }

    /** P-049 */
    @Test
    fun aReadLeavesNoTrace() = test {
        val book = FakeBook()
        owner.setBooks { listOf(book) }
        library()
        fun dump() = app.select("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1") { it.getString(1) }
            .associateWith { table -> app.select("SELECT to_jsonb(t) FROM \"$table\" t") { it.getString(1) }.sorted() }

        val before = dump()
        val view = ann.view()
        app.clock.advance(1.hours)
        library(library().header().version)
        cover(book.id)
        cover("unknown")
        eve.outcome(eve.library(Uuid.random()))
        assertEquals(before, dump())
        assertEquals(view, ann.view())
    }

    /** A hostile owner of many domains gets only a part of the memory, and the other friends still get an answer. */
    @Test
    fun oneOwnerHasOnlyAPartOfTheMemory() = runBlocking {
        val memory = VisitMemory(256, 128, 100.milliseconds) { throw FederationException(FederationError.RATE_LIMITED) }
        val done = CompletableDeferred<Unit>()
        coroutineScope {
            repeat(2) { launch { memory.reserve("evil.example") { done.await() } } }
            delay(50.milliseconds)
            assertEquals(FederationError.RATE_LIMITED, assertFailsWith<FederationException> { memory.reserve("evil.example") {} }.error)
            // Two other owners at the same time.
            memory.reserve("b.example") { memory.reserve("c.example") {} }
            done.complete(Unit)
        }
        memory.reserve("evil.example") { it.resizeTo(1) }
        // A room above the share gets the complete share.
        memory.reserve("evil.example") { it.resizeTo(Long.MAX_VALUE / 2) }
        memory.reserve("b.example") { memory.reserve("c.example") { memory.reserve("d.example") { memory.reserve("e.example") {} } } }
    }
}
