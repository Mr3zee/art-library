package io.github.mr3zee.artlibrary.catalog

import java.awt.Color
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import javax.imageio.ImageIO

/** An image with vertical stripes. Each stripe has a width in pixels. */
fun stripes(height: Int, vararg stripes: Pair<Color, Int>, type: Int = BufferedImage.TYPE_INT_RGB): BufferedImage {
    val image = BufferedImage(stripes.sumOf { it.second }, height, type)
    var left = 0
    for ((color, width) in stripes) {
        for (x in left until left + width) for (y in 0 until height) image.setRGB(x, y, color.rgb)
        left += width
    }
    return image
}

fun BufferedImage.encode(format: String): ByteArray =
    ByteArrayOutputStream().also { check(ImageIO.write(this, format, it)) }.toByteArray()

/** EXIF data with an orientation, and with a text that must not stay in the stored cover. */
private fun exif(orientation: Int): ByteArray {
    val text = "SECRET-PLACE\u0000".encodeToByteArray()
    return ByteBuffer.allocate(8 + 2 + 2 * 12 + 4 + text.size).apply {
        put("MM".encodeToByteArray()).putShort(42).putInt(8)
        putShort(2)
        // The image description: type 2 is text.
        putShort(0x010e).putShort(2).putInt(text.size).putInt(38)
        putShort(0x0112).putShort(3).putInt(1).putShort(orientation.toShort()).putShort(0)
        putInt(0)
        put(text)
    }.array()
}

fun ByteArray.withJpegExif(orientation: Int): ByteArray {
    val data = "Exif\u0000\u0000".encodeToByteArray() + exif(orientation)
    val header = ByteBuffer.allocate(4).putShort(0xffe1.toShort()).putShort((data.size + 2).toShort()).array()
    return copyOf(2) + header + data + copyOfRange(2, size)
}

fun ByteArray.withPngExif(orientation: Int): ByteArray {
    // The signature has 8 bytes and the header chunk has 25 bytes.
    return copyOf(33) + pngChunk("eXIf", exif(orientation)) + copyOfRange(33, size)
}

/** A PNG file with only a header. */
fun pngHeader(width: Int, height: Int): ByteArray {
    val header = ByteBuffer.allocate(13).putInt(width).putInt(height).put(8).put(2).put(ByteArray(3)).array()
    return pngSignature + pngChunk("IHDR", header)
}

private val pngSignature = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)

private fun pngChunk(type: String, data: ByteArray): ByteArray {
    val checksum = java.util.zip.CRC32().apply { update(type.encodeToByteArray() + data) }.value.toInt()
    return ByteBuffer.allocate(12 + data.size)
        .putInt(data.size).put(type.encodeToByteArray()).put(data).putInt(checksum).array()
}
