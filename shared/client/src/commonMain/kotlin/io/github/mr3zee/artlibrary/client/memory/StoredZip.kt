package io.github.mr3zee.artlibrary.client.memory

/** Writes a ZIP file without compression, because the common code has no library for it. Only the demo uses it. */
internal class StoredZip {
    private class Entry(val name: ByteArray, val crc: Int, val size: Int, val offset: Int)

    private val entries = mutableListOf<Entry>()
    private var offset = 0

    /** Returns the bytes of the entry. */
    fun entry(name: String, content: ByteArray): ByteArray {
        val entry = Entry(name.encodeToByteArray(), crc32(content), content.size, offset)
        entries += entry
        return (header(0x04034b50) { common(entry) } + entry.name + content).also { offset += it.size }
    }

    /** Returns the list of the entries and the end record. */
    fun end(): ByteArray {
        val list = entries.map { entry ->
            header(0x02014b50) {
                short(VERSION)
                common(entry)
                // The comment, the disk, and the attributes.
                repeat(5) { short(0) }
                int(entry.offset)
            } + entry.name
        }.fold(ByteArray(0), ByteArray::plus)
        return list + header(0x06054b50) {
            int(0)
            repeat(2) { short(entries.size) }
            int(list.size)
            int(offset)
            short(0)
        }
    }

    /** The fields that both headers of an entry have. */
    private fun MutableList<Byte>.common(entry: Entry) {
        short(VERSION)
        short(UTF_8_NAMES)
        short(0)
        // The time and the date: 1980-01-01.
        short(0)
        short(0x21)
        int(entry.crc)
        repeat(2) { int(entry.size) }
        short(entry.name.size)
        short(0)
    }

    private fun header(signature: Int, write: MutableList<Byte>.() -> Unit): ByteArray = buildList {
        int(signature)
        write()
    }.toByteArray()

    private fun MutableList<Byte>.short(value: Int) = repeat(2) { add((value shr (8 * it)).toByte()) }

    private fun MutableList<Byte>.int(value: Int) = repeat(4) { add((value shr (8 * it)).toByte()) }

    private companion object {
        const val VERSION = 20
        const val UTF_8_NAMES = 0x0800
    }
}

private val crcTable = IntArray(256) { index ->
    (0 until 8).fold(index) { value, _ -> if (value and 1 == 1) (value ushr 1) xor 0xEDB88320.toInt() else value ushr 1 }
}

internal fun crc32(content: ByteArray): Int =
    content.fold(-1) { crc, byte -> (crc ushr 8) xor crcTable[(crc xor byte.toInt()) and 0xFF] }.inv()
