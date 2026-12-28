@file:OptIn(ExperimentalRpcApi::class)

package io.github.mr3zee.artlibrary.common.federation

import com.sun.management.ThreadMXBean
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.SharedCart
import io.github.mr3zee.artlibrary.federation.v1.SharedCopy
import io.github.mr3zee.artlibrary.federation.v1.SharedCover
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverCrop
import io.github.mr3zee.artlibrary.federation.v1.SharedFrontCrop
import io.github.mr3zee.artlibrary.federation.v1.SharedCustomStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedEdition
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionKey
import io.github.mr3zee.artlibrary.federation.v1.SharedFilm
import io.github.mr3zee.artlibrary.federation.v1.SharedGame
import io.github.mr3zee.artlibrary.federation.v1.SharedGameCopy
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryBatch
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedOpinion
import io.github.mr3zee.artlibrary.federation.v1.SharedOwnPlatform
import io.github.mr3zee.artlibrary.federation.v1.SharedPageStart
import io.github.mr3zee.artlibrary.federation.v1.SharedPose
import io.github.mr3zee.artlibrary.federation.v1.SharedRead
import io.github.mr3zee.artlibrary.federation.v1.SharedSeason
import io.github.mr3zee.artlibrary.federation.v1.SharedSeries
import io.github.mr3zee.artlibrary.federation.v1.SharedSeriesSeason
import io.github.mr3zee.artlibrary.federation.v1.SharedShelf
import io.github.mr3zee.artlibrary.federation.v1.SharedStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedVideoMedium
import io.github.mr3zee.artlibrary.federation.v1.SharedWork
import io.github.mr3zee.artlibrary.federation.v1.Wing
import io.github.mr3zee.artlibrary.federation.v1.copy
import io.github.mr3zee.artlibrary.federation.v1.invoke
import kotlinx.io.Buffer
import kotlinx.io.bytestring.ByteString
import kotlinx.io.readByteArray
import kotlinx.rpc.grpc.marshaller.grpcMarshallerOf
import kotlinx.rpc.internal.utils.ExperimentalRpcApi
import java.lang.management.ManagementFactory
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The bytes are `ReadSharedLibraryResponse` of the contract. The field 2 is a batch, its field 1 an item, the field 5 of it a read, the field 6 the opinion, the fields 7 to 9 the records of films, series, and games, and the fields 11 to 17 their facts. */
class LibraryAnswerMemoryTest {
    private fun number(value: Int): ByteArray {
        val parts = generateSequence(value) { it ushr 7 }.takeWhile { it > 0 }.toList().ifEmpty { listOf(0) }
        return parts.mapIndexed { index, part -> (part and 0x7F or if (index < parts.lastIndex) 0x80 else 0).toByte() }.toByteArray()
    }

    private fun field(number: Int, content: ByteArray): ByteArray = number(number shl 3 or 2) + number(content.size) + content

    /** The fields of a message with the value 1. */
    private fun ones(vararg fields: Int): ByteArray = fields.map { number(it shl 3) + byteArrayOf(1) }.reduce(ByteArray::plus)

    private fun repeated(count: Int, bytes: ByteArray) = ByteArray(count * bytes.size) { bytes[it % bytes.size] }

    private val threads = ManagementFactory.getThreadMXBean() as ThreadMXBean
    private val marshaller = grpcMarshallerOf<ReadSharedLibraryResponse>()

    /** The memory that the real parser takes for one message, with all objects that it doesn't keep. */
    private fun measure(message: ByteArray): Long {
        fun parse(): Long {
            val input = Buffer().apply { write(message) }
            val before = threads.currentThreadAllocatedBytes
            marshaller.decode(input)
            return threads.currentThreadAllocatedBytes - before
        }
        // The first runs load classes.
        repeat(3) { parse() }
        return List(3) { parse() }.min()
    }

    /** Each content with small bytes and large objects, and texts. The fields have the numbers of the contract. */
    private fun hostileMessages(): Map<String, ByteArray> {
        val empty = ByteArray(0)
        fun library(content: ByteArray) = field(1, field(3, content))
        fun items(item: ByteArray, count: Int = 5_000) = field(2, repeated(count, field(1, item)))
        fun edition(content: ByteArray) = items(field(2, content))
        val x = "x".encodeToByteArray()
        val work = field(1, field(1, x) + field(2, x) + ones(3) + field(4, ones(1, 2) + field(3, x)))
        val gameCopy = field(1, x) + field(2, x) + field(3, x) + field(4, field(1, x) + field(2, x))
        return mapOf(
            "item" to items(empty),
            "item with an edition" to edition(empty),
            "item with all parts of its cover" to items(field(15, empty) + field(16, empty) + field(18, empty) + field(19, empty)),
            "item with an edition and a status" to items(field(2, empty) + field(3, empty)),
            "edition with a key and a cover" to edition(field(1, empty) + field(13, empty)),
            "edition with all texts" to edition((listOf(2, 3, 4, 5, 6, 7, 12).map { field(it, x) }).reduce(ByteArray::plus)),
            "edition with a cover and a color" to edition(field(13, field(3, x))),
            "item with a film" to items(field(7, empty)),
            "item with a series" to items(field(8, empty)),
            "item with a game" to items(field(9, empty)),
            // The parser joins them, or takes the last one.
            "all records in each item" to items(field(2, empty) + field(7, empty) + field(8, empty) + field(9, empty)),
            "film with an empty work" to items(field(7, field(1, empty))),
            "film with all values" to items(field(7, work + ones(2))),
            "series with all values" to items(field(8, work + field(2, ones(1, 3, 4) + field(2, x)))),
            "game with all values" to items(field(9, work)),
            "works of one film" to items(field(7, repeated(5_000, field(1, empty))), count = 1),
            "covers of one work" to items(field(7, field(1, repeated(5_000, field(4, empty)))), count = 1),
            "people" to items(field(7, field(1, repeated(5_000, field(2, x)))), count = 1),
            "colors of a poster" to items(field(7, field(1, field(4, repeated(5_000, field(3, empty))))), count = 1),
            "seasons of a series" to items(field(8, repeated(5_000, field(2, empty))), count = 1),
            "seasons of a series with a name" to items(field(8, repeated(5_000, field(2, field(2, x)))), count = 1),
            "seasons of a series with all values" to items(field(8, repeated(5_000, field(2, ones(1, 3, 4) + field(2, x)))), count = 1),
            "authors" to items(field(2, repeated(5_000, field(4, x))), count = 1),
            "empty authors" to items(field(2, repeated(5_000, field(4, empty))), count = 1),
            "colors" to items(field(2, field(13, repeated(5_000, field(3, empty)))), count = 1),
            "read" to items(repeated(5_000, field(5, empty)), count = 1),
            "one read in each item" to items(field(5, empty)),
            "read with all values" to items(repeated(5_000, field(5, field(1, x) + ones(2, 4, 5, 6, 7) + field(3, x))), count = 1),
            "one opinion in each item" to items(field(6, empty)),
            "opinion with all values" to items(field(6, byteArrayOf(0x08, 1) + field(2, x))),
            "main copy in each item" to items(field(11, empty)),
            "main copy with an own platform" to items(field(11, field(4, empty))),
            "main copy with all values" to items(field(11, gameCopy)),
            "empty copies" to items(repeated(5_000, field(12, empty)), count = 1),
            "copies of games" to items(repeated(5_000, field(12, field(2, empty))), count = 1),
            "copies with an own platform" to items(repeated(5_000, field(12, field(2, field(4, empty)))), count = 1),
            "copies with all values" to items(repeated(5_000, field(12, field(2, gameCopy))), count = 1),
            "copies of films" to items(repeated(5_000, field(12, ones(1))), count = 1),
            "one copy in each item" to items(field(12, empty)),
            "seasons" to items(repeated(5_000, field(13, empty)), count = 1),
            "seasons with an opinion" to items(repeated(5_000, field(13, field(3, empty))), count = 1),
            "seasons with all values" to items(repeated(5_000, field(13, ones(1, 2) + field(3, ones(1) + field(2, x)))), count = 1),
            "one season in each item" to items(field(13, empty)),
            "one part of the cover in each item" to items(field(15, empty)),
            "parts of the cover" to items(field(15, empty) + field(16, empty) + field(18, empty)),
            "parts of the cover with all values" to items(field(15, ones(1, 2, 3)) + field(16, ones(1, 2, 3)) + field(18, ones(1, 2, 3))),
            "item with all values" to items(
                field(1, x) + field(2, empty) + field(3, empty) + ones(4, 10, 14) + number(17 shl 3) + byteArrayOf(1) + field(5, empty) + field(6, empty) + field(11, gameCopy) +
                    field(12, empty) + field(13, empty) + field(15, empty) + field(16, empty) + field(18, empty),
            ),
            // The parser joins them.
            "opinions of one item" to items(repeated(5_000, field(6, field(2, x))), count = 1),
            "more reads" to field(2, field(2, repeated(5_000, field(2, empty)))),
            "more reads of many items" to field(2, repeated(5_000, field(2, empty))),
            "shelf" to library(repeated(5_000, field(2, empty))),
            "shelf with a name" to library(repeated(5_000, field(2, field(1, x) + field(2, x)))),
            "status" to library(repeated(5_000, field(4, empty))),
            "status with all texts" to library(repeated(5_000, field(4, field(1, x) + field(2, x) + field(3, x)))),
            "carts" to library(repeated(5_000, field(3, empty))),
            "many starts" to repeated(5_000, field(1, empty)),
            "many libraries" to field(1, repeated(5_000, field(3, empty))),
            "many batches" to repeated(5_000, field(2, empty)),
            "unknown field" to repeated(5_000, field(9, empty)),
            "unknown number" to repeated(5_000, byteArrayOf(0x48, 1)),
            "unknown field in an item" to items(repeated(5_000, field(9, empty)), count = 1),
            "long Latin text" to library(field(1, repeated(500_000, x))),
            "long text with one other letter" to library(field(1, repeated(500_000, x) + "ж".encodeToByteArray())),
            "long Cyrillic text" to library(field(1, repeated(250_000, "ж".encodeToByteArray()))),
            "short texts" to items(field(5, field(3, repeated(200, x)))),
        )
    }

    /** The estimate must be an upper bound. Without it, a hostile friend stops the complete service. */
    @Test
    fun theEstimateIsAnUpperBoundForTheParser() {
        val factors = hostileMessages().mapValues { (name, message) ->
            val estimate = assertNotNull(memoryOfLibraryAnswer(message), name)
            // The answer holds the bytes of the message too.
            val needed = measure(message) + message.size
            println("$name: ${message.size} bytes, needs $needed, estimate $estimate, factor ${"%.2f".format(needed.toDouble() / estimate)}")
            needed.toDouble() / estimate
        }
        for ((name, factor) in factors) assertTrue(factor <= 1, "$name: $factor")
        // An estimate that is far too high would stop honest visits.
        assertTrue(factors.values.max() > 0.5, "$factors")
    }

    // The largest honest page. Each letter of its texts needs 4 bytes.

    private fun name(length: Int) = "\uD83D\uDCDA".repeat(length)
    private fun id(index: Int) = index.toString().padStart(36, '0')

    private val largestHeader = SharedLibraryHeader {
        ownerDisplayName = name(60)
        shelves = List(2_000) { SharedShelf { id = id(it); name = name(60); itemCount = 100 } }
        cart = SharedCart {}
        customStatuses = List(100) { SharedCustomStatus { id = id(it); name = name(30); color = "#123456" } }
        itemCount = 200_000
        wings = listOf(Wing.BOOKS, Wing.VIDEO, Wing.GAMES)
    }

    private val poster = SharedCover { width = 2_000; height = 2_000; dominantColors = List(5) { "#123456" } }
    private val largestWork = SharedWork { title = name(500); people = List(50) { name(200) }; year = 1_984; cover = poster }
    private val largestOpinion = SharedOpinion { ratingQuarters = 20; review = name(10_000) }

    private fun item(kind: SharedItem.Record) = SharedItem {
        id = id(1)
        status = SharedStatus { this.kind = SharedStatus.Kind.CustomStatusId(id(1)) }
        record = kind
        opinion = largestOpinion
        pose = SharedPose.ON_ITEM_BEFORE
        standingCrop = SharedCoverCrop { left = 10_000; top = 5_000; height = 5_000 }
        lyingCrop = SharedCoverCrop { left = 10_000; top = 5_000; height = 5_000 }
        posterCrop = SharedCoverCrop { left = 10_000; top = 5_000; height = 5_000 }
        frontCrop = SharedFrontCrop { middleX = 10_000; middleY = 10_000; size = 10_000 }
        tray = 199_999
    }

    /** One item of each kind without its reads, with each value at the limit of the contract. */
    private fun largestItems(): Map<String, SharedItem> {
        val game = SharedGameCopy {
            platform = "PLAYSTATION_2"; caseFamily = "BLU_RAY_CASE"; store = "MICROSOFT_STORE"
            ownPlatform = SharedOwnPlatform { name = name(60); code = "ABC" }
        }
        val book = SharedEdition {
            title = name(500); subtitle = name(500); authors = List(50) { name(200) }; publisher = name(200); publishDate = "2020-01-01"; language = name(3)
            isbn13 = "9780140328721"; cover = poster
            sourceKey = SharedEditionKey { key = "x".repeat(40) }
        }
        val known = List(200) { SharedSeriesSeason { number = it; name = name(100); episodes = 10_000; year = 1_984 } }
        // All reviews of the seasons together have at most 256 KiB.
        val seen = List(1_000) { SharedSeason { season = it; episodes = 10_000; opinion = SharedOpinion { ratingQuarters = 20; review = name(65) } } }
        return mapOf(
            "book" to item(SharedItem.Record.Edition(book)),
            "film" to item(SharedItem.Record.Film(SharedFilm { work = largestWork; runtimeMinutes = 60_000 }))
                .copy { copies = List(50) { SharedCopy { kind = SharedCopy.Kind.Video(SharedVideoMedium.DVD) } } },
            "series" to item(SharedItem.Record.Series(SharedSeries { work = largestWork; seasons = known }))
                .copy { seasons = seen; copies = List(50) { SharedCopy { kind = SharedCopy.Kind.Video(SharedVideoMedium.DVD) } } },
            "game" to item(SharedItem.Record.Game(SharedGame { work = largestWork }))
                .copy { mainCopy = game; copies = List(50) { SharedCopy { kind = SharedCopy.Kind.Game(game) } }; totalMinutes = 6_000_000 },
        )
    }

    private fun bytesOf(header: SharedLibraryHeader) = grpcMarshallerOf<SharedLibraryHeader>().encode(header).readByteArray()
    private fun bytesOf(item: SharedItem) = grpcMarshallerOf<SharedItem>().encode(item).readByteArray()

    private fun messagesOf(items: List<SharedItem>): List<ByteArray> {
        val start = SharedPageStart {
            version = ByteString(ByteArray(16))
            nextPageToken = ByteString(ByteArray(256))
            library = largestHeader
        }
        return listOf(
            ReadSharedLibraryResponse { part = ReadSharedLibraryResponse.Part.Start(start) },
            ReadSharedLibraryResponse { part = ReadSharedLibraryResponse.Part.Batch(SharedLibraryBatch { this.items = items }) },
        ).map { marshaller.encode(it).readByteArray() }
    }

    /**
     * A page has [PageMemory.BUDGET] at most, or the largest header and one item: the first item always has a place. Each one must fit into the limit of
     * the friend with a margin for a later fact.
     */
    @Test
    fun theLargestHonestPageFitsIntoTheLimit() {
        val largest = largestItems().mapValues { (name, item) ->
            val messages = messagesOf(listOf(item))
            val memory = messages.sumOf { assertNotNull(memoryOfLibraryAnswer(it)) }
            println("The largest header and the largest $name: ${messages.sumOf { it.size }} bytes, $memory bytes of memory")
            assertTrue(messages.sumOf { it.size } <= MIB, name)
            memory
        }
        assertTrue(largest.values.max() <= FederationLimits.PAGE_MEMORY * 4 / 5, "$largest")
        assertTrue(PageMemory.BUDGET <= FederationLimits.PAGE_MEMORY * 4 / 5)
    }

    /** The sender adds the parts of a page, and the receiver looks at its messages. The two must never differ by more than the margin. */
    @Test
    fun thePartsOfAPageNeedAsMuchAsItsMessages() {
        val items = largestItems().values + List(400) { item(SharedItem.Record.Film(SharedFilm { work = SharedWork { title = "Film $it" } })).copy { opinion = SharedOpinion {} } }
        val parts = PageMemory.ofHeader(bytesOf(largestHeader)) + items.sumOf { PageMemory.ofItem(bytesOf(it)) }
        val messages = messagesOf(items).sumOf { assertNotNull(memoryOfLibraryAnswer(it)) }
        assertTrue(messages - parts in -items.size * 200L..10_000, "$messages and $parts")
    }

    /** The client uses the limits of [FederationLimits.of]. */
    @Test
    fun theLimitOfOnePageIsInUse() {
        val limits = FederationLimits.of(FederationLimits.READ_LIBRARY)
        assertEquals(14 * MIB, limits.answerMemory)
        assertEquals(memoryOfLibraryAnswer(ByteArray(0)), limits.memoryOf(ByteArray(0)))
    }

    /** Only the objects break the limit here: 30,000 items have 60 kB. */
    @Test
    fun countsTheObjectsAndNotOnlyTheBytes() {
        val message = hostileMessages().getValue("item")
        assertTrue(assertNotNull(memoryOfLibraryAnswer(repeated(6, message))) > FederationLimits.PAGE_MEMORY)
    }

    @Test
    fun rejectsBytesThatAreNoMessage() {
        val batch = field(2, field(1, field(1, "id".encodeToByteArray())))
        for (size in 1 until batch.size) assertNull(memoryOfLibraryAnswer(batch.copyOf(size)), "$size bytes")
        val broken = mapOf(
            "number without an end" to ByteArray(11) { -1 },
            "group" to byteArrayOf(0x0B, 0x0C),
            "short number of 8 bytes" to byteArrayOf(0x09, 1, 2),
            "large length" to byteArrayOf(0x12, -1, -1, -1, -1, 0x7F),
            // The inner message ends after its outer one.
            "inner length" to field(2, byteArrayOf(0x0A, 5)) + ByteArray(10),
        )
        for ((name, bytes) in broken) assertNull(memoryOfLibraryAnswer(bytes), name)
    }

    /** Each subdomain can be an own instance, so the share is for the registrable domain. */
    @Test
    fun theAnswersOfOneOwnerUseOneShare() {
        val signer = RequestSigner(domain("a.example")) { ownKey }
        val owners = listOf("x.evil.example", "y.evil.example", "b.example").map { name ->
            signer.signerFor(domain(name), ownKey.publicKey).sign("/path", ByteArray(0)).owner
        }
        assertEquals(listOf("evil.example", "evil.example", "b.example"), owners)
        for (total in listOf(256, 57).map { it * MIB }) {
            val memory = heldAnswers(total)
            assertTrue(memory.tryReserve(total / 2, "evil.example"))
            assertFalse(memory.tryReserve(1, "evil.example"))
            assertTrue(memory.tryReserve(total / 2, "b.example"))
        }
    }

    /** The heap of a container with 768 MiB is 460 MiB. The visits of the own users have 64 MiB of it. */
    @Test
    fun theLimitsFitIntoASmallHeap() {
        val ofOneDirection = answerMemory(460 * MIB)
        assertTrue(64 * MIB + 2 * ofOneDirection < 230 * MIB)
        // Two of the largest pages of one owner at the same time, and two of another one.
        assertTrue(4 * FederationLimits.PAGE_MEMORY <= ofOneDirection)
        assertEquals(256 * MIB, answerMemory(4_096 * MIB))
    }

    private val ownKey = InstanceKey.generate()

    @Test
    fun oneOwnerHasOnlyAShare() {
        val budget = MemoryBudget(10, share = 6)
        assertTrue(budget.tryReserve(6, "b.example"))
        assertFalse(budget.tryReserve(1, "b.example"))
        assertTrue(budget.tryReserve(4, "c.example"))
        assertFalse(budget.tryReserve(1, "d.example"))
        budget.release(6, "b.example")
        assertTrue(budget.tryReserve(1, "b.example"))
        budget.release(1, "b.example")
        budget.release(4, "c.example")
        assertEquals(10, budget.free)
    }

    private companion object {
        const val MIB = 1024L * 1024
    }
}
