package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.federation.remote.Jpeg
import io.github.mr3zee.artlibrary.federation.remote.RemoteCover
import io.github.mr3zee.artlibrary.federation.remote.readRemoteCover
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedCoverResponse
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.invoke
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import javax.imageio.ImageIO
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.toList

class RemoteCoverTest {
    private fun messages(bytes: ByteArray, width: Int, height: Int, total: Long = bytes.size.toLong(), isFallback: Boolean = false) = listOf(
        ReadSharedCoverResponse {
            part = ReadSharedCoverResponse.Part.Header(SharedCoverHeader {
                totalBytes = total
                this.width = width
                this.height = height
                fallback = isFallback
            })
        },
    ) + bytes.toList().chunked(65_536).map { chunk(it.toByteArray()) }

    private fun read(image: TestImage, size: SharedCoverSize = SharedCoverSize.LARGE) = readRemoteCover(messages(image.bytes, image.width, image.height), size)
    private fun RemoteCover.bytes() = chunks().flatMap { it.toByteArray().toList() }.toList().toByteArray()
    private fun pixels(bytes: ByteArray) = ImageIO.read(bytes.inputStream()).let { it.getRGB(0, 0, it.width, it.height, null, 0, it.width).toList() }
    private fun segment(marker: Int, content: ByteArray) =
        byteArrayOf(-1, marker.toByte(), ((content.size + 2) shr 8).toByte(), (content.size + 2).toByte()) + content

    /** Puts [bytes] before the segment with [marker]. */
    private fun ByteArray.withBefore(marker: Int, bytes: ByteArray): ByteArray {
        val at = (0 until size - 1).first { this[it] == (-1).toByte() && this[it + 1] == marker.toByte() }
        return copyOf(at) + bytes + copyOfRange(at, size)
    }

    @Test
    fun keepsThePicture() {
        val pictures = listOf(
            testImage(), testImage(300, 77, isProgressive = true), testImage(64, 64, BufferedImage.TYPE_BYTE_GRAY), testImage(1_000, 1_500),
        )
        for (image in pictures) {
            val cover = assertNotNull(read(image))
            assertEquals(pixels(image.bytes), pixels(cover.bytes()))
            assertEquals(cover.bytes().size.toLong(), cover.header.totalBytes)
            assertEquals(image.width to image.height, cover.header.width to cover.header.height)
            assertTrue(cover.chunks().all { it.size in 1..65_536 })
        }
    }

    /** Exif data can have a place, and data after the end can be another file. */
    @Test
    fun removesEverythingExceptThePicture() {
        val image = testImage()
        val exif = segment(0xE1, "Exif\u0000\u0000SECRET-PLACE".encodeToByteArray())
        val comment = segment(0xFE, "<script>SECRET</script>".encodeToByteArray())
        val profile = segment(0xE2, "ICC_PROFILE\u0000SECRET".encodeToByteArray())
        val changed = image.bytes.withBefore(0xDB, exif + comment + profile) + "PK SECRET".encodeToByteArray()
        val cover = assertNotNull(read(TestImage(changed, image.width, image.height)))
        assertFalse("SECRET" in cover.bytes().decodeToString())
        assertEquals(pixels(image.bytes), pixels(cover.bytes()))
    }

    @Test
    fun rejectsWhatIsNoSmallPicture() {
        val image = testImage()
        val frame = (0 until image.bytes.size).first { image.bytes[it] == (-1).toByte() && image.bytes[it + 1] == 0xC0.toByte() }
        fun with(offset: Int, value: Int) = image.bytes.copyOf().also { it[frame + offset] = value.toByte() }
        fun huge() = image.bytes.copyOf().also { for (index in 5..8) it[frame + index] = 0x40 }
        val scan = (0 until image.bytes.size).last { image.bytes[it] == (-1).toByte() && image.bytes[it + 1] == 0xDA.toByte() }
        val scans = image.bytes.copyOfRange(scan, image.bytes.size - 2)
        val files = mapOf(
            "text" to "<svg onload=alert(1)>".encodeToByteArray(),
            "PNG" to ByteArrayOutputStream().also { ImageIO.write(BufferedImage(5, 5, BufferedImage.TYPE_INT_RGB), "png", it) }.toByteArray(),
            "only the start" to byteArrayOf(-1, 0xD8.toByte(), -1, 0xD9.toByte()),
            "12 bits" to with(4, 12),
            "two components" to with(9, 2),
            "kind of the frame" to with(1, 0xC9),
            "sampling" to with(11, 0),
            "two frames" to image.bytes.withBefore(0xDA, image.bytes.copyOfRange(frame, frame + 19)),
            "101 scans" to image.bytes.copyOf(scan) + ByteArray(101 * scans.size) { scans[it % scans.size] } + byteArrayOf(-1, 0xD9.toByte()),
        )
        for ((name, bytes) in files) assertNull(read(TestImage(bytes, image.width, image.height)), name)
        assertNull(read(TestImage(huge(), 0x4040, 0x4040)), "size")
        for (size in 0 until image.bytes.size) assertNull(Jpeg.rebuild(image.bytes.copyOf(size)), "$size bytes")
    }

    /** A table with other bytes after it can carry any data past the check. */
    @Test
    fun rejectsATableWithOtherData() {
        val image = testImage()
        val quantization = ByteArray(65) { if (it == 0) 3 else 1 }
        val huffman = ByteArray(18).also { it[0] = 3; it[1] = 1 }
        fun rebuild(marker: Int, content: ByteArray) = Jpeg.rebuild(image.bytes.withBefore(0xC0, segment(marker, content)))
        for (good in listOf(quantization, quantization + quantization, ByteArray(129) { if (it == 0) 0x13 else 1 })) assertNotNull(rebuild(0xDB, good))
        for (good in listOf(huffman, huffman + huffman)) assertNotNull(rebuild(0xC4, good))
        assertNotNull(rebuild(0xDD, byteArrayOf(0, 0)))
        val secret = "SECRET".encodeToByteArray()
        val broken = listOf(
            0xDB to quantization + secret, 0xDB to quantization.copyOf(64), 0xDB to ByteArray(0), 0xDB to secret,
            0xDB to quantization.copyOf().also { it[0] = 0x23 }, 0xDB to quantization.copyOf().also { it[0] = 4 },
            0xC4 to huffman + secret, 0xC4 to huffman.copyOf(17), 0xC4 to ByteArray(0), 0xC4 to huffman.copyOf().also { it[0] = 0x20 },
            0xC4 to huffman.copyOf().also { it[0] = 4 }, 0xC4 to ByteArray(17 + 257).also { it[15] = -1; it[16] = 2 },
            0xDD to byteArrayOf(0, 0) + secret, 0xDD to ByteArray(0),
        )
        for ((marker, content) in broken) assertNull(rebuild(marker, content), "$marker with ${content.size} bytes")
    }

    @Test
    fun neverFailsForAnyBytes() {
        val image = testImage(20, 20).bytes
        val random = kotlin.random.Random(1)
        repeat(20_000) {
            val bytes = image.copyOf(random.nextInt(image.size + 1))
            repeat(random.nextInt(1, 6)) { if (bytes.isNotEmpty()) bytes[random.nextInt(bytes.size)] = random.nextInt().toByte() }
            Jpeg.rebuild(bytes)?.let { result -> assertTrue(result.width in 1..2_000 && result.height in 1..2_000) }
        }
    }

    @Test
    fun rejectsAWrongAnswer() {
        val image = testImage()
        val good = messages(image.bytes, 100, 200)
        assertNotNull(readRemoteCover(good, SharedCoverSize.LARGE))
        val broken = mapOf(
            "no message" to emptyList(),
            "no header" to good.drop(1),
            "two headers" to good + good.first(),
            "wrong sum" to messages(image.bytes, 100, 200, total = image.bytes.size + 1L),
            "no bytes" to messages(ByteArray(0), 100, 200),
            "large sum" to messages(image.bytes, 100, 200, total = 8L * 1024 * 1024 + 1),
            "empty chunk" to good + chunk(ByteArray(0)),
            "large chunk" to listOf(messages(ByteArray(65_537), 1, 1).first(), chunk(ByteArray(65_537))),
            "other width" to messages(image.bytes, 101, 200),
            "other height" to messages(image.bytes, 100, 201),
        )
        for ((name, messages) in broken) assertNull(readRemoteCover(messages, SharedCoverSize.LARGE), name)
    }

    @Test
    fun marksAnImageAboveTheRequestedSize() {
        fun isFallback(width: Int, size: SharedCoverSize) = assertNotNull(read(testImage(width, 10), size)).header.fallback
        assertFalse(isFallback(256, SharedCoverSize.SMALL))
        assertTrue(isFallback(257, SharedCoverSize.SMALL))
        assertFalse(isFallback(768, SharedCoverSize.MEDIUM))
        assertTrue(isFallback(769, SharedCoverSize.MEDIUM))
        assertFalse(isFallback(2_000, SharedCoverSize.LARGE))
        assertNull(read(testImage(2_001, 10)))
    }
}
