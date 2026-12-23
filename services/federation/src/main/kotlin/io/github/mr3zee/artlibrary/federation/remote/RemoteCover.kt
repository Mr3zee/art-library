package io.github.mr3zee.artlibrary.federation.remote

import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverResponse
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.federation.v1.invoke
import java.io.ByteArrayOutputStream
import kotlinx.io.bytestring.ByteString

private const val MAX_COVER_BYTES = 8 * 1024 * 1024
private const val CHUNK_BYTES = 64 * 1024

/** The longest side of an image that isn't a fallback. */
private fun maxSide(size: SharedCoverSize): Int = when (size) {
    SharedCoverSize.SMALL -> 256
    SharedCoverSize.MEDIUM -> 768
    SharedCoverSize.LARGE, SharedCoverSize.UNSPECIFIED, is SharedCoverSize.UNRECOGNIZED -> COVER_SIDE.last
}

/** A verified cover of another instance. */
internal class RemoteCover(val header: SharedCoverHeader, private val image: ByteArray) {
    val size: Long get() = image.size.toLong()

    fun chunks(): Sequence<ByteString> = (image.indices step CHUNK_BYTES).asSequence()
        .map { ByteString(image, it, minOf(it + CHUNK_BYTES, image.size)) }
}

/**
 * Checks the answer of another instance, which can be hostile. The result has only values from the checked image: [Jpeg.rebuild] writes a new
 * file, and the size comes from its header.
 *
 * @param size the size in the request
 * @return `null` when the image isn't usable
 */
internal fun readRemoteCover(messages: List<ReadSharedCoverResponse>, size: SharedCoverSize): RemoteCover? {
    val parts = messages.mapNotNull { it.part }
    val header = (parts.firstOrNull() as? ReadSharedCoverResponse.Part.Header)?.value ?: return null
    val chunks = parts.drop(1).map { (it as? ReadSharedCoverResponse.Part.Chunk)?.value ?: return null }
    if (header.totalBytes !in 1..MAX_COVER_BYTES || chunks.any { it.size !in 1..CHUNK_BYTES }) return null
    if (chunks.sumOf { it.size.toLong() } != header.totalBytes) return null
    val bytes = ByteArray(header.totalBytes.toInt())
    var position = 0
    for (chunk in chunks) {
        chunk.copyInto(bytes, position)
        position += chunk.size
    }
    val image = Jpeg.rebuild(bytes) ?: return null
    if (image.width != header.width || image.height != header.height) return null
    val verified = SharedCoverHeader {
        totalBytes = image.bytes.size.toLong()
        width = image.width
        height = image.height
        // The browser keeps a fallback only for a short time.
        fallback = header.fallback || maxOf(image.width, image.height) > maxSide(size)
    }
    return RemoteCover(verified, image.bytes)
}

/**
 * Writes a JPEG again from the parts that a browser needs for the picture.
 *
 * This service has the key of the instance. So it doesn't decode the picture: the decoder of the JDK is native code, and the bytes come from a
 * stranger. The browser decodes it in a sandbox. The new file has only the segments that describe the picture, and the length of
 * each table is right. It has no Exif data, no color profile, no comment, no second image, and nothing after the end. This doesn't check the
 * data of a scan, and it doesn't find data that the sender hides in the values of a table.
 */
internal object Jpeg {
    class Image(val bytes: ByteArray, val width: Int, val height: Int)

    private const val SOI = 0xD8
    private const val EOI = 0xD9
    private const val SOS = 0xDA
    private const val DQT = 0xDB
    private const val DRI = 0xDD
    private const val DHT = 0xC4
    private const val ADOBE = 0xEE
    private val APPLICATION = 0xE0..0xEF
    private const val COMMENT = 0xFE

    /** Baseline, extended, and progressive pictures with Huffman codes. Browsers don't show the other ones. */
    private val FRAMES = 0xC0..0xC2
    private val RESTARTS = 0xD0..0xD7

    /** A picture with thousands of scans is small and takes minutes to decode. A normal progressive picture has about 10. */
    private const val MAX_SCANS = 100

    /** Without a table for the colors, each reader takes the usual one. The segment has the version 1.1 and no thumbnail. */
    private val JFIF = byteArrayOf(-1, 0xE0.toByte(), 0, 16, 0x4A, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0)

    /** Returns `null` for a file that isn't a picture of the supported kinds with at most 2,000 x 2,000 pixels. */
    fun rebuild(bytes: ByteArray): Image? = Reader(bytes).read()

    private class Reader(private val bytes: ByteArray) {
        private val output = ByteArrayOutputStream(bytes.size)
        private var position = 0
        private var width = 0
        private var height = 0

        /** The IDs of the components. */
        private var components = emptySet<Int>()
        private var scans = 0

        fun read(): Image? {
            if (bytes.size < 4 || byte(0) != 0xFF || byte(1) != SOI) return null
            position = 2
            output.write(bytes, 0, 2)
            var hasColors = false
            while (true) {
                val marker = nextMarker() ?: return null
                if (marker == EOI) break
                val start = position
                val end = endOfSegment() ?: return null
                when (marker) {
                    in FRAMES -> if (!readFrame(start, end)) return null
                    DQT -> if (!hasOnlyTables(start, end) { sizeOfQuantization(it) }) return null
                    DHT -> if (!hasOnlyTables(start, end) { sizeOfHuffman(it, end) }) return null
                    DRI -> if (end - start != 4) return null
                    SOS -> if (!isValidScan(start, end)) return null
                    in APPLICATION, COMMENT -> {
                        position = end
                        // It tells the reader how to change the values into colors.
                        if (marker != ADOBE || hasColors || components.isNotEmpty() || !isAdobe(start, end)) continue
                        hasColors = true
                    }

                    else -> return null
                }
                // An Adobe segment and a JFIF segment don't belong together.
                if (output.size() == 2 && marker != ADOBE) output.write(JFIF)
                writeSegment(marker, start, end)
                position = end
                if (marker == SOS) copyScan()
            }
            if (scans == 0) return null
            output.write(0xFF)
            output.write(EOI)
            return Image(output.toByteArray(), width, height)
        }

        private fun byte(index: Int): Int = bytes[index].toInt() and 0xFF
        private fun number(index: Int): Int = byte(index) shl 8 or byte(index + 1)

        /** Any number of bytes 0xFF can be before a marker. */
        private fun nextMarker(): Int? {
            if (position >= bytes.size || byte(position) != 0xFF) return null
            while (position < bytes.size && byte(position) == 0xFF) position++
            return if (position < bytes.size) byte(position++) else null
        }

        private fun endOfSegment(): Int? {
            if (position + 2 > bytes.size) return null
            val length = number(position)
            return (position + length).takeIf { length >= 2 && it <= bytes.size }
        }

        private fun writeSegment(marker: Int, start: Int, end: Int) {
            output.write(0xFF)
            output.write(marker)
            output.write(bytes, start, end - start)
        }

        /** One picture with 8 bits for each value, in gray or in three colors. */
        private fun readFrame(start: Int, end: Int): Boolean {
            if (components.isNotEmpty() || end - start < 8) return false
            val count = byte(start + 7)
            if (byte(start + 2) != 8 || count != 1 && count != 3 || end - start != 8 + 3 * count) return false
            height = number(start + 3)
            width = number(start + 5)
            if (width !in COVER_SIDE || height !in COVER_SIDE) return false
            val list = List(count) { index ->
                val entry = start + 8 + 3 * index
                val sampling = byte(entry + 1)
                if (sampling shr 4 !in 1..4 || sampling and 0xF !in 1..4 || byte(entry + 2) > 3) return false
                byte(entry)
            }
            components = list.toSet()
            return components.size == count
        }

        /** A segment has one or more tables and no other byte. [sizeAt] gives the size of the table at an index, or `null` for a wrong one. */
        private inline fun hasOnlyTables(start: Int, end: Int, sizeAt: (index: Int) -> Int?): Boolean {
            var table = start + 2
            if (table == end) return false
            while (table < end) table += sizeAt(table) ?: return false
            return table == end
        }

        /** 64 numbers with 1 or 2 bytes each. */
        private fun sizeOfQuantization(table: Int): Int? {
            val precision = byte(table) shr 4
            return if (precision > 1 || byte(table) and 0xF > 3) null else 1 + 64 * (precision + 1)
        }

        /** The numbers of codes with 1 to 16 bits, and then one byte for each code. */
        private fun sizeOfHuffman(table: Int, end: Int): Int? {
            if (byte(table) shr 4 > 1 || byte(table) and 0xF > 3 || end - table < 17) return null
            val codes = (1..16).sumOf { byte(table + it) }
            return if (codes > 256) null else 17 + codes
        }

        private fun isValidScan(start: Int, end: Int): Boolean {
            if (++scans > MAX_SCANS || end - start < 3) return false
            val count = byte(start + 2)
            if (count !in 1..components.size || end - start != 6 + 2 * count) return false
            return (0 until count).all { byte(start + 3 + 2 * it) in components }
        }

        private fun isAdobe(start: Int, end: Int): Boolean =
            end - start == 14 && String(bytes, start + 2, 5, Charsets.US_ASCII) == "Adobe" && byte(end - 1) in 0..1

        /** Copies the data of a scan. A byte 0xFF in it has a 0 after it, or it is a restart. Each other marker ends the scan. */
        private fun copyScan() {
            val start = position
            while (position < bytes.size) {
                if (byte(position) != 0xFF) {
                    position++
                    continue
                }
                val next = if (position + 1 < bytes.size) byte(position + 1) else break
                if (next != 0 && next !in RESTARTS) break
                position += 2
            }
            output.write(bytes, start, position - start)
        }
    }
}
