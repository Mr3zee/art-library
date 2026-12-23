package io.github.mr3zee.artlibrary.common.federation

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The bytes are `ReadSharedLibraryResponse` of the contract. The field 2 is a batch, its field 1 an item, and the field 5 of it a read. */
class LibraryAnswerMemoryTest {
    private fun field(number: Int, content: ByteArray): ByteArray {
        val size = generateSequence(content.size) { it ushr 7 }.takeWhile { it > 0 }.toList().ifEmpty { listOf(0) }
        val length = size.mapIndexed { index, part -> (part and 0x7F or if (index < size.lastIndex) 0x80 else 0).toByte() }.toByteArray()
        return byteArrayOf((number shl 3 or 2).toByte()) + length + content
    }

    private fun repeated(count: Int, bytes: ByteArray) = ByteArray(count * bytes.size) { bytes[it % bytes.size] }

    @Test
    fun countsTheObjectsOfTheParser() {
        val reads = repeated(1_000, field(5, ByteArray(0)))
        val message = field(2, field(1, reads))
        assertEquals(message.size + 1_002 * 100L, memoryOfLibraryAnswer(message))
        val moreReads = field(2, field(2, repeated(1_000, field(2, ByteArray(0)))))
        assertEquals(moreReads.size + 1_002 * 100L, memoryOfLibraryAnswer(moreReads))
        // The content of a text and of an unknown field isn't a message.
        val text = field(1, field(1, ByteArray(500) { 0x7F }))
        assertEquals(text.size + 2 * 100L, memoryOfLibraryAnswer(text))
        assertEquals(field(9, reads).size + 100L, memoryOfLibraryAnswer(field(9, reads)))
        assertEquals(0, memoryOfLibraryAnswer(ByteArray(0)))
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
        val mib = 1024L * 1024
        for ((total, share) in listOf(256 * mib to 96 * mib, 60 * mib to 45 * mib)) {
            val memory = heldAnswers(total)
            assertTrue(memory.tryReserve(share, "evil.example"))
            assertFalse(memory.tryReserve(1, "evil.example"))
            assertTrue(memory.tryReserve(minOf(share, total - share), "b.example"))
        }
    }

    /** The heap of a container with 768 MiB is 460 MiB. The visits of the own users have 256 MiB of it. */
    @Test
    fun theLimitsFitIntoASmallHeap() {
        val mib = 1024L * 1024
        assertTrue(256 * mib + 2 * answerMemory(460 * mib) < 400 * mib)
        assertEquals(256 * mib, answerMemory(4_096 * mib))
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
}
