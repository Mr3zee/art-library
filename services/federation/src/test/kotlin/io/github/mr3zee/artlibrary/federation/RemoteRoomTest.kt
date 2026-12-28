package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.domain.AccountLimits
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.ManualEditionLimits
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.VisitLimits
import io.github.mr3zee.artlibrary.federation.remote.AskedWing
import io.github.mr3zee.artlibrary.federation.remote.RemotePage
import io.github.mr3zee.artlibrary.federation.remote.RemotePlace
import io.github.mr3zee.artlibrary.federation.remote.readRemotePage
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.SharedBookFormat
import io.github.mr3zee.artlibrary.federation.v1.SharedBuiltInStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedCart
import io.github.mr3zee.artlibrary.federation.v1.SharedCopy
import io.github.mr3zee.artlibrary.federation.v1.SharedCover
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverCrop
import io.github.mr3zee.artlibrary.federation.v1.SharedFrontCrop
import io.github.mr3zee.artlibrary.federation.v1.SharedCustomStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedEdition
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionKey
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionSource
import io.github.mr3zee.artlibrary.federation.v1.SharedFilm
import io.github.mr3zee.artlibrary.federation.v1.SharedGame
import io.github.mr3zee.artlibrary.federation.v1.SharedGameCopy
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedItemReads
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryBatch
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
import io.github.mr3zee.artlibrary.federation.v1.SharedShelf
import io.github.mr3zee.artlibrary.federation.v1.SharedStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedVenue
import io.github.mr3zee.artlibrary.federation.v1.SharedVideoMedium
import io.github.mr3zee.artlibrary.federation.v1.SharedWork
import io.github.mr3zee.artlibrary.federation.v1.Wing
import io.github.mr3zee.artlibrary.federation.v1.copy
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.presence
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.flow.toList
import kotlinx.io.Buffer
import kotlinx.io.bytestring.ByteString
import kotlinx.io.readByteArray
import kotlinx.rpc.grpc.marshaller.grpcMarshallerOf
import kotlinx.rpc.internal.utils.ExperimentalRpcApi

/** The checks of the answer of a hostile instance, which can have any value in a valid message. */
class RemoteRoomTest {
    private val version = ByteString(ByteArray(16) { 7 })
    private val token = ByteString(9)

    private fun edition(title: String = "Title", change: SharedEdition.Builder.() -> Unit = {}) = SharedEdition {
        this.title = title
        change()
    }

    private fun item(id: String, edition: SharedEdition = edition(), reads: List<SharedRead> = emptyList(), change: SharedItem.Builder.() -> Unit = {}) =
        SharedItem {
            this.id = id
            record = SharedItem.Record.Edition(edition)
            this.reads = reads
            change()
        }

    private fun shelf(id: String, items: Int = 0) = SharedShelf {
        this.id = id
        name = "Shelf"
        itemCount = items
    }

    private fun start(asked: Wing = Wing.BOOKS, change: SharedPageStart.Builder.() -> Unit = {}) = ReadSharedLibraryResponse {
        part = ReadSharedLibraryResponse.Part.Start(SharedPageStart {
            version = this@RemoteRoomTest.version
            wing = asked
            change()
        })
    }

    /** The first page. */
    private fun first(
        count: Int,
        shelves: List<SharedShelf>,
        cart: Int? = null,
        next: ByteString? = null,
        asked: Wing = Wing.BOOKS,
        change: SharedLibraryHeader.Builder.() -> Unit = {},
    ) = start(asked) {
        library = SharedLibraryHeader {
            ownerDisplayName = "Kim"
            this.shelves = shelves
            cart?.let { this.cart = SharedCart { itemCount = it } }
            itemCount = count
            wings = listOf(asked)
            change()
        }
        next?.let { nextPageToken = it }
    }

    private fun batch(vararg items: SharedItem, more: List<SharedItemReads> = emptyList()) = ReadSharedLibraryResponse {
        part = ReadSharedLibraryResponse.Part.Batch(SharedLibraryBatch {
            this.items = items.toList()
            moreReads = more
        })
    }

    private fun more(id: String, count: Int) = more(id, List(count) { SharedRead {} })

    private fun more(id: String, reads: List<SharedRead>) = SharedItemReads {
        itemId = id
        this.reads = reads
    }

    private fun read(vararg messages: ReadSharedLibraryResponse, place: RemotePlace? = null, known: ByteString? = null, asked: Wing = Wing.BOOKS) =
        readRemotePage(messages.toList(), AskedWing(asked, listOf("wing-video", "wing-games")), place, known, "kim")

    private fun open(vararg messages: ReadSharedLibraryResponse, place: RemotePlace? = null, asked: Wing = Wing.BOOKS) =
        assertIs<RemotePage.Open>(read(*messages, place = place, asked = asked))
    private fun single(item: SharedItem, asked: Wing = Wing.BOOKS) = open(first(1, listOf(shelf("s", 1)), asked = asked), batch(item), asked = asked).page.items.single()

    // Films, series, and games.

    private fun work(change: SharedWork.Builder.() -> Unit = { title = "Title" }) = SharedWork(change)
    private fun film(change: SharedFilm.Builder.() -> Unit = {}) = SharedItem.Record.Film(SharedFilm { work = work(); change() })
    private fun series(change: SharedSeries.Builder.() -> Unit = {}) = SharedItem.Record.Series(SharedSeries { work = work(); change() })
    private fun game(change: SharedGame.Builder.() -> Unit = {}) = SharedItem.Record.Game(SharedGame { work = work(); change() })

    private fun media(id: String, record: SharedItem.Record, reads: List<SharedRead> = emptyList(), change: SharedItem.Builder.() -> Unit = {}) =
        item(id, reads = reads) { this.record = record; change() }

    @Test
    fun rejectsEachErrorInTheStructure() {
        val good = first(2, listOf(shelf("s", 1)), 1)
        assertEquals(listOf("1", "2"), open(good, batch(item("1")), batch(item("2"))).page.items.map { it.id })
        val statuses = listOf(SharedCustomStatus { id = "x" })
        val one = first(1, listOf(shelf("s", 1)))
        val broken = mapOf(
            "no message" to emptyList(),
            "no start" to listOf(batch(item("1"))),
            "start after a batch" to listOf(batch(item("1")), one),
            "two starts" to listOf(one, batch(item("1")), one),
            "no library in the first page" to listOf(start(), batch(item("1"))),
            "too few items" to listOf(good, batch(item("1"))),
            "too many items" to listOf(one, batch(item("1"), item("2"))),
            "no items before another page" to listOf(first(1, listOf(shelf("s", 1)), next = token)),
            "another page after an empty library" to listOf(first(0, emptyList(), next = token)),
            "negative count" to listOf(first(-1, emptyList())),
            "negative count of a shelf" to listOf(first(1, listOf(shelf("s", 2), shelf("t", -1))), batch(item("1"))),
            "count above the shelves" to listOf(first(2, listOf(shelf("s", 1))), batch(item("1"), item("2"))),
            "count with an overflow" to listOf(first(0, listOf(shelf("s", Int.MAX_VALUE), shelf("t", Int.MAX_VALUE), shelf("u", 2)))),
            "short version" to listOf(start { version = ByteString(1); library = SharedLibraryHeader {} }),
            "another wing" to listOf(start(Wing.VIDEO) { library = SharedLibraryHeader {} }),
            "no wing" to listOf(start(Wing.UNSPECIFIED) { library = SharedLibraryHeader {} }),
            "items in a wing that isn't in the list" to listOf(first(1, listOf(shelf("s", 1))) { wings = listOf(Wing.VIDEO) }, batch(item("1"))),
            "a shelf in a wing that isn't in the list" to listOf(first(0, listOf(shelf("s"))) { wings = emptyList() }),
            "a cart in a wing that isn't in the list" to listOf(first(0, emptyList(), 0) { wings = emptyList() }),
            "a status in a wing that isn't in the list" to listOf(first(0, emptyList()) { wings = emptyList(); customStatuses = statuses }),
            "empty token" to listOf(first(2, listOf(shelf("s", 2)), next = ByteString()), batch(item("1"))),
            "long token" to listOf(first(2, listOf(shelf("s", 2)), next = ByteString(ByteArray(257))), batch(item("1"))),
            "same item two times" to listOf(good, batch(item("1"), item("1"))),
            "same shelf two times" to listOf(first(0, listOf(shelf("s"), shelf("s")))),
            "same status two times" to listOf(first(0, emptyList()) { customStatuses = statuses + statuses }),
            "wrong first item" to listOf(start { firstItem = 1; library = SharedLibraryHeader {} }),
            "more reads of an unknown item" to listOf(one, batch(item("1"), more = listOf(more("2", 1)))),
            "more reads of an earlier item" to listOf(good, batch(item("1"), item("2"), more = listOf(more("1", 1)))),
            "more reads before the item" to listOf(one, batch(more = listOf(more("1", 1))), batch(item("1"))),
            "more reads of nothing" to listOf(one, batch(more = listOf(more("", 1))), batch(item("1"))),
            "1,001 reads" to listOf(one, batch(item("1", reads = List(1_001) { SharedRead {} }))),
            "1,001 reads in two messages" to listOf(one, batch(item("1", reads = List(1_000) { SharedRead {} })), batch(more = listOf(more("1", 1)))),
            "2,501 reads" to listOf(first(3, listOf(shelf("s", 3))), batch(*Array(3) { item("$it", reads = List(834) { SharedRead {} }) })),
            "501 items" to listOf(first(501, listOf(shelf("s", 501))), batch(*Array(501) { item("$it") })),
            "101 statuses" to listOf(first(0, emptyList()) { customStatuses = List(101) { index -> SharedCustomStatus { id = "$index" } } }),
            "empty ID" to listOf(one, batch(item(""))),
            "ID with a path" to listOf(one, batch(item("../1"))),
            "long ID" to listOf(first(0, listOf(shelf("s".repeat(37))))),
        )
        for ((name, messages) in broken) assertNull(read(*messages.toTypedArray()), name)
        assertNotNull(read(first(500, listOf(shelf("s", 500))), batch(*Array(500) { item("$it", reads = List(5) { SharedRead {} }) })))
    }

    /** Only a size above the contract has this answer. It's not an error of the other instance: a later release can have a higher limit. */
    @Test
    fun namesALibraryThatIsTooLarge() {
        assertEquals(RemotePage.TooLarge, read(first(200_001, listOf(shelf("s", 200_001)), next = token), batch(item("1"))))
        assertEquals(RemotePage.TooLarge, read(first(0, List(2_001) { shelf("s$it") })))
        assertIs<RemotePage.Open>(read(first(200_000, List(2_000) { shelf("s$it", 100) }, next = token), batch(item("1"))))
    }

    /** The pages of one visit fit together. */
    @Test
    fun rejectsAPageThatDoesNotFit() {
        // One item on the shelf and three on the cart.
        val first = open(first(4, listOf(shelf("s", 1)), 3, next = token), batch(item("1", reads = List(400) { SharedRead {} })))
        val place = assertNotNull(first.next)
        assertEquals(RemotePlace(version, 4, 1, 1, "1", 400, ItemKind.BOOK, pages = 1, size = 100L + "1Title".length + 400 * 50, isOnShownItem = false, token = token), place)
        assertEquals(place, RemotePlace.parse(place.toBytes()))
        fun next(token: ByteString? = this.token, change: SharedPageStart.Builder.() -> Unit = {}) = start {
            firstItem = 1
            token?.let { nextPageToken = it }
            change()
        }
        val second = open(next(), batch(more = listOf(more("1", 600))), batch(item("2"), item("3")), place = place)
        assertEquals(600, second.page.continuedReads.size)
        assertEquals(1, second.page.firstItem)
        assertEquals(3 to "3", second.next?.let { it.sentItems to it.lastItem })
        assertNull(open(next(token = null), batch(item("2"), item("3"), item("4")), place = place).next)
        val broken = mapOf(
            "other version" to listOf(next { version = ByteString(ByteArray(16)) }, batch(item("2"))),
            "other place" to listOf(next { firstItem = 2 }, batch(item("2"))),
            "library in a later page" to listOf(next { library = SharedLibraryHeader {} }, batch(item("2"))),
            "unchanged" to listOf(next { unchanged = true }),
            "nothing" to listOf(next()),
            "too many items" to listOf(next(token = null), batch(item("2"), item("3"), item("4"), item("5"))),
            "end before the last item" to listOf(next(token = null), batch(item("2"))),
            "last item again" to listOf(next(), batch(item("1"))),
            "1,001 reads in two pages" to listOf(next(), batch(more = listOf(more("1", 601)))),
            "more reads of another item" to listOf(next(), batch(more = listOf(more("2", 1)))),
        )
        for ((name, messages) in broken) assertNull(read(*messages.toTypedArray(), place = place), name)
    }

    /** Reads pages until the visit fails. Each page is valid alone. */
    private fun readUntilTheEnd(itemCount: Int, asked: Wing = Wing.BOOKS, page: (index: Int) -> ReadSharedLibraryResponse): Pair<Int, RemotePage?> {
        var place: RemotePlace? = null
        var pages = 0
        while (pages < 1_000) {
            val start = if (place == null) first(itemCount, listOf(shelf("s", itemCount)), next = token, asked = asked) else start(asked) {
                firstItem = place!!.sentItems
                nextPageToken = token
            }
            val answer = read(start, page(pages), place = place, asked = asked)
            if (answer !is RemotePage.Open) return pages to answer
            place = answer.next
            pages++
        }
        error("The visit has no end.")
    }

    /** An honest instance fills its pages. */
    @Test
    fun aVisitWithSmallPagesEnds() {
        assertEquals(16 to null, readUntilTheEnd(200_000) { batch(item("$it")) })
        // One read of 10,000 characters for each page.
        val read = SharedRead { review = "x".repeat(10_000) }
        val (pages, end) = readUntilTheEnd(200_000) { index ->
            if (index % 1_000 == 0) batch(item("$index", reads = listOf(read))) else batch(more = listOf(more("${index - index % 1_000}", listOf(read))))
        }
        assertEquals(null, end)
        assertTrue(pages in 17..30, "$pages")
    }

    @Test
    fun aVisitWithFullPagesEndsAboveItsSize() {
        val read = SharedRead { review = "x".repeat(10_000) }
        val (pages, end) = readUntilTheEnd(200_000) { index -> batch(item("$index", reads = List(100) { read })) }
        assertEquals(RemotePage.TooLarge, end)
        assertEquals((VisitLimits.maxSize(200_000) / 1_005_000).toInt(), pages)
        // The limit follows the number of items in the first page.
        val (pagesOfFewItems) = readUntilTheEnd(100) { index -> batch(item("$index", reads = List(100) { read })) }
        assertEquals((VisitLimits.maxSize(100) / 1_005_000).toInt(), pagesOfFewItems)
    }

    @Test
    fun acceptsUnchangedOnlyForTheKnownVersion() {
        val unchanged = start { unchanged = true }
        assertIs<RemotePage.Unchanged>(read(unchanged, known = version))
        assertNull(read(unchanged))
        assertNull(read(unchanged, known = ByteString(ByteArray(16))))
        assertNull(read(unchanged, batch(), known = version))
        assertNull(read(start(Wing.GAMES) { this.unchanged = true }, known = version))
    }

    @Test
    fun ignoresAMessageOfALaterRelease() {
        val unknown = ReadSharedLibraryResponse {}
        assertNotNull(read(unknown, first(1, listOf(shelf("s", 1))), unknown, batch(item("1")), unknown))
    }

    /** An item as a later release can send it: a record with a field number that this release doesn't have. The bytes are written by hand. */
    @OptIn(ExperimentalRpcApi::class)
    private fun itemOfUnknownKind(id: String, number: Int = 19, reads: Int = 0, pose: SharedPose = SharedPose.STANDING): SharedItem {
        val marshaller = grpcMarshallerOf<SharedItem>()
        val rest = marshaller.encode(SharedItem { this.id = id; this.pose = pose; this.reads = List(reads) { SharedRead { review = "Later" } } }).readByteArray()
        val title = "Later".encodeToByteArray()
        // The tag of a field with bytes, its length, and a message with one text.
        val tag = number shl 3 or 2
        val tagBytes = if (tag < 128) byteArrayOf(tag.toByte()) else byteArrayOf((tag and 127 or 128).toByte(), (tag shr 7).toByte())
        val record = tagBytes + byteArrayOf((title.size + 2).toByte(), 0x0A, title.size.toByte()) + title
        return marshaller.decode(Buffer().apply { write(rest + record) })
    }

    @Test
    fun dropsAnItemOfAnUnknownKindAndCountsItsPlace() {
        for (number in listOf(20, 21, 200)) {
            val room = open(
                first(4, listOf(shelf("s", 3)), 1),
                batch(item("1"), itemOfUnknownKind("2", number, reads = 3), item("3"), itemOfUnknownKind("4", number)),
            )
            assertEquals(listOf("1", "3"), room.page.items.map { it.id }, "field $number")
            assertEquals(listOf(1, 3), room.page.unknownItems, "field $number")
            // The other instance counted all of them, and so do the checks of the structure.
            assertEquals(4, room.page.header?.itemCount)
            assertFalse("Later" in room.page.items.toString())
        }
    }

    /** The place on the cart follows from the number of all items before, not only of the known ones. */
    @Test
    fun anUnknownItemMovesNoOtherItemToAnotherPlace() {
        val shown = SharedStatus { kind = SharedStatus.Kind.BuiltIn(SharedBuiltInStatus.FINISHED) }
        val room = open(first(3, listOf(shelf("s", 2)), 1), batch(itemOfUnknownKind("1"), item("2") { status = shown }, item("3") { status = shown }))
        assertEquals(listOf("2" to true, "3" to false), room.page.items.map { it.id to it.presence.hasStatus })
    }

    /** A page can have only unknown items, and the visit goes on after it. */
    @Test
    fun aVisitGoesOnAfterAnUnknownItem() {
        val first = open(first(3, listOf(shelf("s", 3)), next = token), batch(itemOfUnknownKind("1", reads = 1)))
        assertEquals(listOf(0), first.page.unknownItems)
        val place = assertNotNull(first.next)
        assertEquals(Triple(1, "1", 1), Triple(place.sentItems, place.lastItem, place.readsOfLastItem))
        val last = open(start { firstItem = 1 }, batch(more = listOf(more("1", 1))), batch(item("2"), item("3")), place = place)
        assertEquals(listOf("2", "3"), last.page.items.map { it.id })
        // The structure is as strict as for a known item.
        assertNull(read(first(1, listOf(shelf("s", 1))), batch(itemOfUnknownKind("1"), itemOfUnknownKind("1"))))
        assertNull(read(first(1, listOf(shelf("s", 1))), batch(itemOfUnknownKind("1"), item("2"))))
        assertNull(read(first(2, listOf(shelf("s", 2))), batch(itemOfUnknownKind("1"))))
    }

    /** The friend can't see that an unknown item is at the bottom of a stack. */
    @Test
    fun anUnknownItemLeavesNoGapInAStack() {
        val (lying, above) = SharedPose.LYING to SharedPose.ON_ITEM_BEFORE
        fun known(id: String, pose: SharedPose) = item(id) { this.pose = pose }
        val items = listOf(itemOfUnknownKind("1", pose = lying), known("2", above), itemOfUnknownKind("3", pose = above), known("4", above), known("5", lying))
        val all = open(first(5, listOf(shelf("s", 5))), batch(*items.toTypedArray())).page
        assertEquals(listOf("2" to lying, "4" to above, "5" to lying), all.items.map { it.id to it.pose })
        // The same with one item in each page.
        var place: RemotePlace? = null
        val poses = items.flatMapIndexed { index, item ->
            val next = token.takeIf { index < 4 }
            val start = if (index == 0) first(5, listOf(shelf("s", 5)), next = next) else start { firstItem = index; next?.let { nextPageToken = it } }
            val page = open(start, batch(item), place = place)
            place = page.next
            page.next?.let { assertEquals(it, RemotePlace.parse(it.toBytes())) }
            page.page.items.map { it.pose }
        }
        assertEquals(listOf(lying, above, lying), poses)
    }

    /** A hostile instance can put a film into the room of the books. The rooms have view models for their own kinds only. */
    @Test
    fun anItemOfAnotherWingIsAsOneOfAnUnknownKind() {
        val all = arrayOf(item("1"), media("2", film()), media("3", series()), media("4", game()))
        val expected = mapOf(Wing.BOOKS to listOf("1"), Wing.VIDEO to listOf("2", "3"), Wing.GAMES to listOf("4"))
        for ((asked, ids) in expected) {
            val page = open(first(4, listOf(shelf("s", 4)), asked = asked), batch(*all), asked = asked).page
            assertEquals(ids, page.items.map { it.id }, "$asked")
            assertEquals((1..4).filter { "$it" !in ids }.map { it - 1 }, page.unknownItems, "$asked")
        }
    }

    private val eachFact: SharedItem.Builder.() -> Unit = {
        status = SharedStatus { kind = SharedStatus.Kind.BuiltIn(SharedBuiltInStatus.FINISHED) }
        format = SharedBookFormat.PAPER
        mainCopy = SharedGameCopy { platform = "PSP"; caseFamily = "HANDHELD_CASE" }
        copies = listOf(
            SharedCopy { kind = SharedCopy.Kind.Video(SharedVideoMedium.DVD) },
            SharedCopy { kind = SharedCopy.Kind.Game(SharedGameCopy { platform = "PSP"; caseFamily = "HANDHELD_CASE" }) },
        )
        seasons = listOf(SharedSeason { season = 1; episodes = 2 })
        totalMinutes = 60
    }
    private val eachFactOfARead = SharedRead { date = "2020"; season = 1; venue = SharedVenue.HOME; extent = SharedPlayExtent.STORY; minutes = 60 }

    /** Hours on a book, the season of a film: the view models of a kind never get a fact that the kind doesn't have. */
    @Test
    fun dropsEachFactThatTheKindDoesNotHave() {
        fun facts(item: SharedItem) = item.presence.run {
            listOfNotNull(
                "format".takeIf { hasFormat }, "mainCopy".takeIf { hasMainCopy }, "totalMinutes".takeIf { hasTotalMinutes },
                "video".takeIf { item.copies.any { it.kind is SharedCopy.Kind.Video } }, "game".takeIf { item.copies.any { it.kind is SharedCopy.Kind.Game } },
                "seasons".takeIf { item.seasons.isNotEmpty() },
            )
        }
        fun facts(read: SharedRead) = read.presence.run {
            listOfNotNull("season".takeIf { hasSeason }, "venue".takeIf { hasVenue }, "extent".takeIf { hasExtent }, "minutes".takeIf { hasMinutes })
        }
        val expected = listOf(
            Triple(Wing.BOOKS, item("1"), listOf("format") to emptyList()),
            Triple(Wing.VIDEO, media("1", film()), listOf("video") to listOf("venue")),
            Triple(Wing.VIDEO, media("1", series()), listOf("video", "seasons") to listOf("season", "venue")),
            Triple(Wing.GAMES, media("1", game()), listOf("mainCopy", "totalMinutes", "game") to listOf("extent", "minutes")),
        )
        for ((asked, plain, facts) in expected) {
            val shown = single(plain.copy { eachFact(); reads = listOf(eachFactOfARead) }, asked)
            assertEquals(facts, facts(shown) to facts(shown.reads.single()), "${plain.record}")
            assertTrue(shown.presence.hasStatus && shown.reads.single().presence.hasDate)
            // A later page can have more reads of the item, and doesn't name its kind again.
            val place = open(first(2, listOf(shelf("s", 2)), next = token, asked = asked), batch(plain), asked = asked).next
            assertEquals(place, place?.toBytes()?.let(RemotePlace::parse))
            val later = open(start(asked) { firstItem = 1 }, batch(more = listOf(more("1", listOf(eachFactOfARead)))), batch(plain.copy { id = "2" }), place = place, asked = asked)
            assertEquals(facts.second, facts(later.page.continuedReads.single()), "${plain.record}")
        }
    }

    /** `ENDLESS` is only for a game, and `WAITING` only for a series. */
    @Test
    fun dropsAStatusThatTheKindDoesNotHave() {
        fun shows(record: SharedItem.Record, asked: Wing, status: SharedBuiltInStatus) =
            single(media("1", record) { this.status = SharedStatus { kind = SharedStatus.Kind.BuiltIn(status) } }, asked).presence.hasStatus
        assertEquals(listOf(false, true, false), listOf(film() to Wing.VIDEO, series() to Wing.VIDEO, game() to Wing.GAMES).map { (record, wing) -> shows(record, wing, SharedBuiltInStatus.WAITING) })
        assertEquals(listOf(false, false, true), listOf(film() to Wing.VIDEO, series() to Wing.VIDEO, game() to Wing.GAMES).map { (record, wing) -> shows(record, wing, SharedBuiltInStatus.ENDLESS) })
    }

    @Test
    fun usesAFallbackForAWrongPose() {
        assertEquals(SharedPose.STANDING, single(item("1")).pose)
        assertEquals(SharedPose.STANDING, single(item("1") { pose = SharedPose.UNRECOGNIZED(9) }).pose)
        assertEquals(SharedPose.LYING, single(item("1") { pose = SharedPose.ON_ITEM_BEFORE }).pose)
        val wrong = single(item("1") {
            standingCrop = SharedCoverCrop { left = 0; top = 5_000; height = 5_001 }
            lyingCrop = SharedCoverCrop { left = -1; top = 0; height = 1 }
        })
        assertFalse(wrong.presence.run { hasStandingCrop || hasLyingCrop })
    }

    /** Only an item on the cart has a tray. An owner with an older release sends none, and the item stays. */
    @Test
    fun usesNoTrayForAWrongOne() {
        fun trayOf(tray: Int?, isOnCart: Boolean = true): Int? {
            val sent = item("1") { tray?.let { this.tray = it } }
            val page = if (isOnCart) first(1, emptyList(), cart = 1) else first(1, listOf(shelf("s", 1)))
            return open(page, batch(sent)).page.items.single().let { if (it.presence.hasTray) it.tray else null }
        }
        assertEquals(listOf(0, 199_999, null, null, null), listOf(0, 199_999, 200_000, -1, null).map { trayOf(it) })
        assertEquals(null, trayOf(0, isOnCart = false))
    }

    @Test
    fun keepsAPartForTheLidOnlyForAFilmAndASeries() {
        fun shows(record: SharedItem.Record, asked: Wing, height: Int) =
            single(media("1", record) { posterCrop = SharedCoverCrop { left = 0; top = 1; this.height = height } }, asked).presence.hasPosterCrop
        assertEquals(listOf(true, true, false), listOf(film() to Wing.VIDEO, series() to Wing.VIDEO, game() to Wing.GAMES).map { (record, asked) -> shows(record, asked, 3_333) })
        for (height in listOf(1, 3_332, 10_000)) assertFalse(shows(film(), Wing.VIDEO, height), "$height")
    }

    @Test
    fun keepsAPartForTheFrontOfACaseOnlyForASeries() {
        fun shows(record: SharedItem.Record, asked: Wing, x: Int = 0, y: Int = 10_000, size: Int = 3_333) =
            single(media("1", record) { frontCrop = SharedFrontCrop { middleX = x; middleY = y; this.size = size } }, asked).presence.hasFrontCrop
        assertEquals(listOf(true, false, false), listOf(shows(series(), Wing.VIDEO), shows(film(), Wing.VIDEO), shows(game(), Wing.GAMES)))
        val wrong = listOf(shows(series(), Wing.VIDEO, x = -1), shows(series(), Wing.VIDEO, y = 10_001), shows(series(), Wing.VIDEO, size = 3_332), shows(series(), Wing.VIDEO, size = 10_001))
        assertEquals(List(4) { false }, wrong)
    }

    @Test
    fun usesAFallbackForAWrongFactOfAGame() {
        fun game(platform: String, case: String = "OTHER", change: SharedGameCopy.Builder.() -> Unit = {}) =
            SharedGameCopy { this.platform = platform; caseFamily = case; change() }
        fun own(name: String, code: String) = game("OTHER") { ownPlatform = SharedOwnPlatform { this.name = name; this.code = code } }
        val wrong = single(media("1", game(), listOf(SharedRead { extent = SharedPlayExtent.UNSPECIFIED; minutes = -1 })) {
            mainCopy = game("PS9")
            copies = listOf(
                SharedCopy {}, SharedCopy { kind = SharedCopy.Kind.Game(game("PC", "ROUND")) },
                SharedCopy { kind = SharedCopy.Kind.Game(game("PC") { store = "Shop"; ownPlatform = SharedOwnPlatform { name = "N"; code = "NN" } }) },
                SharedCopy { kind = SharedCopy.Kind.Game(own("\u200B", "VX")) }, SharedCopy { kind = SharedCopy.Kind.Game(own("x".repeat(61), "V!")) },
                SharedCopy { kind = SharedCopy.Kind.Game(own("x".repeat(61), "VX")) },
            )
            totalMinutes = 6_000_001
        }, Wing.GAMES)
        assertFalse(wrong.presence.run { hasMainCopy || hasTotalMinutes })
        assertFalse(wrong.reads.single().presence.run { hasExtent || hasMinutes })
        val copies = wrong.copies.map { (it.kind as SharedCopy.Kind.Game).value }
        assertEquals(listOf(game("PC"), game("OTHER"), game("OTHER"), own("x".repeat(60), "VX")), copies)
    }

    @Test
    fun usesAFallbackForAWrongFactOfASeries() {
        val wrong = single(media("1", series(), listOf(SharedRead { season = 10_000; venue = SharedVenue.UNRECOGNIZED(9) })) {
            copies = listOf(SharedCopy { kind = SharedCopy.Kind.Video(SharedVideoMedium.UNRECOGNIZED(9)) })
            seasons = listOf(
                SharedSeason { season = 5; episodes = 1 }, SharedSeason { season = 1 }, SharedSeason { season = -1; episodes = 1 }, SharedSeason { season = 5; episodes = 2 },
                SharedSeason { season = 2; episodes = 10_001 }, SharedSeason { season = 0; opinion = SharedOpinion { ratingQuarters = 41; review = "Good" } },
                SharedSeason { season = 3; opinion = SharedOpinion { ratingQuarters = 41 } },
            )
        }, Wing.VIDEO)
        assertFalse(wrong.reads.single().presence.run { hasSeason || hasVenue })
        assertEquals(emptyList(), wrong.copies)
        assertEquals(listOf(SharedSeason { season = 0; opinion = SharedOpinion { review = "Good" } }, SharedSeason { season = 5; episodes = 1 }), wrong.seasons)
        // Too long lists are cut.
        val many = single(media("1", series()) {
            copies = List(51) { SharedCopy { kind = SharedCopy.Kind.Video(SharedVideoMedium.VHS) } }
            seasons = List(1_001) { SharedSeason { season = it; episodes = 1 } }
        }, Wing.VIDEO)
        assertEquals(50 to 1_000, many.copies.size to many.seasons.size)
    }

    private fun worksOf(change: SharedWork.Builder.() -> Unit): List<SharedWork> = listOf(
        (single(media("1", film { work = work(change) }), Wing.VIDEO).record as SharedItem.Record.Film).value.work,
        (single(media("1", series { work = work(change) }), Wing.VIDEO).record as SharedItem.Record.Series).value.work,
        (single(media("1", game { work = work(change) }), Wing.GAMES).record as SharedItem.Record.Game).value.work,
    )

    @Test
    fun usesAFallbackForAWrongValueOfARecord() {
        val works = worksOf {
            title = "\u202E\n"
            people = List(60) { if (it == 0) "\u2066" else "A".repeat(300) }
            year = 999
            cover = SharedCover { width = 0; height = 10; dominantColors = listOf("#112233") }
        }
        for (work in works) assertEquals(SharedWork { title = "Untitled"; people = List(49) { "A".repeat(200) } }, work)
        assertFalse(worksOf { title = "T"; year = 10_000 }.any { it.presence.hasYear })
        for (minutes in listOf(-1, 0, 60_001)) assertEquals(film(), single(media("1", film { runtimeMinutes = minutes }), Wing.VIDEO).record)
        // A record without its work.
        assertEquals(film { work = work { title = "Untitled" } }, single(media("1", SharedItem.Record.Film(SharedFilm {})), Wing.VIDEO).record)
    }

    @Test
    fun usesAFallbackForAWrongSeasonOfARecord() {
        fun seasons(all: List<SharedSeriesSeason>) = (single(media("1", series { seasons = all }), Wing.VIDEO).record as SharedItem.Record.Series).value.seasons
        val wrong = listOf(
            SharedSeriesSeason { number = 2; name = "\u200B"; episodes = -1; year = 0 }, SharedSeriesSeason { number = -1 }, SharedSeriesSeason { number = 10_000 },
            SharedSeriesSeason { number = 2; name = "Again" }, SharedSeriesSeason { number = 1; name = "n".repeat(101); episodes = 10_001; year = 10_000 },
        )
        assertEquals(listOf(SharedSeriesSeason { number = 1; name = "n".repeat(100) }, SharedSeriesSeason { number = 2 }), seasons(wrong))
        assertEquals(200, seasons(List(201) { SharedSeriesSeason { number = it } }).size)
    }

    @Test
    fun keepsEachValidValueOfARecord() {
        val full: SharedWork.Builder.() -> Unit = {
            title = "T".repeat(500)
            people = List(50) { "$it".padEnd(200, 'p') }
            year = 1_000
            cover = SharedCover { width = 2_000; height = 1; dominantColors = listOf("#112233", "#aabbcc") }
        }
        assertEquals(List(3) { work(full) }, worksOf(full))
        val film = film { work = work(full); runtimeMinutes = 60_000 }
        assertEquals(film, single(media("1", film), Wing.VIDEO).record)
        val series = series { seasons = listOf(SharedSeriesSeason { number = 0; name = "Specials"; episodes = 0; year = 9_999 }, SharedSeriesSeason { number = 9_999; episodes = 10_000 }) }
        assertEquals(series, single(media("1", series), Wing.VIDEO).record)
    }

    /** Each text and each list of a record counts, so a visit with only large records ends too. */
    @Test
    fun aVisitWithLargeRecordsEndsAboveItsSize() {
        val name = "n".repeat(100)
        val records = listOf(
            series { seasons = List(200) { SharedSeriesSeason { number = it; this.name = name } } },
            series { seasons = List(200) { SharedSeriesSeason { number = it } } },
            series { work = work { people = List(50) { "p".repeat(200) } } },
        )
        val counts = records.map { record ->
            val (pages, end) = readUntilTheEnd(200_000, Wing.VIDEO) { page -> batch(*Array(100) { media("$page-$it", record) }) }
            assertEquals(RemotePage.TooLarge, end)
            pages
        }
        // Without the size of the record, the visit ends after 23 pages, because each one is too small.
        val (named, plain, people) = counts
        assertTrue(named in 30..40 && plain in 95..110 && people in 95..110, "$counts")
    }

    /** A release before the new facts sends none of them, and the books look as before. */
    @Test
    fun anOwnerWithoutTheNewFactsHasASimpleRoom() {
        val old = single(item("1", reads = listOf(SharedRead { date = "2020" })) { opinion = SharedOpinion { ratingQuarters = 8 } })
        assertEquals(item("1", reads = listOf(SharedRead { date = "2020" })) { opinion = SharedOpinion { ratingQuarters = 8 }; pose = SharedPose.STANDING }, old)
    }

    @Test
    fun ignoresAnUnknownWingOfTheOwner() {
        val header = open(first(0, emptyList()) {
            wings = listOf(Wing.GAMES, Wing.UNRECOGNIZED(9), Wing.BOOKS, Wing.UNSPECIFIED, Wing.GAMES)
        }).page.header
        assertEquals(listOf(Wing.GAMES, Wing.BOOKS), header?.wings)
    }

    @Test
    fun usesAFallbackForAWrongValue() {
        val room = open(first(0, listOf(SharedShelf { id = "s"; name = "\u202E\n" })) {
            ownerDisplayName = "\u200B"
            customStatuses = listOf(SharedCustomStatus { id = "x"; name = "n".repeat(31); color = "red" })
        })
        val header = assertNotNull(room.page.header)
        assertEquals("kim", header.ownerDisplayName)
        assertEquals("Untitled", header.shelves.single().name)
        assertEquals("n".repeat(30) to "#808080", header.customStatuses.single().let { it.name to it.color })

        val wrong = single(item("1", edition(title = "") {
            subtitle = " \u0000 "
            authors = List(60) { if (it == 0) "\u2066" else "A".repeat(300) }
            publisher = "📚".repeat(201)
            publishDate = "2015-02-30"
            isbn13 = "978030640615X"
            pageCount = 0
            heightMm = -1
            widthMm = 2_001
            thicknessMm = Int.MAX_VALUE
            language = "EN"
            sourceKey = SharedEditionKey { source = SharedEditionSource.OPEN_LIBRARY; key = "../../admin" }
            cover = SharedCover { width = 0; height = 10; dominantColors = listOf("#112233") }
        }, listOf(SharedRead { date = "0000"; ratingQuarters = 41; review = "\u200B" })) {
            format = SharedBookFormat.UNRECOGNIZED(99)
            status = SharedStatus { kind = SharedStatus.Kind.BuiltIn(SharedBuiltInStatus.UNRECOGNIZED(99)) }
        })
        assertFalse(wrong.presence.hasStatus || wrong.presence.hasFormat)
        val read = wrong.reads.single()
        assertFalse(read.presence.hasDate || read.presence.hasRatingQuarters || read.presence.hasReview)
        val edition = assertNotNull(wrong.edition)
        assertEquals("Untitled", edition.title)
        assertEquals(List(49) { "A".repeat(200) }, edition.authors)
        assertEquals("📚".repeat(200), edition.publisher)
        assertFalse(edition.presence.run {
            hasSubtitle || hasPublishDate || hasIsbn13 || hasPageCount || hasHeightMm || hasWidthMm || hasThicknessMm || hasLanguage ||
                hasSourceKey || hasCover
        })
    }

    @Test
    fun keepsTheOrderOfReadsWithoutADate() {
        val reads = listOf(SharedRead { date = "2015" }, SharedRead { review = "Text" }, SharedRead {})
        assertEquals(reads, single(item("1", reads = reads)).reads)
    }

    @Test
    fun showsNoRatingForAWrongNumberOfQuarters() {
        fun shown(quarters: Int) = single(item("1", reads = listOf(SharedRead { date = "2015"; ratingQuarters = quarters; review = "Text" })))
            .reads.single().also { assertEquals("2015" to "Text", it.date to it.review) }
        for (quarters in listOf(Int.MIN_VALUE, -4, 0, 3, 41, Int.MAX_VALUE)) assertFalse(shown(quarters).presence.hasRatingQuarters, "$quarters")
        assertEquals((4..40).toList(), (4..40).map { shown(it).ratingQuarters })
    }

    @Test
    fun checksEachValueOfAnOpinion() {
        fun shown(change: SharedOpinion.Builder.() -> Unit) = single(item("1") { opinion = SharedOpinion(change) })
        for (quarters in listOf(Int.MIN_VALUE, -4, 0, 3, 41, Int.MAX_VALUE)) {
            val opinion = shown { ratingQuarters = quarters; review = "Text" }.opinion
            assertFalse(opinion.presence.hasRatingQuarters, "$quarters")
            assertEquals("Text", opinion.review)
            // No valid value is left.
            assertFalse(shown { ratingQuarters = quarters }.presence.hasOpinion, "$quarters")
        }
        assertEquals((4..40).toList(), (4..40).map { shown { ratingQuarters = it }.opinion.ratingQuarters })
        for (text in listOf("", " \n", "\u200B")) {
            assertFalse(shown { review = text }.presence.hasOpinion)
            assertFalse(shown { ratingQuarters = 8; review = text }.opinion.presence.hasReview)
        }
        assertFalse(shown {}.presence.hasOpinion)
        assertEquals("📚".repeat(10_000), shown { review = "📚".repeat(10_001) }.opinion.review)
        assertEquals("One\n\nTwo", shown { review = "One\n\nTwo\u202E" }.opinion.review)
    }

    @Test
    fun anItemOnTheCartHasNoOpinion() {
        val book = item("1") { opinion = SharedOpinion { ratingQuarters = 8; review = "Text" } }
        val room = open(first(2, listOf(shelf("s", 1)), 1), batch(book, item("2") { opinion = book.opinion }))
        assertEquals(listOf(true, false), room.page.items.map { it.presence.hasOpinion })
    }

    /** Protobuf joins two values of a field that isn't repeated, so a hostile instance can't show two opinions. */
    @OptIn(ExperimentalRpcApi::class)
    @Test
    fun twoOpinionsBecomeOne() {
        val marshaller = grpcMarshallerOf<SharedItem>()
        fun bytes(item: SharedItem) = marshaller.encode(item).readByteArray()
        val first = item("1") { opinion = SharedOpinion { ratingQuarters = 8; review = "First" } }
        val second = SharedItem { opinion = SharedOpinion { ratingQuarters = 41; review = "Second" } }
        val both = marshaller.decode(Buffer().apply { write(bytes(first) + bytes(second)) })
        val shown = single(both).opinion
        assertEquals("Second", shown.review)
        assertFalse(shown.presence.hasRatingQuarters)
    }

    /** So do the reviews of the seasons. */
    @Test
    fun aVisitWithLongReviewsOfSeasonsEndsAboveItsSize() {
        val own = List(13) { SharedSeason { season = it; opinion = SharedOpinion { review = "x".repeat(10_000) } } }
        val (pages, end) = readUntilTheEnd(200_000, Wing.VIDEO) { page -> batch(*Array(8) { media("$page-$it", series()) { seasons = own } }) }
        assertEquals(RemotePage.TooLarge, end)
        assertTrue(pages in 90..104, "$pages")
    }

    /** The opinions count for the size of a visit, as the reads do. */
    @Test
    fun aVisitWithLongOpinionsEndsAboveItsSize() {
        val opinion = SharedOpinion { review = "x".repeat(10_000) }
        val (pages, end) = readUntilTheEnd(200_000) { page -> batch(*Array(100) { item("$page-$it") { this.opinion = opinion } }) }
        assertEquals(RemotePage.TooLarge, end)
        assertTrue(pages in 95..104, "$pages")
    }

    @Test
    fun keepsEachValidValue() {
        val valid = item("1", edition(title = "T".repeat(500)) {
            subtitle = "Subtitle"
            authors = listOf("Ann", "Kim")
            publisher = "Publisher"
            publishDate = "2015-03"
            isbn13 = "9780306406157"
            pageCount = 100_000
            heightMm = 1
            widthMm = 2_000
            thicknessMm = 20
            language = "eng"
            sourceKey = SharedEditionKey { source = SharedEditionSource.GOOGLE_BOOKS; key = "a_B-1" }
            cover = SharedCover { width = 2_000; height = 1; dominantColors = listOf("#112233", "#aabbcc") }
        }, listOf("2015", "2015-03", "2016-02-29").map { SharedRead { date = it; ratingQuarters = 40; review = "One\n\nTwo" } }) {
            format = SharedBookFormat.EBOOK
            status = SharedStatus { kind = SharedStatus.Kind.BuiltIn(SharedBuiltInStatus.IN_PROGRESS) }
            opinion = SharedOpinion { ratingQuarters = 4; review = "Three\nFour" }
            pose = SharedPose.FACE_OUT
        }
        assertEquals(valid.toString(), single(valid).toString())
        // An item on the cart has no status.
        assertFalse(open(first(1, emptyList(), 1), batch(valid)).page.items.single().presence.hasStatus)
    }

    @Test
    fun joinsTheReadsOfOneItem() {
        val room = open(
            first(2, listOf(shelf("s", 2))), batch(item("1", reads = List(600) { SharedRead {} })),
            batch(more = listOf(more("1", 300), more("1", 100))), batch(item("2")),
        )
        assertEquals(listOf(1_000, 0), room.page.items.map { it.reads.size })
    }

    /** The own limits can rise only with a feature of the contract. */
    @Test
    fun theOwnLimitsFitIntoTheContract() {
        assertTrue(ManualEditionLimits.TITLE_MAX_LENGTH <= 500 && ManualEditionLimits.AUTHOR_MAX_LENGTH <= 200 && ManualEditionLimits.MAX_AUTHORS <= 50)
        assertTrue(ManualEditionLimits.PUBLISHER_MAX_LENGTH <= 200 && LibraryLimits.REVIEW_MAX_LENGTH <= 10_000 && AccountLimits.DISPLAY_NAME_MAX_LENGTH <= 60)
        assertTrue(LibraryLimits.SHELF_NAME_MAX_LENGTH <= 60 && LibraryLimits.CUSTOM_STATUS_NAME_MAX_LENGTH <= 30)
        assertTrue(LibraryLimits.MAX_CUSTOM_STATUSES <= 100 && Rating.MIN_QUARTERS >= 4 && Rating.MAX_QUARTERS <= 40)
    }
}
