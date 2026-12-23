package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.domain.AccountLimits
import io.github.mr3zee.artlibrary.domain.ManualEditionLimits
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.federation.remote.RemoteRoom
import io.github.mr3zee.artlibrary.federation.remote.readRemoteRoom
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.SharedBookFormat
import io.github.mr3zee.artlibrary.federation.v1.SharedBuiltInStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedCart
import io.github.mr3zee.artlibrary.federation.v1.SharedCover
import io.github.mr3zee.artlibrary.federation.v1.SharedCustomStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedEdition
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionKey
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionSource
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedItemReads
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryBatch
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedRead
import io.github.mr3zee.artlibrary.federation.v1.SharedShelf
import io.github.mr3zee.artlibrary.federation.v1.SharedStatus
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
import kotlinx.io.bytestring.ByteString

/** The checks of the answer of a hostile instance, which can have any value in a valid message. */
class RemoteRoomTest {
    private val version = ByteString(ByteArray(16) { 7 })

    private fun edition(title: String = "Title", change: SharedEdition.Builder.() -> Unit = {}) = SharedEdition {
        this.title = title
        change()
    }

    private fun item(id: String, edition: SharedEdition = edition(), reads: List<SharedRead> = emptyList(), change: SharedItem.Builder.() -> Unit = {}) =
        SharedItem {
            this.id = id
            this.edition = edition
            this.reads = reads
            change()
        }

    private fun shelf(id: String, vararg items: String) = SharedShelf {
        this.id = id
        name = "Shelf"
        itemIds = items.toList()
    }

    private fun header(
        count: Int,
        shelves: List<SharedShelf>,
        cart: List<String>? = null,
        change: SharedLibraryHeader.Builder.() -> Unit = {},
    ) = ReadSharedLibraryResponse {
        part = ReadSharedLibraryResponse.Part.Header(SharedLibraryHeader {
            ownerDisplayName = "Kim"
            this.shelves = shelves
            cart?.let { this.cart = SharedCart { itemIds = it } }
            itemCount = count
            version = this@RemoteRoomTest.version
            change()
        })
    }

    private fun batch(vararg items: SharedItem, more: List<SharedItemReads> = emptyList()) = ReadSharedLibraryResponse {
        part = ReadSharedLibraryResponse.Part.Batch(SharedLibraryBatch {
            this.items = items.toList()
            moreReads = more
        })
    }

    private fun more(id: String, count: Int) = SharedItemReads {
        itemId = id
        reads = List(count) { SharedRead {} }
    }

    private fun read(vararg messages: ReadSharedLibraryResponse, known: ByteString? = null) = readRemoteRoom(messages.toList(), known, "kim")
    private fun open(vararg messages: ReadSharedLibraryResponse) = assertIs<RemoteRoom.Open>(read(*messages)).room
    private fun single(item: SharedItem) = open(header(1, listOf(shelf("s", item.id))), batch(item)).batches.single().items.single()

    @Test
    fun rejectsEachErrorInTheStructure() {
        val good = header(2, listOf(shelf("s", "1")), listOf("2"))
        assertEquals(listOf("1", "2"), open(good, batch(item("1")), batch(item("2"))).batches.flatMap { it.items }.map { it.id })
        val statuses = listOf(SharedCustomStatus { id = "x" })
        fun custom(id: String) = item("1") { status = SharedStatus { kind = SharedStatus.Kind.CustomStatusId(id) } }
        assertNotNull(read(header(1, listOf(shelf("s", "1"))) { customStatuses = statuses }, batch(custom("x"))))
        val one = header(1, listOf(shelf("s", "1")))
        val broken = mapOf(
            "no message" to emptyList(),
            "no header" to listOf(batch(item("1"))),
            "header after a batch" to listOf(batch(item("1")), one),
            "two headers" to listOf(one, batch(item("1")), one),
            "too few items" to listOf(good, batch(item("1"))),
            "too many items" to listOf(one, batch(item("1"), item("2"))),
            "negative count" to listOf(header(-1, emptyList())),
            "short version" to listOf(header(0, emptyList()) { version = ByteString(1) }),
            "same item two times" to listOf(good, batch(item("1"), item("1"))),
            "same shelf two times" to listOf(header(0, listOf(shelf("s"), shelf("s")))),
            "same status two times" to listOf(header(0, emptyList()) { customStatuses = statuses + statuses }),
            "item in two lists" to listOf(header(1, listOf(shelf("s", "1")), listOf("1")), batch(item("1"))),
            "item two times in a list" to listOf(header(1, listOf(shelf("s", "1", "1"))), batch(item("1"))),
            "unknown item in a list" to listOf(header(1, listOf(shelf("s", "1", "2"))), batch(item("1"))),
            "item in no list" to listOf(header(1, listOf(shelf("s"))), batch(item("1"))),
            "unknown status" to listOf(one, batch(custom("x"))),
            "more reads of an unknown item" to listOf(one, batch(item("1"), more = listOf(more("2", 1)))),
            "more reads before the item" to listOf(one, batch(more = listOf(more("1", 1))), batch(item("1"))),
            "1,001 reads" to listOf(one, batch(item("1", reads = List(1_001) { SharedRead {} }))),
            "1,001 reads in two messages" to listOf(one, batch(item("1", reads = List(1_000) { SharedRead {} })), batch(more = listOf(more("1", 1)))),
            "501 shelves" to listOf(header(0, List(501) { shelf("s$it") })),
            "101 statuses" to listOf(header(0, emptyList()) { customStatuses = List(101) { index -> SharedCustomStatus { id = "$index" } } }),
            "20,001 items" to listOf(header(20_001, listOf(shelf("s", *Array(20_001) { "$it" }))), batch(*Array(20_001) { item("$it") })),
            "empty ID" to listOf(header(1, listOf(shelf("s", ""))), batch(item(""))),
            "ID with a path" to listOf(header(1, listOf(shelf("s", "../1"))), batch(item("../1"))),
            "long ID" to listOf(header(0, listOf(shelf("s".repeat(37))))),
        )
        for ((name, messages) in broken) assertNull(read(*messages.toTypedArray()), name)
    }

    @Test
    fun acceptsUnchangedOnlyForTheKnownVersion() {
        val unchanged = header(0, emptyList()) { unchanged = true }
        assertIs<RemoteRoom.Unchanged>(read(unchanged, known = version))
        assertNull(read(unchanged))
        assertNull(read(unchanged, known = ByteString(ByteArray(16))))
        assertNull(read(unchanged, batch(), known = version))
    }

    @Test
    fun ignoresAMessageOfALaterRelease() {
        val unknown = ReadSharedLibraryResponse {}
        assertNotNull(read(unknown, header(1, listOf(shelf("s", "1"))), unknown, batch(item("1")), unknown))
    }

    @Test
    fun usesAFallbackForAWrongValue() {
        val room = open(header(0, listOf(SharedShelf { id = "s"; name = "\u202E\n" })) {
            ownerDisplayName = "\u200B"
            customStatuses = listOf(SharedCustomStatus { id = "x"; name = "n".repeat(31); color = "red" })
        })
        assertEquals("kim", room.header.ownerDisplayName)
        assertEquals("Untitled", room.header.shelves.single().name)
        assertEquals("n".repeat(30) to "#808080", room.header.customStatuses.single().let { it.name to it.color })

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
        }, listOf(SharedRead { date = "0000"; rating = 11; review = "\u200B" })) {
            format = SharedBookFormat.UNRECOGNIZED(99)
            status = SharedStatus { kind = SharedStatus.Kind.BuiltIn(SharedBuiltInStatus.UNRECOGNIZED(99)) }
        })
        assertFalse(wrong.presence.hasStatus || wrong.presence.hasFormat)
        val read = wrong.reads.single()
        assertFalse(read.presence.hasDate || read.presence.hasRating || read.presence.hasReview)
        val edition = wrong.edition
        assertEquals("Untitled", edition.title)
        assertEquals(List(49) { "A".repeat(200) }, edition.authors)
        assertEquals("📚".repeat(200), edition.publisher)
        assertFalse(edition.presence.run {
            hasSubtitle || hasPublishDate || hasIsbn13 || hasPageCount || hasHeightMm || hasWidthMm || hasThicknessMm || hasLanguage ||
                hasSourceKey || hasCover
        })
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
        }, listOf("2015", "2015-03", "2016-02-29").map { SharedRead { date = it; rating = 10; review = "One\n\nTwo" } }) {
            format = SharedBookFormat.EBOOK
            status = SharedStatus { kind = SharedStatus.Kind.BuiltIn(SharedBuiltInStatus.READING) }
        }
        assertEquals(valid.toString(), single(valid).toString())
        // An item on the cart has no status.
        assertFalse(open(header(1, emptyList(), listOf("1")), batch(valid)).batches.single().items.single().presence.hasStatus)
    }

    @Test
    fun joinsTheReadsOfOneItem() {
        val room = open(
            header(2, listOf(shelf("s", "1", "2"))), batch(item("1", reads = List(600) { SharedRead {} }), item("2")),
            batch(more = listOf(more("1", 300), more("1", 100))),
        )
        assertEquals(listOf(1_000, 0), room.batches.flatMap { it.items }.map { it.reads.size })
        assertTrue(room.batches.all { it.moreReads.isEmpty() })
    }

    /** The own limits can rise only with a feature of the contract. */
    @Test
    fun theOwnLimitsFitIntoTheContract() {
        assertTrue(ManualEditionLimits.TITLE_MAX_LENGTH <= 500 && ManualEditionLimits.AUTHOR_MAX_LENGTH <= 200 && ManualEditionLimits.MAX_AUTHORS <= 50)
        assertTrue(ManualEditionLimits.PUBLISHER_MAX_LENGTH <= 200 && LibraryLimits.REVIEW_MAX_LENGTH <= 10_000 && AccountLimits.DISPLAY_NAME_MAX_LENGTH <= 60)
        assertTrue(LibraryLimits.SHELF_NAME_MAX_LENGTH <= 60 && LibraryLimits.CUSTOM_STATUS_NAME_MAX_LENGTH <= 30)
        assertTrue(LibraryLimits.MAX_CUSTOM_STATUSES <= 100 && Rating.MAX <= 10)
    }
}
