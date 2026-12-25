@file:OptIn(ExperimentalRpcApi::class)

package io.github.mr3zee.artlibrary.common.federation

import com.sun.management.ThreadMXBean
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.SharedCart
import io.github.mr3zee.artlibrary.federation.v1.SharedCover
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverCrop
import io.github.mr3zee.artlibrary.federation.v1.SharedCustomStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedEdition
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionKey
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryBatch
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedOpinion
import io.github.mr3zee.artlibrary.federation.v1.SharedPageStart
import io.github.mr3zee.artlibrary.federation.v1.SharedPose
import io.github.mr3zee.artlibrary.federation.v1.SharedRead
import io.github.mr3zee.artlibrary.federation.v1.SharedShelf
import io.github.mr3zee.artlibrary.federation.v1.SharedStatus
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

/** The bytes are `ReadSharedLibraryResponse` of the contract. The field 2 is a batch, its field 1 an item, the field 5 of it a read, the field 6 the opinion, and the fields 11 to 16 the facts of films, series, and games. */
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
        val gameCopy = field(1, x) + field(2, x) + field(3, x) + field(4, field(1, x) + field(2, x))
        return mapOf(
            "item" to items(empty),
            "item with an edition" to edition(empty),
            "item with an edition and a status" to items(field(2, empty) + field(3, empty)),
            "edition with a key and a cover" to edition(field(1, empty) + field(13, empty)),
            "edition with all texts" to edition((listOf(2, 3, 4, 5, 6, 7, 12).map { field(it, x) }).reduce(ByteArray::plus)),
            "edition with a cover and a color" to edition(field(13, field(3, x))),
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
            "parts of the cover" to items(field(15, empty) + field(16, empty)),
            "parts of the cover with all values" to items(field(15, ones(1, 2, 3)) + field(16, ones(1, 2, 3))),
            "item with all values" to items(
                field(1, x) + field(2, empty) + field(3, empty) + ones(4, 10, 14) + field(5, empty) + field(6, empty) + field(11, gameCopy) +
                    field(12, empty) + field(13, empty) + field(15, empty) + field(16, empty),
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

    /** With a lower limit, a friend can't visit this library. The sender puts at most 384 KiB of items into one page. Only books are here (D-M6-4). */
    @Test
    fun theLargestHonestPageFitsIntoTheLimit() {
        fun name(length: Int) = "\uD83D\uDCDA".repeat(length)
        fun id(index: Int) = index.toString().padStart(36, '0')
        val start = SharedPageStart {
            version = ByteString(ByteArray(16))
            nextPageToken = ByteString(ByteArray(256))
            library = SharedLibraryHeader {
                ownerDisplayName = name(60)
                shelves = List(2_000) { SharedShelf { id = id(it); name = name(60); itemCount = 100 } }
                cart = SharedCart {}
                customStatuses = List(100) { SharedCustomStatus { id = id(it); name = name(30); color = "#123456" } }
                itemCount = 200_000
            }
        }
        val items = List(500) { index ->
            SharedItem {
                id = id(index)
                status = SharedStatus { kind = SharedStatus.Kind.CustomStatusId(id(1)) }
                record = SharedItem.Record.Edition(SharedEdition {
                    title = "ж".repeat(220)
                    authors = List(3) { "ж".repeat(20) }
                    sourceKey = SharedEditionKey { key = "OL123M" }
                    cover = SharedCover { dominantColors = List(5) { "#123456" } }
                })
                reads = List(5) { SharedRead { date = "2020-01-01"; ratingQuarters = 20 } }
                opinion = SharedOpinion { ratingQuarters = 20 }
                pose = SharedPose.ON_ITEM_BEFORE
                standingCrop = SharedCoverCrop { left = 10_000; top = 5_000; height = 5_000 }
                lyingCrop = SharedCoverCrop { left = 10_000; top = 5_000; height = 5_000 }
            }
        }
        val messages = listOf(
            ReadSharedLibraryResponse { part = ReadSharedLibraryResponse.Part.Start(start) },
            ReadSharedLibraryResponse { part = ReadSharedLibraryResponse.Part.Batch(SharedLibraryBatch { this.items = items }) },
        ).map { marshaller.encode(it).readByteArray() }
        assertTrue(messages.last().size > 384 * 1024, "${messages.last().size}")
        val memory = messages.sumOf { assertNotNull(memoryOfLibraryAnswer(it)) }
        println("The largest page: ${messages.sumOf { it.size }} bytes, $memory bytes of memory")
        assertTrue(memory <= FederationLimits.PAGE_MEMORY, "$memory")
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
