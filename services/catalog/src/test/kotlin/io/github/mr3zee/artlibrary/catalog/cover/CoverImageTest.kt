package io.github.mr3zee.artlibrary.catalog.cover

import io.github.mr3zee.artlibrary.catalog.core.CatalogException
import io.github.mr3zee.artlibrary.catalog.deepPng
import io.github.mr3zee.artlibrary.catalog.encode
import io.github.mr3zee.artlibrary.catalog.pngHeader
import io.github.mr3zee.artlibrary.catalog.resource
import io.github.mr3zee.artlibrary.catalog.stripes
import io.github.mr3zee.artlibrary.catalog.withJpegExif
import io.github.mr3zee.artlibrary.catalog.withPngExif
import io.github.mr3zee.artlibrary.common.Refusal
import io.github.mr3zee.artlibrary.common.RefusalReason
import java.awt.Color
import java.awt.image.BufferedImage
import java.awt.image.DataBuffer
import java.awt.image.Raster
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import javax.imageio.IIOImage
import javax.imageio.ImageIO
import javax.imageio.ImageWriteParam
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class CoverImageTest {
    private val redBlue = stripes(40, Color.RED to 30, Color.BLUE to 30)

    private fun CoverImage.pixels(): BufferedImage = ImageIO.read(content.inputStream())

    /** JPEG changes the colors a little. */
    private fun assertColor(expected: Color, image: BufferedImage, x: Int, y: Int) {
        val actual = Color(image.getRGB(x, y))
        val differences = listOf(expected.red - actual.red, expected.green - actual.green, expected.blue - actual.blue)
        assertTrue(differences.all { abs(it) < 30 }, "$expected and $actual at $x, $y")
    }

    @Test
    fun convertsEachFormat() {
        val images = mapOf(
            "image/png" to redBlue.encode("png"),
            "image/jpeg" to redBlue.encode("jpeg"),
            "image/webp" to resource("images/red-blue.webp"),
        ).toList() + ("image/webp" to resource("images/red-blue-lossless.webp"))
        for ((type, content) in images) {
            val cover = convertCover(content, type)
            assertEquals("image/jpeg", cover.contentType)
            assertEquals(60 to 40, cover.width to cover.height, type)
            assertEquals(2, cover.dominantColors.size, type)
            val pixels = cover.pixels()
            assertColor(Color.RED, pixels, 5, 20)
            assertColor(Color.BLUE, pixels, 55, 20)
        }
    }

    @Test
    fun appliesEachOrientation() {
        // The corner of the stored image with the red pixel, for each EXIF orientation. The pixel is in the
        // top left corner of the file.
        val corners = mapOf(1 to "TL", 2 to "TR", 3 to "BR", 4 to "BL", 5 to "TL", 6 to "TR", 7 to "BR", 8 to "BL")
        val image = stripes(40, Color.WHITE to 60)
        for (x in 0 until 16) for (y in 0 until 16) image.setRGB(x, y, Color.RED.rgb)
        for ((orientation, corner) in corners) {
            for ((type, content) in listOf(
                "image/jpeg" to image.encode("jpeg").withJpegExif(orientation),
                "image/png" to image.encode("png").withPngExif(orientation),
            )) {
                val cover = convertCover(content, type)
                assertEquals(if (orientation < 5) 60 to 40 else 40 to 60, cover.width to cover.height)
                val pixels = cover.pixels()
                val x = if (corner[1] == 'L') 4 else cover.width - 5
                val y = if (corner[0] == 'T') 4 else cover.height - 5
                assertColor(Color.RED, pixels, x, y)
                assertColor(Color.WHITE, pixels, cover.width - 1 - x, cover.height - 1 - y)
            }
        }
    }

    @Test
    fun transposesOrientationsFiveAndSeven() {
        // The corner test can't tell a mirrored image from a turned one.
        for ((orientation, top) in mapOf(5 to Color.RED, 6 to Color.RED, 7 to Color.BLUE, 8 to Color.BLUE)) {
            val pixels = convertCover(redBlue.encode("png").withPngExif(orientation), "image/png").pixels()
            assertColor(top, pixels, 20, 5)
        }
    }

    @Test
    fun appliesOrientationOfWebp() {
        val cover = convertCover(resource("images/red-blue-rotated.webp"), "image/webp")
        assertEquals(40 to 60, cover.width to cover.height)
        assertColor(Color.RED, cover.pixels(), 20, 5)
    }

    @Test
    fun removesMetadata() {
        val content = redBlue.encode("jpeg").withJpegExif(6)
        assertTrue("SECRET-PLACE" in String(content, Charsets.ISO_8859_1))
        val stored = String(convertCover(content, "image/jpeg").content, Charsets.ISO_8859_1)
        assertFalse("SECRET-PLACE" in stored)
        assertFalse("Exif" in stored)
    }

    @Test
    fun convertsCmykJpeg() {
        // Print covers often have CMYK colors. The values are inverted, as Photoshop writes them.
        val raster = Raster.createInterleavedRaster(DataBuffer.TYPE_BYTE, 40, 40, 4, null)
        for (x in 0 until 40) for (y in 0 until 40) raster.setPixel(x, y, intArrayOf(255, 0, 0, 255))
        val bytes = ByteArrayOutputStream()
        val writer = ImageIO.getImageWritersByFormatName("jpeg").next()
        ImageIO.createImageOutputStream(bytes).use {
            writer.output = it
            writer.write(IIOImage(raster, null, null))
        }
        // The Adobe segment tells that the 4 channels are CMYK.
        val adobe = byteArrayOf(0xff.toByte(), 0xee.toByte(), 0, 14) + "Adobe".encodeToByteArray() +
            byteArrayOf(0, 100, 0, 0, 0, 0, 0)
        val content = bytes.toByteArray().let { it.copyOf(2) + adobe + it.copyOfRange(2, it.size) }
        val pixel = Color(convertCover(content, "image/jpeg").pixels().getRGB(20, 20))
        assertTrue(pixel.red > 200 && pixel.green < 80 && pixel.blue < 80, "$pixel")
    }

    @Test
    fun makesTransparentAreasWhite() {
        val image = stripes(20, Color(0, 0, 0, 0) to 20, Color.RED to 20, type = BufferedImage.TYPE_INT_ARGB)
        assertColor(Color.WHITE, convertCover(image.encode("png"), "image/png").pixels(), 5, 10)
    }

    @Test
    fun givesTheSameBytesForTheSameImage() {
        val content = redBlue.encode("png")
        assertContentEquals(convertCover(content, "image/png").content, convertCover(content, "image/png").content)
    }

    /** The reader sees a sentence for each reason, so no refusal goes without one. */
    @Test
    fun eachRefusedPictureHasItsReason() {
        fun refusal(content: ByteArray, type: String = "image/png") = assertFailsWith<CatalogException> { convertCover(content, type) }.refusal
        assertEquals(Refusal(RefusalReason.COVER_NOT_READABLE), refusal(byteArrayOf(1, 2, 3)))
        assertEquals(Refusal(RefusalReason.COVER_NOT_READABLE), refusal(redBlue.encode("png"), "image/jpeg"))
        assertEquals(Refusal(RefusalReason.COVER_TOO_MANY_PIXELS, max = 40), refusal(pngHeader(8_000, 5_001)))
        assertEquals(Refusal(RefusalReason.COVER_TOO_NARROW, max = 20), refusal(stripes(201, Color.RED to 10).encode("png")))
        assertEquals(Refusal(RefusalReason.COVER_TOO_MANY_SCANS), refusal(progressiveJpeg(redBlue, scans = 101), "image/jpeg"))
        val frame = resource("images/red-blue.webp")
        assertEquals(Refusal(RefusalReason.COVER_ANIMATED), refusal(frame + frame.copyOfRange(12, frame.size), "image/webp"))
    }

    private fun assertInvalid(message: String, content: ByteArray, contentType: String) {
        val exception = assertFailsWith<CatalogException> { convertCover(content, contentType) }
        assertEquals(CatalogException.Kind.INVALID to message, exception.kind to exception.message)
    }

    @Test
    fun checksPixelsBeforeDecoding() {
        // The files have no pixels, so an attempt to decode them gives another message.
        assertInvalid("The cover has more than 40 megapixels.", pngHeader(8_000, 5_001), "image/png")
        assertInvalid("The file isn't a valid image of the type image/png.", pngHeader(8_000, 5_000), "image/png")
        assertInvalid("The cover has more than 40 megapixels.", pngHeader(65_536, 65_536), "image/png")
    }

    @Test
    fun checksPixelsOfWebpFrames() {
        // An extended file with a canvas of 1 x 1 pixels and a frame of 16,383 x 16,383 pixels.
        val file = ByteBuffer.allocate(48).order(ByteOrder.LITTLE_ENDIAN)
            .put("RIFF".encodeToByteArray()).putInt(40).put("WEBP".encodeToByteArray())
            .put("VP8X".encodeToByteArray()).putInt(10).put(ByteArray(10))
            .put("VP8 ".encodeToByteArray()).putInt(10)
            .put(ByteArray(3)).put(byteArrayOf(0x9d.toByte(), 1, 0x2a)).putShort(16_383).putShort(16_383)
        assertInvalid("The cover has more than 40 megapixels.", file.array(), "image/webp")
    }

    @Test
    fun makesLargeImagesSmaller() {
        val sizes = mapOf(
            (2_000 to 1_000) to (2_000 to 1_000),
            (2_001 to 1_000) to (2_000 to 1_000),
            (1_500 to 5_000) to (600 to 2_000),
        )
        for ((size, expected) in sizes) {
            val image = stripes(size.second, Color.RED to size.first / 2, Color.BLUE to size.first - size.first / 2)
            for ((format, type) in mapOf("png" to "image/png", "jpeg" to "image/jpeg")) {
                val cover = convertCover(image.encode(format), type)
                assertEquals(expected, cover.width to cover.height)
                val pixels = cover.pixels()
                assertEquals(expected, pixels.width to pixels.height)
                assertColor(Color.RED, pixels, 20, expected.second - 5)
                assertColor(Color.BLUE, pixels, expected.first - 1, 5)
            }
        }
        // Turned and smaller.
        val wide = stripes(1_000, Color.RED to 2_000, Color.BLUE to 2_000).encode("jpeg")
        val turned = convertCover(wide.withJpegExif(6), "image/jpeg")
        assertEquals(500 to 2_000, turned.width to turned.height)
        assertColor(Color.RED, turned.pixels(), 250, 5)
    }

    @Test
    fun convertsLargestImageWithSixteenBits() {
        // All pixels of this image need 320 MB.
        val cover = convertCover(deepPng(8_000, 5_000), "image/png")
        assertEquals(2_000 to 1_250, cover.width to cover.height)
    }

    @Test
    fun rejectsNarrowImages() {
        val message = "One side of the cover is more than 20 times as long as the other side."
        for (image in listOf(stripes(10, Color.RED to 70_000), stripes(201, Color.RED to 10))) {
            assertInvalid(message, image.encode("png"), "image/png")
        }
        assertEquals(10, convertCover(stripes(200, Color.RED to 10).encode("png"), "image/png").width)
    }

    /** Repeats the last scan until the file has [scans] scans. */
    private fun progressiveJpeg(image: BufferedImage, scans: Int): ByteArray {
        val bytes = ByteArrayOutputStream()
        val writer = ImageIO.getImageWritersByFormatName("jpeg").next()
        ImageIO.createImageOutputStream(bytes).use {
            writer.output = it
            val parameters = writer.defaultWriteParam.apply { progressiveMode = ImageWriteParam.MODE_DEFAULT }
            writer.write(null, IIOImage(image, null, null), parameters)
        }
        val content = bytes.toByteArray()
        assertTrue(countJpegScans(content) in 2..scans)
        val lastScan = String(content, Charsets.ISO_8859_1).lastIndexOf("\u00ff\u00da")
        // The last 2 bytes are the end marker.
        val end = content.size - 2
        val repeated = List(scans - countJpegScans(content)) { content.copyOfRange(lastScan, end) }
        return repeated.fold(content.copyOf(end), ByteArray::plus) + content.copyOfRange(end, content.size)
    }

    @Test
    fun limitsJpegScans() {
        val message = "The cover has too many JPEG scans. Save the image again with another program."
        assertEquals(60, convertCover(progressiveJpeg(redBlue, scans = 100), "image/jpeg").width)
        assertInvalid(message, progressiveJpeg(redBlue, scans = 101), "image/jpeg")

        val large = BufferedImage(8_000, 5_000, BufferedImage.TYPE_BYTE_GRAY)
        assertEquals(2_000, convertCover(progressiveJpeg(large, scans = 12), "image/jpeg").width)
        assertInvalid(message, progressiveJpeg(large, scans = 21), "image/jpeg")
    }

    @Test
    fun rejectsWebpWithSeveralFrames() {
        val frame = resource("images/red-blue.webp")
        val message = "The cover is an animation. Use an image without animation."
        assertInvalid(message, frame + frame.copyOfRange(12, frame.size), "image/webp")
    }

    @Test
    fun rejectsDamagedFiles() {
        val message = "The file isn't a valid image of the type"
        assertInvalid("$message image/png.", redBlue.encode("jpeg"), "image/png")
        assertInvalid("$message image/jpeg.", redBlue.encode("png"), "image/jpeg")
        assertInvalid("$message image/png.", redBlue.encode("png").copyOf(60), "image/png")
        assertInvalid("$message image/jpeg.", redBlue.encode("jpeg").copyOf(20), "image/jpeg")
        assertInvalid("$message image/webp.", resource("images/red-blue.webp").copyOf(24), "image/webp")
    }

    @Test
    fun ignoresDamagedExif() {
        val content = redBlue.encode("jpeg").withJpegExif(6)
        // The offset of the first directory: 2 bytes of SOI, 4 of the segment header, 6 of the prefix, 4 of TIFF.
        for (offset in listOf(-1, 5_000, Int.MAX_VALUE)) {
            val damaged = content.copyOf().also { ByteBuffer.wrap(it).putInt(16, offset) }
            assertEquals(1, exifOrientation(damaged, "image/jpeg"))
        }
        assertEquals(6, exifOrientation(content, "image/jpeg"))
        assertEquals(1, exifOrientation(redBlue.encode("jpeg").withJpegExif(9), "image/jpeg"))
    }
}
