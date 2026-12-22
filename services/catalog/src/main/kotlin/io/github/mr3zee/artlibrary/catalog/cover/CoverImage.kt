package io.github.mr3zee.artlibrary.catalog.cover

import io.github.mr3zee.artlibrary.catalog.core.CatalogException
import io.github.mr3zee.artlibrary.catalog.core.invalid
import io.github.mr3zee.artlibrary.domain.BookLimits
import java.awt.Color
import java.awt.geom.AffineTransform
import java.awt.image.BufferedImage
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import javax.imageio.IIOImage
import javax.imageio.ImageIO
import javax.imageio.ImageReader
import javax.imageio.ImageWriteParam
import javax.imageio.stream.MemoryCacheImageInputStream
import javax.imageio.stream.MemoryCacheImageOutputStream

internal class CoverImage(
    val content: ByteArray,
    val contentType: String,
    val width: Int,
    val height: Int,
    val dominantColors: List<String>,
)

private const val JPEG_QUALITY = 0.9f

/**
 * Applies the EXIF orientation and encodes the image as a JPEG without metadata. A transparent area becomes
 * white.
 *
 * @throws CatalogException when [content] isn't an image of the type [contentType], or is too large
 */
internal fun convertCover(content: ByteArray, contentType: String): CoverImage {
    val image = upright(decode(content, contentType), exifOrientation(content, contentType))
    return CoverImage(
        content = encodeJpeg(image),
        contentType = "image/jpeg",
        width = image.width,
        height = image.height,
        dominantColors = dominantColors(image),
    )
}

private fun decode(content: ByteArray, contentType: String): BufferedImage {
    if (detectContentType(content) != contentType) invalidImage(contentType)
    val reader = ImageIO.getImageReadersByMIMEType(contentType).next()
    try {
        return MemoryCacheImageInputStream(ByteArrayInputStream(content)).use { input ->
            reader.setInput(input, true, true)
            checkSize(reader, content, contentType)
            reader.read(0)
        }
    } catch (e: CatalogException) {
        throw e
    } catch (_: Exception) {
        // The decoders throw many types of exceptions for a damaged file, not only IOException.
        invalidImage(contentType)
    } finally {
        reader.dispose()
    }
}

private fun checkSize(reader: ImageReader, content: ByteArray, contentType: String) {
    // A WebP file has the size of the canvas and the size of each frame. A damaged file can have a small
    // canvas with a very large frame.
    val frames = if (contentType == "image/webp") webpFrameSizes(content) else emptyList()
    for ((width, height) in frames + (reader.getWidth(0) to reader.getHeight(0))) {
        if (width.toLong() * height > BookLimits.COVER_MAX_PIXELS) {
            invalid("The cover has more than ${BookLimits.COVER_MAX_PIXELS / 1_000_000} megapixels.")
        }
    }
}

private fun invalidImage(contentType: String): Nothing =
    invalid("The file isn't a valid image of the type $contentType.")

private fun upright(image: BufferedImage, orientation: Int): BufferedImage {
    val w = image.width.toDouble()
    val h = image.height.toDouble()
    // The names in the EXIF specification tell where the first row and the first column of the image are.
    val transform = when (orientation) {
        2 -> AffineTransform(-1.0, 0.0, 0.0, 1.0, w, 0.0)
        3 -> AffineTransform(-1.0, 0.0, 0.0, -1.0, w, h)
        4 -> AffineTransform(1.0, 0.0, 0.0, -1.0, 0.0, h)
        5 -> AffineTransform(0.0, 1.0, 1.0, 0.0, 0.0, 0.0)
        6 -> AffineTransform(0.0, 1.0, -1.0, 0.0, h, 0.0)
        7 -> AffineTransform(0.0, -1.0, -1.0, 0.0, h, w)
        8 -> AffineTransform(0.0, -1.0, 1.0, 0.0, 0.0, w)
        else -> AffineTransform()
    }
    val isTurned = orientation in 5..8
    val result = BufferedImage(
        if (isTurned) image.height else image.width,
        if (isTurned) image.width else image.height,
        BufferedImage.TYPE_3BYTE_BGR,
    )
    val graphics = result.createGraphics()
    try {
        graphics.color = Color.WHITE
        graphics.fillRect(0, 0, result.width, result.height)
        graphics.drawImage(image, transform, null)
    } finally {
        graphics.dispose()
    }
    return result
}

private fun encodeJpeg(image: BufferedImage): ByteArray {
    val writer = ImageIO.getImageWritersByMIMEType("image/jpeg").next()
    val bytes = ByteArrayOutputStream()
    try {
        MemoryCacheImageOutputStream(bytes).use { output ->
            writer.output = output
            val parameters = writer.defaultWriteParam.apply {
                compressionMode = ImageWriteParam.MODE_EXPLICIT
                compressionQuality = JPEG_QUALITY
            }
            writer.write(null, IIOImage(image, null, null), parameters)
        }
    } finally {
        writer.dispose()
    }
    return bytes.toByteArray()
}
