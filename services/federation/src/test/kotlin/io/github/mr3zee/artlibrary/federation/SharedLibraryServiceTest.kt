@file:OptIn(ExperimentalRpcApi::class)

package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.catalog.v1.Film
import io.github.mr3zee.artlibrary.catalog.v1.Game
import io.github.mr3zee.artlibrary.catalog.v1.GameEdition
import io.github.mr3zee.artlibrary.catalog.v1.GamePart
import io.github.mr3zee.artlibrary.catalog.v1.Record
import io.github.mr3zee.artlibrary.catalog.v1.Season
import io.github.mr3zee.artlibrary.catalog.v1.Series
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.common.federation.FederationError
import io.github.mr3zee.artlibrary.common.federation.FederationException
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.common.federation.PageMemory
import io.github.mr3zee.artlibrary.federation.grpc.CatalogRecords
import io.github.mr3zee.artlibrary.federation.grpc.InstanceWings
import io.github.mr3zee.artlibrary.federation.grpc.LibraryPage
import io.github.mr3zee.artlibrary.federation.grpc.OwnLibraries
import io.github.mr3zee.artlibrary.federation.grpc.PageTokens
import io.github.mr3zee.artlibrary.federation.grpc.VisitMemory
import io.github.mr3zee.artlibrary.federation.remote.AskedWing
import io.github.mr3zee.artlibrary.federation.remote.ReadLimits
import io.github.mr3zee.artlibrary.federation.remote.RemotePage
import io.github.mr3zee.artlibrary.federation.remote.RemotePlace
import io.github.mr3zee.artlibrary.federation.remote.SEND_TIME_LIMIT
import io.github.mr3zee.artlibrary.federation.remote.SharedLibraryServiceImpl
import io.github.mr3zee.artlibrary.federation.remote.readRemotePage
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryRequest
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.SharedBuiltInStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedCopy
import io.github.mr3zee.artlibrary.federation.v1.SharedCover
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverCrop
import io.github.mr3zee.artlibrary.federation.v1.SharedFrontCrop
import io.github.mr3zee.artlibrary.federation.v1.SharedFilm
import io.github.mr3zee.artlibrary.federation.v1.SharedGame
import io.github.mr3zee.artlibrary.federation.v1.SharedGameCopy
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedOpinion
import io.github.mr3zee.artlibrary.federation.v1.SharedOwnPlatform
import io.github.mr3zee.artlibrary.federation.v1.SharedPageStart
import io.github.mr3zee.artlibrary.federation.v1.SharedPlayExtent
import io.github.mr3zee.artlibrary.federation.v1.SharedPose
import io.github.mr3zee.artlibrary.federation.v1.SharedRead
import io.github.mr3zee.artlibrary.federation.v1.SharedSeason
import io.github.mr3zee.artlibrary.federation.v1.SharedSeries
import io.github.mr3zee.artlibrary.federation.v1.SharedSeriesSeason
import io.github.mr3zee.artlibrary.federation.v1.SharedStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedVenue
import io.github.mr3zee.artlibrary.federation.v1.SharedVideoMedium
import io.github.mr3zee.artlibrary.federation.v1.SharedWork
import io.github.mr3zee.artlibrary.federation.v1.Wing
import io.github.mr3zee.artlibrary.catalog.v1.copy
import io.github.mr3zee.artlibrary.federation.v1.copy
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.presence
import io.github.mr3zee.artlibrary.friends.v1.SetAccountFederationRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.CoverCrop
import io.github.mr3zee.artlibrary.library.v1.CoverCrops
import io.github.mr3zee.artlibrary.library.v1.FrontCrop
import io.github.mr3zee.artlibrary.library.v1.GameCopy
import io.github.mr3zee.artlibrary.library.v1.Holding
import io.github.mr3zee.artlibrary.library.v1.ItemKind
import io.github.mr3zee.artlibrary.library.v1.ItemStatus
import io.github.mr3zee.artlibrary.library.v1.OwnPlatform
import io.github.mr3zee.artlibrary.library.v1.PlayExtent
import io.github.mr3zee.artlibrary.library.v1.SharedItem as LibraryItem
import io.github.mr3zee.artlibrary.library.v1.SharedOpinion as LibraryOpinion
import io.github.mr3zee.artlibrary.library.v1.SharedPose as LibraryPose
import io.github.mr3zee.artlibrary.library.v1.SharedRead as LibraryRead
import io.github.mr3zee.artlibrary.library.v1.SharedSeason as LibrarySeason
import io.github.mr3zee.artlibrary.library.v1.Venue
import io.github.mr3zee.artlibrary.library.v1.VideoMedium
import io.github.mr3zee.artlibrary.library.v1.Wing as LibraryWing
import io.github.mr3zee.artlibrary.library.v1.invoke
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.time.measureTime
import kotlin.uuid.Uuid
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.io.bytestring.ByteString
import kotlinx.io.readByteArray
import kotlinx.rpc.grpc.marshaller.grpcMarshallerOf
import kotlinx.rpc.internal.utils.ExperimentalRpcApi
import org.junit.jupiter.api.Tag

private val allFeatures = listOf("wing-video", "wing-games")

/** What another instance gets from this one. Eve is a friend of Ann and writes her calls by hand. */
class SharedLibraryServiceTest {
    private class Visit(val app: TestFederation, val ann: Person, val eve: Stranger, val id: Uuid) {
        val owner get() = ann.owner
        suspend fun page(version: ByteString? = null, token: ByteString? = null, wing: Wing = Wing.BOOKS, features: List<String> = emptyList()) =
            eve.library(id, version = version, token = token, wing = wing, features = features).toList()

        /** All pages of one visit. */
        suspend fun pages(wing: Wing = Wing.BOOKS, features: List<String> = emptyList()): List<List<ReadSharedLibraryResponse>> {
            val pages = mutableListOf(page(wing = wing, features = features))
            while (true) pages += page(token = pages.last().token() ?: return pages, wing = wing, features = features)
        }

        suspend fun outcome(version: ByteString? = null, token: ByteString? = null) = eve.outcome(eve.library(id, version = version, token = token))
        suspend fun cover(item: String) = eve.outcome(eve.cover(id, item))

        /** Runs [action] for the check [number] of the library. A page has one before its first message and one before its end. */
        fun beforeCheck(number: Int, action: suspend () -> Unit) {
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

    /** The messages without the token, which is different each time. */
    private fun List<ReadSharedLibraryResponse>.bytes() = map { message ->
        val part = message.part
        val content = if (part !is ReadSharedLibraryResponse.Part.Start) message else ReadSharedLibraryResponse {
            this.part = ReadSharedLibraryResponse.Part.Start(SharedPageStart {
                version = part.value.version
                unchanged = part.value.unchanged
                if (part.value.presence.hasLibrary) library = part.value.library
                firstItem = part.value.firstItem
                wing = part.value.wing
            })
        }
        listOf(content, message).map { grpcMarshallerOf<ReadSharedLibraryResponse>().encode(it).readByteArray() }.let { it[0].toList() to it[1].size }
    }

    private fun List<ReadSharedLibraryResponse>.size() = sumOf { grpcMarshallerOf<ReadSharedLibraryResponse>().encode(it).readByteArray().size }

    /** About 300 KB, so a page has one of them. */
    private fun largeBook() = FakeBook(reviews = List(30) { "$it".padEnd(10_000, 'x') })

    /** The reader of the other instance puts the pages together. */
    private fun read(pages: List<List<ReadSharedLibraryResponse>>, wing: Wing = Wing.BOOKS): List<LibraryPage> {
        var place: RemotePlace? = null
        return pages.map { messages ->
            assertIs<RemotePage.Open>(readRemotePage(messages, AskedWing(wing, allFeatures), place, null, "ann")).also { place = it.next }.page
        }
    }

    /** The condition for the release: hidden and deleted are equal byte for byte, also with an item that the catalog doesn't know. */
    @Test
    fun hiddenIsTheSameAsDeleted() = test {
        val shown = List(3) { FakeBook(ratingQuarters = 20, reviews = listOf("Text")) }
        val hidden = listOf(FakeBook(isHidden = true, statusId = owner.statuses[0]), FakeBook(isHidden = true, isOnCart = true))
        val lost = FakeBook(statusId = owner.statuses[1])
        app.catalog.missing += lost.editionId
        // Also with a page for each item.
        for (maxItems in listOf(500, 1)) {
            app.library.maxItemsOfPart = maxItems
            owner.setBooks { listOf(shown[0], hidden[0], shown[1], lost, hidden[1], shown[2]) }
            val before = pages()
            for (book in hidden + lost) assertFalse(book.id in before.toString() || book.editionId in before.toString())
            assertFalse(shown.any { it.editionId in before.toString() })
            owner.setBooks { shown }
            assertEquals(before.map { it.bytes() }, pages().map { it.bytes() })
        }
    }

    /** The messages for a wing without the wing itself, which only repeats the request. */
    private suspend fun Visit.answerFor(wing: Wing, version: ByteString? = null, features: List<String> = emptyList()): String {
        val messages = page(version, wing = wing, features = features)
        assertEquals(wing, messages.start().wing)
        return messages.toString().replace(wing.toString(), "WING")
    }

    /** The three ways to have no wing for a friend: it is closed in this release, no release has it, and the request names none. */
    private val closedWings = listOf(Wing.VIDEO, Wing.GAMES, Wing.UNRECOGNIZED(9), Wing.UNSPECIFIED)

    /** P-046: the friend can't tell a wing that the owner doesn't show from a wing that doesn't exist. */
    @Test
    fun eachClosedWingHasTheSameAnswer() = test {
        val features = listOf("friend-invites", "wing-video", "wing-games")
        owner.setBooks { listOf(FakeBook(statusId = owner.statuses[0]), FakeBook(isOnCart = true), FakeBook(isHidden = true)) }
        val full = closedWings.flatMap { listOf(answerFor(it), answerFor(it, features = features)) }
        // The answer has nothing of the books, so an owner without a book has the same one.
        owner.setBooks { emptyList() }
        val empty = closedWings.map { answerFor(it) }
        assertEquals(1, (full + empty).toSet().size)

        val start = page(wing = Wing.VIDEO).single().let { listOf(it).start() }
        assertEquals(listOf(Wing.BOOKS), start.library.wings)
        assertEquals("ann", start.library.ownerDisplayName.lowercase())
        assertEquals(0 to 0, start.library.itemCount to start.library.shelves.size)
        assertFalse(start.library.presence.hasCart || start.presence.hasNextPageToken)
        // A known version works as for the books.
        assertEquals(1, closedWings.map { answerFor(it, version = start.version) }.toSet().size)
        assertTrue(page(start.version, wing = Wing.GAMES).start().unchanged)
    }

    /** A change of the books has no effect on a closed wing, also between its checks. */
    @Test
    fun aClosedWingDoesNotShowAChangeOfTheBooks() = test {
        owner.setBooks { listOf(FakeBook()) }
        val before = page(wing = Wing.VIDEO)
        for (number in 1..2) {
            beforeCheck(number) { owner.setBooks { it + FakeBook() } }
            assertEquals(before.toString(), page(wing = Wing.VIDEO).toString(), "check $number")
        }
    }

    /** `library` has the rule for the wings. So it must get the wing of the request in each call of a page, and never one that the friend doesn't know. */
    @Test
    fun theLibraryGetsTheWingOfTheRequest() = test {
        owner.setBooks { listOf(FakeBook()) }
        val features = listOf("wing-video", "wing-games")
        val wings = mapOf(
            Wing.BOOKS to LibraryWing.BOOKS, Wing.VIDEO to LibraryWing.VIDEO, Wing.GAMES to LibraryWing.GAMES,
            Wing.UNSPECIFIED to LibraryWing.UNSPECIFIED, Wing.UNRECOGNIZED(9) to LibraryWing.UNSPECIFIED,
        )
        for ((wing, expected) in wings) for (known in listOf(features, emptyList())) {
            app.library.askedWings.clear()
            app.library.askedKinds.clear()
            page(wing = wing, features = known)
            val calls = if (wing == Wing.BOOKS) setOf("outline", "items", "counter") else setOf("outline", "counter")
            val ofLibrary = if (known.isEmpty() && wing != Wing.BOOKS) LibraryWing.UNSPECIFIED else expected
            assertEquals(calls.map { it to ofLibrary }.toSet(), app.library.askedWings.toSet(), "$wing, $known")
            val kinds = if (known.isEmpty()) listOf(ItemKind.BOOK) else listOf(ItemKind.BOOK, ItemKind.FILM, ItemKind.SERIES, ItemKind.GAME)
            assertEquals(setOf(kinds), app.library.askedKinds.toSet(), "$wing, $known")
        }
    }

    /** The list has the shared wings in the order of the rooms. A wing that the friend's instance doesn't know changes nothing for it, also not the version. */
    @Test
    fun theHeaderNamesTheSharedWings() = test {
        val features = listOf("wing-games", "wing-video")
        suspend fun start(features: List<String>) = page(features = features).start().let { it.library.wings to it.version }
        val (books, version) = start(emptyList())
        assertEquals(listOf(Wing.BOOKS), books)
        owner.share(LibraryWing.GAMES, LibraryWing.BOOKS, LibraryWing.VIDEO)
        assertEquals(listOf(Wing.GAMES, Wing.BOOKS, Wing.VIDEO), start(features).first)
        assertEquals(listOf(Wing.BOOKS) to version, start(emptyList()))
        assertEquals(listOf(Wing.GAMES, Wing.BOOKS), start(listOf("wing-games")).first)
        // The books are closed now, and the friend still gets the list.
        owner.share(LibraryWing.GAMES)
        owner.setBooks { listOf(FakeBook()) }
        val closed = page(features = features).start().library
        assertEquals(listOf(Wing.GAMES) to 0, closed.wings to closed.itemCount)
        assertEquals(0, closed.shelves.size)
    }

    /** The owner closes the wing between two pages. */
    @Test
    fun aClosedWingEndsAVisit() = test {
        owner.setBooks { List(2) { largeBook() } }
        val token = page().token()
        owner.share()
        assertEquals("ABORTED", eve.outcome(eve.library(id, token = token)))
    }

    // The facts of an item.

    private suspend fun Visit.sentItems(wing: Wing): List<SharedItem> =
        page(wing = wing, features = allFeatures).flatMap { (it.part as? ReadSharedLibraryResponse.Part.Batch)?.value?.items.orEmpty() }

    /** What the reader of the other instance shows, after its checks. */
    private suspend fun Visit.shownItems(wing: Wing = Wing.BOOKS): List<SharedItem> = read(pages(wing, allFeatures), wing).flatMap { it.items }

    /** The record of each kind, and the facts that the kind can have. */
    private class Sample(val wing: Wing, val record: Record.Details, val expected: SharedItem.Record, val facts: LibraryItem.Builder.() -> Unit, val shown: SharedItem.Builder.() -> Unit)

    private val work = SharedWork {
        title = "Title"
        people = listOf("One", "Two")
        year = 1984
        cover = SharedCover { width = 100; height = 200; dominantColors = listOf("#112233") }
    }

    private val film = Sample(
        Wing.VIDEO, Record.Details.Film(Film { directors = listOf("One", "Two"); runtimeMinutes = 116 }),
        SharedItem.Record.Film(SharedFilm { work = this@SharedLibraryServiceTest.work; runtimeMinutes = 116 }),
        facts = {
            copies = listOf(Holding { kind = Holding.Kind.Video(VideoMedium.UHD_BLU_RAY) })
            reads = listOf(LibraryRead { date = "2020"; venue = Venue.HOME })
            status = ItemStatus { kind = ItemStatus.Kind.BuiltIn(BuiltInStatus.DROPPED) }
        },
        shown = {
            copies = listOf(SharedCopy { kind = SharedCopy.Kind.Video(SharedVideoMedium.UHD_BLU_RAY) })
            reads = listOf(SharedRead { date = "2020"; venue = SharedVenue.HOME })
            status = SharedStatus { kind = SharedStatus.Kind.BuiltIn(SharedBuiltInStatus.DROPPED) }
        },
    )
    private val series = Sample(
        Wing.VIDEO,
        Record.Details.Series(Series {
            creators = listOf("One", "Two")
            seasons = listOf(Season { number = 0 }, Season { number = 1; name = "First"; episodes = 8; year = 1984 })
        }),
        SharedItem.Record.Series(SharedSeries {
            work = this@SharedLibraryServiceTest.work
            seasons = listOf(SharedSeriesSeason { number = 0 }, SharedSeriesSeason { number = 1; name = "First"; episodes = 8; year = 1984 })
        }),
        facts = {
            seasons = listOf(LibrarySeason { season = 2; episodes = 3; opinion = LibraryOpinion { ratingQuarters = 16; review = "So far" } })
            reads = listOf(LibraryRead { date = "2020"; season = 0; venue = Venue.CINEMA })
            status = ItemStatus { kind = ItemStatus.Kind.BuiltIn(BuiltInStatus.WAITING) }
        },
        shown = {
            seasons = listOf(SharedSeason { season = 2; episodes = 3; opinion = SharedOpinion { ratingQuarters = 16; review = "So far" } })
            reads = listOf(SharedRead { date = "2020"; season = 0; venue = SharedVenue.CINEMA })
            status = SharedStatus { kind = SharedStatus.Kind.BuiltIn(SharedBuiltInStatus.WAITING) }
        },
    )
    private val game = Sample(
        Wing.GAMES,
        Record.Details.Game(Game {
            developers = listOf("One", "Two")
            publishers = listOf(FakeRecords.PRIVATE)
            editions = listOf(GameEdition { platform = "PLAYSTATION_4"; case = "BLU_RAY_CASE" })
            parts = listOf(GamePart { name = FakeRecords.PRIVATE })
        }),
        SharedItem.Record.Game(SharedGame { work = this@SharedLibraryServiceTest.work }),
        facts = {
            edition = GameCopy { platform = "OTHER"; caseFamily = "OTHER"; ownPlatform = OwnPlatform { name = "Vectrex"; code = "VX" } }
            copies = listOf(Holding { kind = Holding.Kind.Game(GameCopy { platform = "PC"; caseFamily = "DIGITAL"; store = "GOG" }) })
            totalMinutes = 90
            reads = listOf(LibraryRead { date = "2020"; extent = PlayExtent.EVERYTHING; minutes = 0 })
            status = ItemStatus { kind = ItemStatus.Kind.BuiltIn(BuiltInStatus.ENDLESS) }
        },
        shown = {
            mainCopy = SharedGameCopy { platform = "OTHER"; caseFamily = "OTHER"; ownPlatform = SharedOwnPlatform { name = "Vectrex"; code = "VX" } }
            copies = listOf(SharedCopy { kind = SharedCopy.Kind.Game(SharedGameCopy { platform = "PC"; caseFamily = "DIGITAL"; store = "GOG" }) })
            totalMinutes = 90
            reads = listOf(SharedRead { date = "2020"; extent = SharedPlayExtent.EVERYTHING; minutes = 0 })
            status = SharedStatus { kind = SharedStatus.Kind.BuiltIn(SharedBuiltInStatus.ENDLESS) }
        },
    )

    private fun Visit.add(sample: Sample): FakeBook {
        val item = FakeBook(facts = {
            sample.facts(this)
            coverCrops = CoverCrops {
                coverKey = FakeRecords.PRIVATE
                standing = CoverCrop { left = 1; top = 2; height = 3 }
                lying = CoverCrop { left = 4; top = 5; height = 6 }
                if (sample.wing == Wing.VIDEO) poster = CoverCrop { left = 7; top = 8; height = 5_009 }
                if (sample == series) front = FrontCrop { middleX = 10; middleY = 11; size = 5_012 }
            }
        })
        app.records.records[item.editionId] = FakeRecords.record(item.editionId, sample.record, "Title")
        owner.setBooks { listOf(item) }
        return item
    }

    /** Each fact of `library` and of the catalog has its place in the contract. */
    @Test
    fun aFriendGetsEachFactOfAnItem() = test {
        owner.share(LibraryWing.BOOKS, LibraryWing.VIDEO, LibraryWing.GAMES)
        for (sample in listOf(film, series, game)) {
            val added = add(sample)
            val expected = SharedItem {
                id = added.id
                record = sample.expected
                pose = SharedPose.STANDING
                sample.shown(this)
                standingCrop = SharedCoverCrop { left = 1; top = 2; height = 3 }
                lyingCrop = SharedCoverCrop { left = 4; top = 5; height = 6 }
                if (sample.wing == Wing.VIDEO) posterCrop = SharedCoverCrop { left = 7; top = 8; height = 5_009 }
                if (sample == series) frontCrop = SharedFrontCrop { middleX = 10; middleY = 11; size = 5_012 }
            }
            assertEquals(expected, sentItems(sample.wing).single())
            // The other side keeps all of them.
            assertEquals(expected, shownItems(sample.wing).single())
        }
    }

    /** The key of a picture is a hash of the picture. */
    @Test
    fun aFriendNeverGetsTheKeyOfAPicture() = test {
        owner.share(LibraryWing.VIDEO)
        val added = add(series)
        assertEquals(FakeRecords.PRIVATE, app.records.records.getValue(added.editionId).cover.key)
        assertTrue(sentItems(Wing.VIDEO).single().presence.run { hasPosterCrop && hasFrontCrop })
        assertFalse(FakeRecords.PRIVATE in page(wing = Wing.VIDEO, features = allFeatures).toString())
    }

    /** The owner gave the series a new picture, and the parts are still the ones of the old picture. */
    @Test
    fun aFriendGetsNoPartOfAnOldCover() = test {
        owner.share(LibraryWing.VIDEO)
        val added = add(series)
        val withParts = sentItems(Wing.VIDEO).single()
        val record = app.records.records.getValue(added.editionId)
        val before = page(wing = Wing.VIDEO, features = allFeatures).toString()
        app.records.records[added.editionId] = record.copy { cover = record.cover.copy { key = "another" } }
        val withoutParts = sentItems(Wing.VIDEO).single()
        assertTrue(withParts.presence.run { hasStandingCrop && hasLyingCrop && hasPosterCrop && hasFrontCrop })
        assertFalse(withoutParts.presence.run { hasStandingCrop || hasLyingCrop || hasPosterCrop || hasFrontCrop })
        assertEquals(withParts.record, withoutParts.record)
        // The version of the room changes too, so the friend's instance doesn't keep the old parts.
        assertTrue(before != page(wing = Wing.VIDEO, features = allFeatures).toString())
    }

    /** The record of the catalog has more: "a user typed it", outside keys, the original title, publishers, parts, and the hash of the cover. */
    @Test
    fun aFriendGetsNoOtherValueOfARecord() = test {
        owner.share(LibraryWing.VIDEO, LibraryWing.GAMES)
        for (sample in listOf(film, series, game)) {
            val added = add(sample)
            val answer = page(wing = sample.wing, features = allFeatures).toString()
            assertTrue("Title" in answer)
            for (secret in listOf(FakeRecords.PRIVATE, "PLAYSTATION_4", added.editionId, owner.id)) assertFalse(secret in answer, secret)
        }
    }

    /** The catalog can have a newer release than this service. */
    @Test
    fun aRecordOfAnUnknownKindIsAbsent() = test {
        owner.share(LibraryWing.VIDEO)
        val items = List(2) { FakeBook() }
        owner.setBooks { items }
        app.records.records[items[0].editionId] = FakeRecords.record(items[0].editionId, details = null)
        assertEquals(listOf(items[1].id), shownItems(Wing.VIDEO).map { it.id })
    }

    /** One call of the catalog has at most 200 records, because the largest ones don't fit into one message. */
    @Test
    fun readsTheRecordsInSmallParts() = test {
        owner.share(LibraryWing.VIDEO)
        owner.setBooks { List(500) { FakeBook() } }
        assertEquals(500, shownItems(Wing.VIDEO).size)
        assertTrue(app.records.calls.all { it <= 200 }, "${app.records.calls}")
    }

    /**
     * The largest library that an honest owner can have: the largest header, and items with each value at its limit. Each page is below the limits of the
     * reader, with a margin, and the reader accepts it.
     */
    @Test
    fun noPageOfTheLargestItemsIsAboveTheLimits() = test {
        fun text(length: Int) = "\uD83D\uDCDA".repeat(length)
        owner.share(LibraryWing.VIDEO, LibraryWing.GAMES)
        owner.extraShelves = 1_999
        val names = List(50) { text(200) }
        val own = GameCopy { platform = "OTHER"; caseFamily = "OTHER"; ownPlatform = OwnPlatform { name = text(60); code = "VX" } }
        val kinds = mapOf(
            Record.Details.Film(Film { directors = names }) to Wing.VIDEO,
            Record.Details.Series(Series { creators = names; seasons = List(150) { Season { number = it; name = text(100); episodes = 10_000; year = 1984 } } }) to Wing.VIDEO,
            Record.Details.Game(Game { developers = names }) to Wing.GAMES,
        )
        val small = mapOf(Wing.VIDEO to film.record, Wing.GAMES to game.record)
        for ((details, wing) in kinds) {
            val items = List(4) { index ->
                val reads = List(500) { LibraryRead { date = "2020-01-01"; ratingQuarters = 40; if (index % 2 == 0) review = text(100) } }
                FakeBook(facts = {
                    this.reads = reads
                    opinion = LibraryOpinion { ratingQuarters = 40; review = text(10_000) }
                    if (details is Record.Details.Series) seasons = List(150) { LibrarySeason { season = it; episodes = 10_000; opinion = LibraryOpinion { review = text(430) } } }
                    if (details is Record.Details.Game) copies = List(50) { Holding { kind = Holding.Kind.Game(own) } }
                    if (details is Record.Details.Film) copies = List(50) { Holding { kind = Holding.Kind.Video(VideoMedium.DVD) } }
                })
            } + List(300) { FakeBook() }
            for (item in items) app.records.records[item.editionId] = FakeRecords.record(item.editionId, small.getValue(wing))
            for (item in items.take(4)) app.records.records[item.editionId] = FakeRecords.record(item.editionId, details, text(500))
            owner.setBooks { items }
            val pages = pages(wing, allFeatures)
            val bytes = pages.maxOf { it.size() }
            val memory = pages.maxOf(::memoryOf)
            println("$wing: ${pages.size} pages, at most $bytes bytes and $memory bytes of memory")
            assertTrue(bytes <= 1024 * 1024 && pages.all { it.size <= 64 }, "$bytes")
            assertTrue(memory <= 14L * 1024 * 1024 * 4 / 5, "$memory")
            val read = read(pages, wing)
            assertEquals(items.map { it.id }, read.flatMap { it.items }.map { it.id })
            assertEquals(2_000, read.sumOf { page -> page.continuedReads.size + page.items.sumOf { it.reads.size } })
        }
    }

    /** `library` limits the texts of the owner in each part, but only this service knows the texts of the records. The contract allows 1 MiB. */
    @Test
    fun aPageOfLongTextsStopsAtItsBytes() = test {
        owner.share(LibraryWing.VIDEO)
        val details = Record.Details.Film(Film { directors = List(50) { "\uD83D\uDCDA".repeat(100) } })
        val items = List(100) { FakeBook() }
        for (item in items) app.records.records[item.editionId] = FakeRecords.record(item.editionId, details)
        owner.setBooks { items }
        val pages = pages(Wing.VIDEO, allFeatures)
        val largest = pages.maxOf { it.size() }
        assertTrue(largest in 350 * 1024..390 * 1024, "$largest")
        assertEquals(items.map { it.id }, read(pages, Wing.VIDEO).flatMap { it.items }.map { it.id })
    }

    /** Many small values need little space in a message and much memory at the reader. So the bytes of a page alone are no limit for its memory. */
    @Test
    fun aPageOfSmallValuesStopsAtTheMemoryOfTheReader() = test {
        owner.share(LibraryWing.VIDEO)
        val details = Record.Details.Series(Series { seasons = List(150) { Season { number = it } } })
        // The header needs memory too.
        owner.extraShelves = 1_999
        val items = List(200) { FakeBook(facts = { seasons = List(150) { LibrarySeason { season = it; episodes = 1 } } }) }
        for (item in items) app.records.records[item.editionId] = FakeRecords.record(item.editionId, details)
        owner.setBooks { items }
        val pages = pages(Wing.VIDEO, allFeatures)
        println("Small values: ${pages.size} pages, at most ${pages.maxOf { it.size() }} bytes and ${pages.maxOf(::memoryOf)} bytes of memory")
        assertTrue(pages.maxOf(::memoryOf) in PageMemory.BUDGET * 9 / 10..PageMemory.BUDGET)
        assertTrue(pages.maxOf { it.size() } < 300 * 1024)
        assertEquals(items.map { it.id }, read(pages, Wing.VIDEO).flatMap { it.items }.map { it.id })
    }

    /** The estimate of the reader, which accepts 14 MiB. `LibraryAnswerMemoryTest` compares it with the messages. */
    private fun memoryOf(page: List<ReadSharedLibraryResponse>): Long = page.sumOf { message ->
        when (val part = message.part) {
            is ReadSharedLibraryResponse.Part.Start -> if (part.value.presence.hasLibrary) PageMemory.ofHeader(bytesOf(part.value.library)) else 0
            is ReadSharedLibraryResponse.Part.Batch ->
                part.value.items.sumOf { PageMemory.ofItem(bytesOf(it)) } + part.value.moreReads.flatMap { it.reads }.sumOf { PageMemory.ofRead(bytesOf(it)) }
            null -> 0
        }
    }

    private fun bytesOf(header: SharedLibraryHeader): ByteArray = grpcMarshallerOf<SharedLibraryHeader>().encode(header).readByteArray()
    private fun bytesOf(item: SharedItem): ByteArray = grpcMarshallerOf<SharedItem>().encode(item).readByteArray()
    private fun bytesOf(read: SharedRead): ByteArray = grpcMarshallerOf<SharedRead>().encode(read).readByteArray()

    /** An item without a record is absent. So it must not matter that it is the bottom of a stack, and that the owner hides it. */
    private fun leavesNoTraceInAStack(itemsOfPart: Int) = test {
        val (lying, above) = LibraryPose.LYING to LibraryPose.ON_ITEM_BEFORE
        val books = listOf(LibraryPose.STANDING, lying, above, above, lying, LibraryPose.FACE_OUT).map { FakeBook(pose = it) }
        app.library.maxItemsOfPart = itemsOfPart
        for (missing in books.indices) {
            app.catalog.missing.clear()
            app.catalog.missing += books[missing].editionId
            owner.setBooks { books }
            val before = shownItems()
            val version = page().start().version
            // `library` gives the poses among the items that aren't hidden.
            owner.setBooks {
                val next = books.getOrNull(missing + 1)?.takeIf { books[missing].pose == lying && it.pose == above }
                books.filter { it != books[missing] }.map { if (it == next) it.copy(pose = lying) else it }
            }
            val after = shownItems()
            assertEquals(before, after, "$missing")
            assertEquals(version, page().start().version, "$missing")
            assertTrue(before.zipWithNext().none { (first, second) -> first.pose == SharedPose.STANDING && second.pose == SharedPose.ON_ITEM_BEFORE })
        }
    }

    /** A part of the answer of `library` can start in a stack. Two tests, because one friend can have only 30 reads. */
    @Test
    fun anItemWithoutARecordLeavesNoTraceInAStack() = leavesNoTraceInAStack(itemsOfPart = 500)

    @Test
    fun anItemWithoutARecordLeavesNoTraceInAStackInSmallParts() = leavesNoTraceInAStack(itemsOfPart = 1)

    /** The hash of an item from `library` doesn't have the pose, so the version must add it. */
    @Test
    fun eachPoseHasItsVersion() = test {
        val (first, second) = List(2) { FakeBook(pose = LibraryPose.LYING) }
        val poses = listOf(LibraryPose.STANDING, LibraryPose.FACE_OUT, LibraryPose.LYING, LibraryPose.ON_ITEM_BEFORE)
        val versions = poses.map { pose ->
            owner.setBooks { listOf(first, second.copy(pose = pose)) }
            page().start().version
        }
        assertEquals(poses.size, versions.toSet().size)
    }

    /** One item can have 256 KiB of reviews of its seasons without one read. */
    @Test
    fun aLargeItemWithoutReadsIsInOneMessage() = test {
        val text = "ж".repeat(10_000)
        owner.share(LibraryWing.VIDEO)
        val items = List(2) { FakeBook(facts = { seasons = List(13) { LibrarySeason { season = it; episodes = 1; opinion = LibraryOpinion { review = text } } } }) }
        for (item in items) app.records.records[item.editionId] = FakeRecords.record(item.editionId, series.record)
        owner.setBooks { items }
        assertEquals(listOf(13, 13), shownItems(Wing.VIDEO).map { it.seasons.size })
    }

    /** The checks of the friendship come first, so a stranger learns nothing from the wing. */
    @Test
    fun aWingOpensNothingWithoutAFriendship() = test {
        ann.remove(ann.friendId("eve"))
        for (wing in closedWings + Wing.BOOKS) assertEquals("NOT_FRIENDS", eve.outcome(eve.library(id, wing = wing)))
    }

    @Test
    fun aTokenWorksOnlyForItsWing() = test {
        owner.share(LibraryWing.BOOKS, LibraryWing.VIDEO)
        owner.setBooks { List(2) { largeBook() } }
        val token = page().token()
        assertEquals("ABORTED", eve.outcome(eve.library(id, token = token, wing = Wing.VIDEO)))
        assertEquals("ABORTED", eve.outcome(eve.library(id, token = token, wing = Wing.UNSPECIFIED)))
        // Both wings are open here, so only the token protects them.
        assertEquals("ABORTED", eve.outcome(eve.library(id, token = token, wing = Wing.VIDEO, features = allFeatures)))
        assertEquals(1, page(token = token).start().firstItem)
    }

    @Test
    fun anInvisibleChangeDoesNotEndTheVisit() = test {
        // Its rating is a part of the library, so the version of `library` changes.
        val lost = FakeBook(reviews = listOf("Text"))
        app.catalog.missing += lost.editionId
        owner.setBooks { List(4) { largeBook() } + lost }
        val expected = pages()
        assertEquals(4, expected.size)
        for (number in 1..8) {
            beforeCheck(number) {
                owner.setBooks { it + FakeBook(isHidden = true) }
                // The friend doesn't see the item without an edition either.
                owner.setBooks { books -> books.map { if (it.id == lost.id) it.copy(ratingQuarters = number) else it } }
            }
            assertEquals(expected.map { it.bytes() }, pages().map { it.bytes() }, "check $number")
        }
    }

    /** The friend never got the item without an edition, so its place must have no effect on the visit. */
    @Test
    fun aLostItemBetweenTwoPagesDoesNotEndTheVisit() = test {
        val lost = List(2) { FakeBook() }
        val books = List(3) { largeBook() }
        app.catalog.missing += lost.map { it.editionId }
        val all = listOf(books[0], lost[0], lost[1], books[1], books[2])
        val changes = mapOf<String, () -> Unit>(
            "hidden" to { owner.setBooks { list -> list.map { if (it in lost) it.copy(isHidden = true) else it } } },
            "deleted" to { owner.setBooks { it - lost.toSet() } },
            "moved" to { owner.setBooks { it - lost.toSet() + lost } },
        )
        for (maxItems in listOf(500, 1)) {
            app.library.maxItemsOfPart = maxItems
            owner.setBooks { all }
            val expected = pages()
            assertEquals(3, expected.size)
            for ((name, change) in changes) {
                owner.setBooks { all }
                val token = page().token()
                change()
                assertEquals(expected[1].bytes(), page(token = token).bytes(), "$name, $maxItems items")
                // The change comes after the page moved over the first lost item.
                owner.setBooks { all }
                val nextToken = page().token()
                val reads = AtomicInteger()
                app.library.aroundRead = { read ->
                    if (reads.incrementAndGet() == 2) change()
                    read()
                }
                assertEquals(expected[1].bytes(), page(token = nextToken).bytes(), "$name during the page, $maxItems items")
                app.library.aroundRead = { it() }
            }
        }
    }

    @Test
    fun aVisibleChangeEndsTheVisit() = test {
        val books = List(4) { largeBook() }
        owner.setBooks { books }
        val token = page().token()
        for (number in 1..2) {
            for (value in listOf(null, token)) {
                owner.setBooks { books }
                beforeCheck(number) { owner.hide(books[3]) }
                assertEquals("ABORTED", outcome(token = value), "check $number")
            }
        }
        app.library.beforeCounter = {}
        assertEquals("ABORTED", outcome(token = token))
        assertEquals("ABORTED", outcome(token = ByteString(1)))
        assertEquals(3, read(pages()).sumOf { it.items.size })
        // It changes all the time.
        app.library.beforeCounter = { owner.rename("Ann $it") }
        assertEquals("ABORTED", outcome())
    }

    /** Each page checks the friendship at its start, before its first message, and before its signature. */
    @Test
    fun theEndOfTheFriendshipEndsEachPage() = test {
        owner.setBooks { List(4) { largeBook() } }
        val friendId = ann.friendId("eve")
        val token = page().token()
        suspend fun setFederation(isEnabled: Boolean) =
            app.settings.setAccountFederation(SetAccountFederationRequest { accountId = owner.id; enabled = isEnabled })
        for (value in listOf(null, token)) {
            // The check of the friendship is before the one of the library, so the first message still leaves.
            beforeCheck(1) { setFederation(false) }
            assertEquals("FRIENDSHIP_PAUSED", outcome(token = value))
            assertEquals("FRIENDSHIP_PAUSED", outcome(token = value))
            setFederation(true)
        }
        var messages = 0
        beforeCheck(1) { ann.remove(friendId) }
        val end = assertFailsWith<FederationException> { eve.library(id, token = token).collect { messages++ } }
        assertEquals(FederationError.NOT_FRIENDS, end.error)
        assertTrue(messages > 0)
        // A valid token, a wrong one, and none have the same answer.
        for (value in listOf(null, token, ByteString(1))) assertEquals("NOT_FRIENDS", outcome(token = value))
    }

    /** A token has no effect for another friendship, another reader, another owner, or another instance. */
    @Test
    fun aTokenWorksOnlyForItsFriendship() = test {
        app.library.maxItemsOfPart = 1
        val books = List(3) { FakeBook() }
        owner.setBooks { books }
        val token = page().token()
        assertEquals("2 messages", outcome(token = token))
        val bob = app.person("bob").also { person -> person.owner.setBooks { books } }
        val other = Stranger(app, "other.example")
        val others = listOf(
            eve to (eve.befriend(ann, "mallory") to "mallory"), eve to (eve.befriend(bob) to "eve"), other to (other.befriend(ann) to "eve"),
        )
        for ((caller, friendship) in others) {
            val (friendshipId, reader) = friendship
            assertEquals("2 messages", caller.outcome(caller.library(friendshipId, reader)))
            assertEquals("ABORTED", caller.outcome(caller.library(friendshipId, reader, token = token)))
        }
        // A new friendship with the same friend.
        ann.remove(ann.view().friends.single { it.address.text == "eve@evil.example" }.id)
        assertEquals("NOT_FRIENDS", outcome(token = token))
        app.clock.advance(1.days)
        val newId = eve.befriend(ann)
        assertEquals("ABORTED", eve.outcome(eve.library(newId, token = token)))
        assertEquals("2 messages", eve.outcome(eve.library(newId)))
    }

    @Test
    fun answersAKnownVersionWithOneMessage() = test {
        owner.setBooks { listOf(FakeBook()) }
        val version = page().start().version
        assertEquals(16, version.size)
        val same = page(version)
        assertTrue(same.single().let { listOf(it).start().unchanged })
        assertFalse(same.start().presence.hasLibrary)
        assertEquals("2 messages", outcome(ByteString(ByteArray(16))))
        assertEquals("2 messages", outcome(ByteString(1)))
    }

    /** One book with 1,000 long reviews. */
    @Test
    fun splitsALargeBook() = test {
        val book = FakeBook(reviews = List(1_000) { "$it".padEnd(10_000, 'é') })
        owner.setBooks { listOf(FakeBook(), book, FakeBook()) }
        val pages = pages()
        assertTrue(pages.size > 40 && pages.all { it.size() <= 1024 * 1024 && it.size <= 64 }, "${pages.size}")
        val read = read(pages)
        assertEquals(owner.books.map { it.id }, read.flatMap { it.items }.map { it.id })
        assertEquals(book.reviews, read.flatMap { page -> page.continuedReads + page.items.flatMap { it.reads } }.map { it.review })
    }

    /** The page with the largest header of v1 is below the limits, and the reader accepts it. */
    @Test
    fun sendsTheLargestLibrary() = test {
        owner.setBooks { List(20_000) { FakeBook() } }
        owner.extraShelves = 1_999
        val pages = pages()
        assertTrue(pages.all { it.size() <= 1024 * 1024 && it.size <= 64 })
        assertEquals(20_000, read(pages).sumOf { it.items.size })
        assertEquals(40, pages.size)
        owner.setBooks { books -> books + List(180_000) { FakeBook() } }
        assertEquals(200_000, page().start().library.itemCount)
        owner.setBooks { it + FakeBook() }
        assertEquals("LIBRARY_TOO_LARGE", outcome())
    }

    @Test
    fun limitsThePagesOfOneFriendship() = test {
        app.library.maxItemsOfPart = 1
        owner.setBooks { listOf(FakeBook(), FakeBook()) }
        val token = page().token()
        repeat(ReadLimits.PAGES) { assertEquals("2 messages", outcome(token = token)) }
        assertEquals("RATE_LIMITED", outcome(token = token))
        // A wrong token counts too, and the first pages have their own limit.
        assertEquals("RATE_LIMITED", outcome(token = ByteString(1)))
        assertEquals("2 messages", outcome())
    }

    @Test
    fun theTimeToSendAPageIsTenSeconds() = assertEquals(10.seconds, SEND_TIME_LIMIT)

    /** The object is the one of the port for other instances, with the real limits. The time limit of a call is 30 seconds. */
    @Test
    @Tag("slow")
    fun aStalledPageOfTheRealPortEndsAfterTenSeconds() = test {
        owner.setBooks { listOf(FakeBook()) }
        val libraries = app.contact.sharedLibraries
        val request = ReadSharedLibraryRequest { friendshipId = ByteString(id.toByteArray()); readerUserName = "eve"; wing = Wing.BOOKS }
        val time = measureTime {
            val end = assertFailsWith<FederationException> {
                withTimeout(25.seconds) {
                    libraries.readLibrary(eve.caller, request).collect {
                        assertTrue(libraries.heldMemoryMib > 0)
                        awaitCancellation()
                    }
                }
            }
            assertEquals(FederationError.ABORTED, end.error)
        }
        assertTrue(time in 9.seconds..15.seconds, "$time")
        assertEquals(0, libraries.heldMemoryMib)
    }

    /** A peer that doesn't take its page loses it after some seconds. Before that, it holds only the memory of one page. */
    @Test
    fun aStalledPageEnds() = test {
        owner.setBooks { List(3) { largeBook() } }
        val memory = VisitMemory(16, 8, 100.milliseconds) { throw FederationException(FederationError.RATE_LIMITED) }
        val libraries = SharedLibraryServiceImpl(
            app.contact.messages, OwnLibraries(app.library.sharingService, CatalogRecords(app.catalog, app.records), InstanceWings(app.library.accountService)), memory, PageTokens(), sendTimeLimit = 1.seconds,
        )
        val request = ReadSharedLibraryRequest { friendshipId = ByteString(id.toByteArray()); readerUserName = "eve"; wing = Wing.BOOKS }
        val time = measureTime {
            val end = assertFailsWith<FederationException> {
                withTimeout(20.seconds) {
                    libraries.readLibrary(eve.caller, request).collect {
                        assertTrue(memory.usedMib in 1..7, "${memory.usedMib}")
                        awaitCancellation()
                    }
                }
            }
            assertEquals(FederationError.ABORTED, end.error)
        }
        assertTrue(time < 10.seconds, "$time")
        assertEquals(0, memory.usedMib)
        assertTrue(libraries.readLibrary(eve.caller, request).toList().size > 1)
    }

    @Test
    fun limitsTheReadsOfOneFriendship() = test {
        owner.setBooks { listOf(FakeBook()) }
        val version = page().start().version
        val bob = app.person("bob")
        val other = Stranger(app, "other.example")
        val otherId = other.befriend(bob)
        repeat(29) { assertEquals("2 messages", outcome()) }
        val limited = assertFailsWith<FederationException> { page() }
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

    /** The cover of a film is behind the same checks, and the item tells which part of the catalog has it. */
    @Test
    fun givesTheCoverOfEachKind() = test {
        val items = ItemKind.entries.filter { it != ItemKind.UNSPECIFIED }.map { FakeBook(kind = it) }
        owner.setBooks { items }
        for (item in items) assertEquals("4 messages", cover(item.id), "${item.kind}")
        app.records.missing += items.map { it.editionId }
        assertEquals(listOf("4 messages") + List(3) { "NO_COVER" }, items.map { cover(it.id) })
        owner.setBooks { listOf(FakeBook(kind = ItemKind.UNSPECIFIED)) }
        assertEquals("NO_COVER", cover(owner.books.single().id))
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
        page()
        fun dump() = app.select("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1") { it.getString(1) }
            .associateWith { table -> app.select("SELECT to_jsonb(t) FROM \"$table\" t") { it.getString(1) }.sorted() }

        val before = dump()
        val view = ann.view()
        app.clock.advance(1.hours)
        page(page().start().version)
        cover(book.id)
        cover("unknown")
        eve.outcome(eve.library(Uuid.random()))
        assertEquals(before, dump())
        assertEquals(view, ann.view())
    }

    /** A hostile owner of many domains gets only a part of the memory, and the other friends still get an answer. The pools are the real ones. */
    @Test
    fun oneOwnerHasOnlyAPartOfTheMemory() = runBlocking {
        for ((total, share) in listOf(57 to 28, 112 to 56, 256 to 128)) {
            val memory = VisitMemory(total, share, 100.milliseconds) { throw FederationException(FederationError.RATE_LIMITED) }
            val done = CompletableDeferred<Unit>()
            coroutineScope {
                val pages = share / 8
                repeat(pages) { launch { memory.reserve("evil.example") { done.await() } } }
                delay(50.milliseconds)
                assertEquals(FederationError.RATE_LIMITED, assertFailsWith<FederationException> { memory.reserve("evil.example") {} }.error)
                assertEquals(pages * 8, memory.usedMib)
                // Other owners at the same time.
                memory.reserve("b.example") { memory.reserve("c.example") { memory.reserve("d.example") {} } }
                done.complete(Unit)
            }
            assertEquals(0, memory.usedMib)
            // A page above the share gets the complete share, and never the complete pool.
            memory.reserve("evil.example") {
                it.resizeTo(Long.MAX_VALUE / 2)
                assertEquals(share, memory.usedMib)
                memory.reserve("b.example") {}
            }
            assertEquals(0, memory.usedMib)
        }
    }
}

private fun List<ReadSharedLibraryResponse>.start() = assertIs<ReadSharedLibraryResponse.Part.Start>(first().part).value
private fun List<ReadSharedLibraryResponse>.token(): ByteString? = start().let { if (it.presence.hasNextPageToken) it.nextPageToken else null }
