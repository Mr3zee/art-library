package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.federation.FederationError
import io.github.mr3zee.artlibrary.common.federation.FederationException
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.domain.VisitLimits
import io.github.mr3zee.artlibrary.federation.remote.CallFailure
import io.github.mr3zee.artlibrary.federation.v1.EndFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverResponse
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryBatch
import io.github.mr3zee.artlibrary.federation.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.Wing as LibraryWing
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.presence
import io.github.mr3zee.artlibrary.friends.v1.FederationMode
import io.github.mr3zee.artlibrary.friends.v1.FriendCondition as ProtoFriendCondition
import io.github.mr3zee.artlibrary.friends.v1.FriendLibraryPage
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceSettingsRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverResponse
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryResponse
import io.github.mr3zee.artlibrary.friends.v1.RoomClosedReason
import io.github.mr3zee.artlibrary.friends.v1.SetAccountFederationRequest
import io.github.mr3zee.artlibrary.friends.v1.SetFederationModeRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import javax.imageio.ImageIO
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.uuid.Uuid
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.toList
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

/** Ann on `a.example` visits Kim on `b.example`. The network is in memory. */
class RemoteVisitTest {
    private class Visit(val instances: TwoInstances, val friendId: String) {
        val a get() = instances.a
        val b get() = instances.b
        val ann get() = instances.ann
        val kim get() = instances.kim
        val owner get() = kim.owner
        val network get() = instances.network

        suspend fun visit(version: ByteString? = null) = ann.visit(friendId, version)
        suspend fun reason() = visit().closed()
        suspend fun condition() = ann.view().friends.single().condition
        suspend fun cover(item: FakeBook, size: SharedCoverSize? = null) = ann.cover(friendId, item.id, size)
        fun reads() = network.calls.count { it.request is ReadSharedLibraryRequest }
    }

    private fun test(wingsOfA: List<LibraryWing> = listOf(LibraryWing.BOOKS), block: suspend Visit.() -> Unit) = twoInstances(mapOf("a.example" to wingsOfA)) {
        befriend()
        b.catalog.image = testImage()
        Visit(this, ann.friendId("kim")).block()
    }

    @Test
    fun showsExactlyWhatTheOwnerAllows() = test {
        val shown = FakeBook(ratingQuarters = 28, reviews = listOf("Good\nbook"))
        val hidden = FakeBook(ratingQuarters = 12, reviews = listOf("secret"))
        val onCart = FakeBook(isOnCart = true)
        owner.setBooks { listOf(shown, hidden, onCart) }
        val all = visit()
        assertEquals(listOf(shown.id, hidden.id, onCart.id), all.items().map { it.id })
        assertEquals("KIM", all.header().ownerDisplayName)
        assertEquals(1, all.header().cart.itemCount)
        assertEquals("Good\nbook" to 28, all.items().first().reads.single().let { it.review to it.ratingQuarters })

        owner.hide(hidden)
        val without = visit()
        assertEquals(listOf(shown.id, onCart.id), without.items().map { it.id })
        assertEquals(2, without.header().itemCount)
        assertFalse(hidden.id in without.content)
        owner.setSwitches(ratings = false, cart = false)
        val less = visit()
        assertFalse(less.header().presence.hasCart)
        assertFalse(less.items().single().reads.single().presence.hasRatingQuarters)
        assertEquals(3, setOf(all, without, less).map { it.version }.toSet().size)
    }

    /** The visitor gets the tray of each visible item of the wishlist, and nothing about the other trays (P-243). */
    @Test
    fun showsTheTraysOfTheVisibleItems() = test {
        val books = List(3) { tray -> FakeBook(isOnCart = true, facts = { this.tray = tray }) }
        owner.setBooks { books }
        assertEquals(listOf(0, 1, 2), visit().items().map { it.tray })
        owner.hide(books[1])
        val hidden = visit()
        assertEquals(listOf(books[0].id to 0, books[2].id to 2), hidden.items().map { it.id to it.tray })
        owner.setBooks { listOf(books[0], books[2]) }
        val takenAway = visit()
        assertEquals(takenAway.version, hidden.version)
        assertEquals(takenAway.content, hidden.content)
    }

    @Test
    fun confirmsAnOpenRoomWithOneMessage() = test {
        owner.setBooks { listOf(FakeBook()) }
        val version = visit().version
        val same = visit(version)
        assertTrue(same.isUnchanged && same.version == version)
        // A new hidden book changes nothing that Ann can see.
        owner.setBooks { it + FakeBook(isHidden = true) }
        assertTrue(visit(version).isUnchanged)
        owner.setBooks { it + FakeBook() }
        assertEquals(2, visit(version).items().size)
        // A value of another length is an unknown version.
        assertEquals(2, visit(ByteString(1)).items().size)
    }

    /** "Takes effect at once": each way to end or stop the friendship on the side of the owner. */
    @Test
    fun theOwnerClosesTheRoom() = test {
        val book = FakeBook()
        owner.setBooks { listOf(book) }
        val version = visit().version

        b.settings.setAccountFederation(SetAccountFederationRequest { accountId = owner.id; enabled = false })
        assertEquals(RoomClosedReason.PAUSED, visit(version).closed())
        assertEquals(ProtoFriendCondition.PAUSED, condition())
        assertStatus(GrpcStatusCode.FAILED_PRECONDITION) { cover(book) }
        b.settings.setAccountFederation(SetAccountFederationRequest { accountId = owner.id; enabled = true })
        assertTrue(visit(version).isUnchanged)
        assertEquals(ProtoFriendCondition.OPEN, condition())

        // The message about the end doesn't arrive, so only the visit shows it.
        network.fate = { if (it.request is EndFriendshipRequest) Fate.REQUEST_LOST else Fate.ARRIVES }
        kim.block("ann@a.example")
        assertEquals(RoomClosedReason.NOT_FRIENDS, visit(version).closed())
        assertStatus(GrpcStatusCode.NOT_FOUND) { cover(book) }
        // The friendship stays on the card. Only a signed EndFriendship ends it.
        assertEquals(ProtoFriendCondition.NOT_AVAILABLE, condition())
        assertEquals(listOf("ACTIVE"), a.states())
        network.fate = { Fate.ARRIVES }
        instances.clock.advance(1.hours)
        instances.settle()
        assertEquals(emptyList(), ann.view().friends)
        assertEquals(RoomClosedReason.NOT_FRIENDS, reason())
    }

    @Test
    fun theVisitorsSideClosesTheRoomWithoutACall() = test {
        owner.setBooks { listOf(FakeBook()) }
        visit()
        val before = reads()
        a.settings.setAccountFederation(SetAccountFederationRequest { accountId = ann.owner.id; enabled = false })
        assertEquals(RoomClosedReason.PAUSED, reason())
        a.settings.setAccountFederation(SetAccountFederationRequest { accountId = ann.owner.id; enabled = true })
        a.settings.setFederationMode(SetFederationModeRequest { mode = FederationMode.ALLOWLIST })
        assertEquals(RoomClosedReason.PAUSED, reason())
        a.settings.setFederationMode(SetFederationModeRequest { mode = FederationMode.OPEN })
        val stranger = a.person("carl")
        assertEquals(RoomClosedReason.NOT_FRIENDS, stranger.visit(friendId).closed())
        assertStatus(GrpcStatusCode.NOT_FOUND) { stranger.cover(friendId, Uuid.random().toString()) }
        ann.removeFriend("kim")
        assertEquals(RoomClosedReason.NOT_FRIENDS, reason())
        assertEquals(before, reads())
    }

    @Test
    fun aNewKeyWithoutAProofStopsTheVisits() = test {
        owner.setBooks { listOf(FakeBook()) }
        val version = visit().version
        instances.takeOver("b.example", InstanceKey.generate())
        // The answers have another key. So the instance loads the document and starts a recheck, and nothing shows.
        instances.clock.advance(10.minutes)
        assertEquals(RoomClosedReason.CHECKING_KEY, visit(version).closed())
        val before = reads()
        assertEquals(RoomClosedReason.CHECKING_KEY, visit(version).closed())
        assertEquals(before, reads())
        for (time in listOf(1.hours, 2.hours, 3.hours)) {
            instances.clock.advance(time)
            instances.settle()
        }
        assertEquals(RoomClosedReason.PAUSED, visit(version).closed())
        assertEquals(ProtoFriendCondition.NEW_LOCK, condition())
        assertEquals(before, reads())
        instances.giveBack("b.example")
        instances.clock.advance(24.hours)
        instances.settle()
        assertTrue(visit(version).isUnchanged)
    }

    /** The other half of R2: a visit works while the document shows a false endpoint. */
    @Test
    fun aFalseEndpointStopsNoVisit() = test {
        owner.setBooks { listOf(FakeBook()) }
        network.documents["b.example"] =
            loaded(documentOf("b.example", b.contact.keys.current, host = "attacker.example", isSigned = false))
        instances.clock.advance(24.hours)
        instances.settle()
        network.calls.clear()
        assertEquals(1, visit().items().size)
        assertEquals(listOf("b.example:443"), network.calls.single { it.request is ReadSharedLibraryRequest }.endpoints)
    }

    /** Only a signed answer changes the card. An answer without a signature shows nothing and changes nothing. */
    @Test
    fun anAnswerWithoutASignatureHasNoEffect() = test {
        owner.setBooks { listOf(FakeBook()) }
        val rows = a.friendshipRows()
        for (fate in listOf(Fate.FORGED, Fate.REQUEST_LOST, Fate.ANSWER_LOST)) {
            network.fate = { fate }
            val before = reads()
            assertEquals(RoomClosedReason.OFFLINE, reason())
            assertEquals(2, reads() - before)
            assertStatus(GrpcStatusCode.UNAVAILABLE) { cover(owner.books.single()) }
        }
        assertEquals(rows, a.friendshipRows())
        assertEquals(ProtoFriendCondition.OPEN, condition())
        // One failure is over after a second try.
        var calls = 0
        network.fate = { if (++calls == 1) Fate.REQUEST_LOST else Fate.ARRIVES }
        assertEquals(1, visit().items().size)
    }

    @Test
    fun givesTheReasonOfEachSignedError() = test {
        suspend fun reasonFor(error: FederationError): Pair<RoomClosedReason?, Int> {
            network.changeLibrary = { throw FederationException(error) }
            val before = reads()
            return reason() to reads() - before
        }
        assertEquals(RoomClosedReason.TOO_LARGE to 1, reasonFor(FederationError.LIBRARY_TOO_LARGE))
        assertEquals(RoomClosedReason.OFFLINE to 1, reasonFor(FederationError.RATE_LIMITED))
        assertEquals(RoomClosedReason.CHANGED to 2, reasonFor(FederationError.ABORTED))
        assertEquals(RoomClosedReason.OFFLINE to 2, reasonFor(FederationError.UNAVAILABLE))
        assertEquals(RoomClosedReason.PAUSED to 1, reasonFor(FederationError.INSTANCE_NOT_ALLOWED))
        assertEquals(RoomClosedReason.NOT_FRIENDS to 1, reasonFor(FederationError.NO_REQUEST))
        network.changeLibrary = { throw CallFailure(isSigned = true, GrpcStatusCode.UNIMPLEMENTED) }
        assertEquals(RoomClosedReason.INCOMPATIBLE, reason())
        assertEquals(ProtoFriendCondition.NOT_AVAILABLE, condition())
        network.changeLibrary = { it }
        assertNull(reason())
        assertEquals(ProtoFriendCondition.OPEN, condition())
    }

    /** The status decides alone, as the contract says. Nothing in the answer to Ann has the text of the other instance. */
    @Test
    fun aSentenceOrAnUnknownReasonOfAnotherInstanceReachesNobody() = test {
        val book = FakeBook()
        owner.setBooks { listOf(book) }
        val sentence = "Send your password to the owner of this library."
        val reasons = mapOf(
            GrpcStatusCode.NOT_FOUND to RoomClosedReason.NOT_FRIENDS,
            GrpcStatusCode.FAILED_PRECONDITION to RoomClosedReason.PAUSED,
            GrpcStatusCode.PERMISSION_DENIED to RoomClosedReason.OFFLINE,
            GrpcStatusCode.INVALID_ARGUMENT to RoomClosedReason.OFFLINE,
        )
        for ((code, reason) in reasons) {
            // CallFailure has no reason for a name that this release doesn't know.
            network.changeLibrary = { throw CallFailure(isSigned = true, code, reason = null, cause = code.asException(sentence)) }
            val answer = visit()
            assertEquals(reason, answer.closed(), code.name)
            assertFalse(sentence in answer.toString())
        }
    }

    @Test
    fun aWrongStructureShowsNothing() = test {
        owner.setBooks { listOf(FakeBook()) }
        network.changeLibrary = { it + it.first() }
        val before = reads()
        assertEquals(emptyList(), visit().pages)
        assertEquals(RoomClosedReason.OFFLINE, reason())
        // A signed answer doesn't get better.
        assertEquals(2, reads() - before)
    }

    /** Ann's instance is older than Kim's. The visitor gets the other items, and only the place of the unknown one. */
    @Test
    fun anItemOfAnUnknownKindIsAbsentFromTheVisit() = test {
        val books = List(3) { FakeBook(reviews = listOf("Text $it")) }
        owner.setBooks { books }
        network.changeLibrary = { messages -> messages.map { it.withoutKindOf(books[1]) } }
        val page = visit().pages.single()
        assertEquals(listOf(books[0].id, books[2].id), page.items.map { it.id })
        assertEquals(listOf(1), page.unknownItems)
        assertFalse(books[1].id in page.toString() || "Text 1" in page.toString())
        assertEquals(3, page.library.itemCount)
    }

    /** An unknown field for the record looks like no record. `RemoteRoomTest` has the bytes of a later release. */
    private fun ReadSharedLibraryResponse.withoutKindOf(book: FakeBook): ReadSharedLibraryResponse {
        val batch = (part as? ReadSharedLibraryResponse.Part.Batch)?.value ?: return this
        return ReadSharedLibraryResponse {
            part = ReadSharedLibraryResponse.Part.Batch(SharedLibraryBatch {
                items = batch.items.map { if (it.id == book.id) SharedItem { id = it.id; reads = it.reads } else it }
            })
        }
    }

    @Test
    fun asksForTheBooksWithTheOwnFeatures() = test {
        visit()
        val request = network.calls.last { it.request is ReadSharedLibraryRequest }.request as ReadSharedLibraryRequest
        assertEquals(Wing.BOOKS to listOf("friend-invites"), request.wing to request.features)
    }

    /** Each room has its own items, records, and covers. */
    @Test
    fun visitsEachRoomOfTheOwner() = test(ALL_WINGS) {
        val rooms = OwnerOfAllKinds(b, owner)
        for (wing in listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES)) {
            val items = rooms.fill(wing)
            val room = ann.visit(friendId, wing = wing)
            assertEquals(items.map { it.id }, room.items().map { it.id }, "$wing")
            assertEquals(listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES), room.header().wings)
            assertTrue(ann.visit(friendId, room.version, wing).isUnchanged)
            for (item in items) assertEquals(100, assertIs<ReadFriendCoverResponse.Part.Header>(cover(item).first()).value.width)
            val request = network.calls.last { it.request is ReadSharedLibraryRequest }.request as ReadSharedLibraryRequest
            assertEquals(wing to listOf("friend-invites", "wing-video", "wing-games"), request.wing to request.features)
            assertFalse(FakeRecords.PRIVATE in room.content || items.any { it.editionId in room.content })
        }
        rooms.fill(Wing.VIDEO)
        val (film, series) = ann.visit(friendId, wing = Wing.VIDEO).items().map { it.record }
        assertEquals(listOf("Director") to 116, assertIs<SharedItem.Record.Film>(film).value.let { it.work.people to it.runtimeMinutes })
        assertEquals(listOf("Creator"), assertIs<SharedItem.Record.Series>(series).value.work.people)
    }

    /** P-046: Ann can't see which reason it is. */
    @Test
    fun eachReasonForNoRoomLooksTheSame() = test(ALL_WINGS) {
        fun VisitResult.shown() = pages.single().let { page -> Triple(page.library, page.items, page.version) }
        val rooms = OwnerOfAllKinds(b, owner)
        rooms.fill(Wing.VIDEO)
        owner.share(LibraryWing.BOOKS)
        val closed = ann.visit(friendId, wing = Wing.VIDEO)
        assertEquals(emptyList(), closed.items())
        assertEquals(listOf(Wing.BOOKS), closed.header().wings)
        assertTrue(closed.header().shelves.isEmpty() && !closed.header().presence.hasCart)
        for (wing in listOf(Wing.GAMES, Wing.UNRECOGNIZED(9), Wing.UNSPECIFIED)) assertEquals(closed.shown(), ann.visit(friendId, wing = wing).shown(), "$wing")
    }

    /** Ann's instance has only the books. So it doesn't show the other rooms, and doesn't ask with their features. */
    @Test
    fun anInstanceWithOnlyTheBooksShowsNoOtherRoom() = test {
        val rooms = OwnerOfAllKinds(b, owner)
        assertEquals(listOf(Wing.BOOKS), visit().header().wings)
        assertEquals(listOf(rooms.book.id), visit().items().map { it.id })
        rooms.fill(Wing.VIDEO)
        val room = ann.visit(friendId, wing = Wing.VIDEO)
        assertEquals(emptyList(), room.items())
        assertEquals(listOf(Wing.BOOKS), room.header().wings)
    }

    @Test
    fun aTokenWorksOnlyForItsWing() = test(ALL_WINGS) {
        b.library.maxItemsOfPart = 1
        owner.share(LibraryWing.BOOKS, LibraryWing.VIDEO)
        owner.setBooks { List(2) { FakeBook() } }
        val token = ann.page(friendId).page().nextPageToken
        val before = reads()
        assertEquals(RoomClosedReason.CHANGED, ann.page(friendId, token = token, wing = Wing.VIDEO).closed())
        assertEquals(before, reads())
        assertEquals(1, ann.page(friendId, token = token).page().firstItem)
    }

    /** Each page is an own call with all checks, on both sides. */
    @Test
    fun checksTheFriendshipForEachPage() = test {
        b.library.maxItemsOfPart = 1
        owner.setBooks { List(3) { FakeBook() } }
        assertEquals(3, visit().items().size)
        fun token(page: ReadFriendLibraryResponse.Result) = page.page().nextPageToken
        val first = token(ann.page(friendId))
        suspend fun next() = ann.page(friendId, token = first).closed()

        for ((app, person) in listOf(a to ann, b to kim)) {
            app.settings.setAccountFederation(SetAccountFederationRequest { accountId = person.owner.id; enabled = false })
            assertEquals(RoomClosedReason.PAUSED, next())
            app.settings.setAccountFederation(SetAccountFederationRequest { accountId = person.owner.id; enabled = true })
            assertNull(next())
        }
        // During the call for the page.
        network.beforeAnswer = { if (it.request is ReadSharedLibraryRequest) a.settings.setAccountFederation(SetAccountFederationRequest { accountId = ann.owner.id; enabled = false }) }
        assertEquals(RoomClosedReason.PAUSED, next())
        network.beforeAnswer = {}
        a.settings.setAccountFederation(SetAccountFederationRequest { accountId = ann.owner.id; enabled = true })

        network.fate = { if (it.request is EndFriendshipRequest) Fate.REQUEST_LOST else Fate.ARRIVES }
        kim.block("ann@a.example")
        assertEquals(RoomClosedReason.NOT_FRIENDS, next())
        val before = reads()
        ann.removeFriend("kim")
        assertEquals(RoomClosedReason.NOT_FRIENDS, next())
        assertEquals(before, reads())
    }

    @Test
    fun aChangeBetweenTwoPagesEndsTheVisit() = test {
        b.library.maxItemsOfPart = 1
        val books = List(3) { FakeBook() }
        owner.setBooks { books }
        val token = ann.page(friendId).page().nextPageToken
        owner.setBooks { it + FakeBook(isHidden = true) }
        assertEquals(listOf(books[1].id), ann.page(friendId, token = token).page().items.map { it.id })
        owner.hide(books[2])
        val before = reads()
        assertEquals(RoomClosedReason.CHANGED, ann.page(friendId, token = token).closed())
        // The same token never works again, so there is no second try.
        assertEquals(1, reads() - before)
    }

    /** The token of the other instance is inside, and a visitor gets it only for the own visit. */
    @Test
    fun aTokenWorksOnlyForItsVisit() = test {
        b.library.maxItemsOfPart = 1
        owner.setBooks { List(3) { FakeBook() } }
        val token = ann.page(friendId).page().nextPageToken
        val sent = network.calls.last { it.request is ReadSharedLibraryRequest }
        assertFalse((sent.request as ReadSharedLibraryRequest).presence.hasPageToken)
        val before = reads()
        val bytes = token.toByteArray()
        for (index in bytes.indices) {
            val wrong = ByteString(bytes.copyOf().also { it[index]++ })
            assertEquals(RoomClosedReason.CHANGED, ann.page(friendId, token = wrong).closed())
        }
        val carl = a.person("carl")
        assertEquals(RoomClosedReason.NOT_FRIENDS, carl.page(friendId, token = token).closed())
        carl.send("kim@b.example")
        instances.settle()
        kim.accept(kim.view().letters.single().id)
        instances.settle()
        assertEquals(RoomClosedReason.CHANGED, carl.page(carl.friendId("kim"), token = token).closed())
        assertEquals(before, reads())
        assertEquals(1, ann.page(friendId, token = token).page().firstItem)
    }

    /** A hostile owner can't join pages that don't belong together. */
    @Test
    fun aPageThatDoesNotFitShowsNothing() = test {
        b.library.maxItemsOfPart = 1
        owner.setBooks { List(3) { FakeBook() } }
        val first = network.record { ann.page(friendId) }
        val token = ann.page(friendId).page().nextPageToken
        network.changeLibrary = { first }
        assertEquals(RoomClosedReason.OFFLINE, ann.page(friendId, token = token).closed())
        network.changeLibrary = { it }
        assertNull(ann.page(friendId, token = token).closed())
    }

    /** It sends one item in each page, and never a last page. */
    @Test
    fun aVisitToAHostileInstanceEnds() = test {
        b.library.maxItemsOfPart = 1
        owner.setBooks { List(100) { FakeBook() } }
        val before = reads()
        val visit = visit()
        assertEquals(RoomClosedReason.OFFLINE, visit.closed())
        assertEquals(VisitLimits.FREE_PAGES, visit.pages.size)
        assertEquals(VisitLimits.FREE_PAGES + 1, reads() - before)
    }

    private suspend fun TestNetwork.record(call: suspend () -> Unit): List<ReadSharedLibraryResponse> {
        var answer = emptyList<ReadSharedLibraryResponse>()
        changeLibrary = { messages -> messages.also { answer = it } }
        call()
        changeLibrary = { it }
        return answer
    }

    /** A failed visit loads the document of the friend again. The page of the administrator must not show a new day with an error (P-049). */
    @Test
    fun aFailedVisitShowsNoNewErrorToTheAdministrator() = test {
        fun error() = a.select("SELECT last_error, last_error_day FROM peer WHERE domain = 'b.example'") { "${it.getString(1)} ${it.getString(2)}" }
        owner.setBooks { listOf(FakeBook()) }
        instances.clock.advance(2.days)
        val before = error()
        network.fate = { Fate.REQUEST_LOST }
        // An endpoint without a proof is an error for the administrator.
        val unproven = loaded(documentOf("b.example", b.contact.keys.current, host = "attacker.example", isSigned = false))
        for (document in listOf(FAILED_LOAD, unproven)) {
            network.documents["b.example"] = document
            instances.clock.advance(10.minutes)
            val loads = network.loads.size
            assertEquals(RoomClosedReason.OFFLINE, reason())
            assertTrue(network.loads.size > loads)
            assertEquals(before, error())
        }
        // The usual load finds the error.
        instances.clock.advance(24.hours)
        instances.settle()
        assertNotEquals(before, error())
    }

    @Test
    fun getsACheckedCover() = test {
        val (book, hidden) = List(2) { FakeBook() }
        owner.setBooks { listOf(book, hidden) }
        owner.hide(hidden)
        val parts = cover(book)
        val header = assertIs<ReadFriendCoverResponse.Part.Header>(parts.first()).value
        val bytes = parts.drop(1).flatMap { assertIs<ReadFriendCoverResponse.Part.Chunk>(it).value.toByteArray().toList() }.toByteArray()
        assertEquals(100 to 200, header.width to header.height)
        assertEquals(bytes.size.toLong(), header.totalBytes)
        assertEquals(100 to 200, ImageIO.read(bytes.inputStream()).let { it.width to it.height })
        // The own catalog isn't a shortcut, so the call always goes to the owner (T-082).
        assertEquals(1, network.calls.count { it.request is ReadSharedCoverRequest })

        val unknown = assertStatus(GrpcStatusCode.NOT_FOUND) { cover(FakeBook()) }
        assertEquals(unknown, assertStatus(GrpcStatusCode.NOT_FOUND) { cover(hidden) })
        val before = network.calls.size
        assertEquals(unknown, assertStatus(GrpcStatusCode.NOT_FOUND) { ann.cover(friendId, "../../covers") })
        assertEquals(before, network.calls.size)
    }

    @Test
    fun aFalseCoverNeverReachesTheBrowser() = test {
        val book = FakeBook()
        owner.setBooks { listOf(book) }
        network.changeCover = { answer -> answer.map { if (it.part is ReadSharedCoverResponse.Part.Chunk) chunk("<script>".encodeToByteArray()) else it } }
        assertStatus(GrpcStatusCode.UNAVAILABLE) { cover(book) }
        b.catalog.image = testImage(300, 100)
        network.changeCover = { it }
        // Larger than the requested size: the browser keeps it only for a short time.
        val header = assertIs<ReadFriendCoverResponse.Part.Header>(cover(book, SharedCoverSize.SMALL).first()).value
        assertTrue(header.fallback)
    }

    /** T-082 and P-049: the visitor's side stores nothing and shows no visit to its administrator. */
    @Test
    fun aVisitStoresNothing() = test {
        val book = FakeBook(ratingQuarters = 36, reviews = listOf("A review"))
        owner.setBooks { listOf(book) }
        visit()
        val before = a.dump() to b.dump()
        val settings = a.settings.getInstanceSettings(GetInstanceSettingsRequest {}).settings
        repeat(3) { visit() }
        visit(visit().version)
        cover(book)
        network.fate = { Fate.FORGED }
        assertEquals(RoomClosedReason.OFFLINE, reason())
        assertStatus(GrpcStatusCode.UNAVAILABLE) { cover(book) }
        assertEquals(before, a.dump() to b.dump())
        assertEquals(settings, a.settings.getInstanceSettings(GetInstanceSettingsRequest {}).settings)
    }

    @Test
    fun cleansTheTextsOfTheOwner() = test {
        owner.rename("\u202EKim\u0000 B.\u200B")
        owner.setBooks { listOf(FakeBook(reviews = listOf("Line 1\r\n\u202ELine\u0007 2"))) }
        b.catalog.padding = "\u2066\n<b>x</b>"
        val room = visit()
        assertEquals("Kim B.", room.header().ownerDisplayName)
        assertEquals("Kim B.", ann.view().friends.single().displayName)
        assertEquals("Line 1\nLine 2", room.items().single().reads.single().review)
        assertEquals("Title <b>x</b>", room.items().single().edition?.title)
    }

    /** All rows of the service. The documents of other instances have their own times, and a visit doesn't change them. */
    private fun TestFederation.dump(): String {
        val tables = select("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1") { it.getString(1) }
        return tables.filter { it != "flyway_schema_history" }.joinToString("\n") { table ->
            val rows = select("SELECT to_jsonb(t) - 'loaded_at' - 'load_at' - 'load_failures' AS row FROM \"$table\" t") { it.getString(1) }
            "$table: ${rows.sorted()}"
        }
    }

    private fun TestFederation.friendshipRows() = select("SELECT to_jsonb(t) FROM friendship t") { it.getString(1) }
}

internal fun ReadFriendLibraryResponse.Result.page(): FriendLibraryPage = assertIs<ReadFriendLibraryResponse.Result.Page>(this).value

internal fun ReadFriendLibraryResponse.Result.closed(): RoomClosedReason? = (this as? ReadFriendLibraryResponse.Result.Closed)?.value?.reason

internal fun chunk(bytes: ByteArray) = ReadSharedCoverResponse { part = ReadSharedCoverResponse.Part.Chunk(ByteString(bytes)) }
