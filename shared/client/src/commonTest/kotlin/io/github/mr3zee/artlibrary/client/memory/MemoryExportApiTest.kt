package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.export.ExportRequest
import io.github.mr3zee.artlibrary.client.suite.ExportApiSuite
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.test.runTest

class MemoryExportApiTest : ExportApiSuite() {
    private val allWings = Wing.entries.toSet()

    override val png = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)

    override fun unzip(file: ByteArray) = file.unzipStored()

    override fun newGateway(mode: RegistrationMode) =
        InMemoryGateway(MemorySeed.EMPTY, registrationMode = mode, clock = clock, openWings = allWings)

    override fun run(test: suspend () -> Unit) = runTest { test() }

    @Test
    fun demoHasAnExport() = runTest {
        val gateway = InMemoryGateway(openWings = allWings)
        val parts = mutableListOf<ByteArray>()
        gateway.export.export(ExportRequest(privateNotes = true)) { parts += it }
        val files = parts.fold(ByteArray(0), ByteArray::plus).unzipStored()
        assertEquals(setOf("rooms/books.json", "rooms/video.json", "rooms/games.json"), files.keys.filter { it.startsWith("rooms/") }.toSet())
        assertTrue(files.getValue("csv/history.csv").size > 1000)
    }

    @Test
    fun checksumIsTheOneOfZip() {
        assertEquals(0xCBF43926.toInt(), crc32("123456789".encodeToByteArray()))
    }
}

/** Reads the list at the end of the file, as a real program does. */
internal fun ByteArray.unzipStored(): Map<String, ByteArray> {
    fun number(offset: Int, bytes: Int) = (0 until bytes).sumOf { (this[offset + it].toInt() and 0xFF) shl (8 * it) }
    val end = size - 22
    assertEquals(0x06054b50, number(end, 4))
    var next = number(end + 16, 4)
    return buildMap {
        repeat(number(end + 10, 2)) {
            assertEquals(0x02014b50, number(next, 4))
            val nameLength = number(next + 28, 2)
            val name = decodeToString(next + 46, next + 46 + nameLength)
            val entry = number(next + 42, 4)
            assertEquals(0x04034b50, number(entry, 4))
            val start = entry + 30 + nameLength
            val content = copyOfRange(start, start + number(next + 24, 4))
            assertEquals(number(next + 16, 4), crc32(content))
            put(name, content)
            next += 46 + nameLength
        }
        assertEquals(end, next)
    }
}
