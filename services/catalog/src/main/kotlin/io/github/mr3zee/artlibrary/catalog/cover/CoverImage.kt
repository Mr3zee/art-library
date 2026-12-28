package io.github.mr3zee.artlibrary.catalog.cover

import io.github.mr3zee.artlibrary.catalog.core.CatalogException
import io.github.mr3zee.artlibrary.catalog.core.invalid
import io.github.mr3zee.artlibrary.common.Refusal
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.domain.BookLimits
import java.awt.Color
import java.awt.RenderingHints
import java.awt.geom.AffineTransform
import java.awt.image.BufferedImage
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import javax.imageio.IIOImage
import javax.imageio.ImageIO
import javax.imageio.ImageWriteParam
import javax.imageio.stream.MemoryCacheImageInputStream
import javax.imageio.stream.MemoryCacheImageOutputStream
import kotlin.math.roundToInt

internal class CoverImage(
    val content: ByteArray,
    val contentType: String,
    val width: Int,
    val height: Int,
    val dominantColors: List<String>,
)

private const val JPEG_QUALITY = 0.9f

/** The longest side of a stored cover in pixels. */
internal const val MAX_COVER_SIDE = 2_000


/** An encoder writes about 10 scans. */
private const val MAX_JPEG_SCANS = 100

/**
 * The number of scans times the number of pixels, because the decoder goes through all pixels for each scan.
 * The limit allows 20 scans for the largest image, which take about 2 seconds.
 */
private const val MAX_SCANNED_PIXELS = 20L * BookLimits.COVER_MAX_PIXELS

/**
 * Applies the EXIF orientation, makes a large image smaller, and encodes the image as a JPEG without metadata.
 * A transparent area becomes white.
 *
 * @throws CatalogException when [content] isn't an image of the type [contentType], or is too large
 */
internal fun convertCover(content: ByteArray, contentType: String): CoverImage {
    if (detectContentType(content) != contentType) invalidImage(contentType)
    try {
        val image = upright(decode(content, contentType), exifOrientation(content, contentType))
        return CoverImage(
            content = encodeJpeg(image),
            contentType = "image/jpeg",
            width = image.width,
            height = image.height,
            dominantColors = dominantColors(image),
        )
    } catch (e: CatalogException) {
        throw e
    } catch (_: Exception) {
        // The decoders throw many types of exceptions for a damaged file, not only IOException.
        invalidImage(contentType)
    }
}

private fun decode(content: ByteArray, contentType: String): BufferedImage {
    if (contentType == "image/webp") checkWebpFrames(content)
    val reader = ImageIO.getImageReadersByMIMEType(contentType).next()
    try {
        return MemoryCacheImageInputStream(ByteArrayInputStream(content)).use { input ->
            reader.setInput(input, true, true)
            val width = reader.getWidth(0)
            val height = reader.getHeight(0)
            checkSize(width, height)
            if (contentType == "image/jpeg") checkScans(content, width * height)
            if (maxOf(width, height) > minOf(width, height).toLong() * BookLimits.COVER_MAX_SIDE_RATIO) {
                val ratio = BookLimits.COVER_MAX_SIDE_RATIO
                invalid("One side of the cover is more than $ratio times as long as the other side.", Refusal(RefusalReason.COVER_TOO_NARROW, max = ratio))
            }
            // Skips pixels of a large image, so that the decoded image needs less memory.
            val step = maxOf(1, maxOf(width, height) / MAX_COVER_SIDE)
            reader.read(0, reader.defaultReadParam.apply { setSourceSubsampling(step, step, 0, 0) })
        }
    } finally {
        reader.dispose()
    }
}

private fun checkScans(content: ByteArray, pixels: Int) {
    val scans = countJpegScans(content)
    if (scans > MAX_JPEG_SCANS || scans.toLong() * pixels > MAX_SCANNED_PIXELS) {
        invalid("The cover has too many JPEG scans. Save the image again with another program.", RefusalReason.COVER_TOO_MANY_SCANS)
    }
}

private fun checkWebpFrames(content: ByteArray) {
    val frames = webpFrameSizes(content)
    if (frames.size > 1) invalid("The cover is an animation. Use an image without animation.", RefusalReason.COVER_ANIMATED)
    // A damaged file can have a small canvas with a very large frame.
    for ((width, height) in frames) checkSize(width, height)
}

private fun checkSize(width: Int, height: Int) {
    if (width.toLong() * height > BookLimits.COVER_MAX_PIXELS) {
        val megapixels = BookLimits.COVER_MAX_PIXELS / 1_000_000
        invalid("The cover has more than $megapixels megapixels.", Refusal(RefusalReason.COVER_TOO_MANY_PIXELS, max = megapixels))
    }
}

private fun invalidImage(contentType: String): Nothing =
    invalid("The file isn't a valid image of the type $contentType.", RefusalReason.COVER_NOT_READABLE)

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
    val scale = minOf(1.0, MAX_COVER_SIDE / maxOf(w, h))
    transform.preConcatenate(AffineTransform.getScaleInstance(scale, scale))
    val result = BufferedImage(
        maxOf(1, ((if (isTurned) h else w) * scale).roundToInt()),
        maxOf(1, ((if (isTurned) w else h) * scale).roundToInt()),
        BufferedImage.TYPE_3BYTE_BGR,
    )
    val graphics = result.createGraphics()
    try {
        graphics.color = Color.WHITE
        graphics.fillRect(0, 0, result.width, result.height)
        graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR)
        graphics.drawImage(image, transform, null)
    } finally {
        graphics.dispose()
    }
    return result
}

internal data class ImageSize(val width: Int, val height: Int)

/** The size of a cover after [shrinkCover]. */
internal fun shrunkSize(width: Int, height: Int, maxSide: Int): ImageSize {
    val scale = minOf(1.0, maxSide.toDouble() / maxOf(width, height))
    return ImageSize(maxOf(1, (width * scale).roundToInt()), maxOf(1, (height * scale).roundToInt()))
}

/** Makes a stored cover smaller, so that its longest side has at most [maxSide] pixels. */
internal fun shrinkCover(content: ByteArray, maxSide: Int): ByteArray {
    var image = decode(content, "image/jpeg")
    val target = shrunkSize(image.width, image.height, maxSide)
    // The interpolation reads only 4 pixels for each new pixel, so one large step loses details.
    while (maxOf(image.width, image.height) > 2 * maxSide) {
        image = resized(image, ImageSize((image.width + 1) / 2, (image.height + 1) / 2))
    }
    return encodeJpeg(resized(image, target))
}

private fun resized(image: BufferedImage, size: ImageSize): BufferedImage {
    val result = BufferedImage(size.width, size.height, BufferedImage.TYPE_3BYTE_BGR)
    val graphics = result.createGraphics()
    try {
        graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR)
        graphics.drawImage(image, 0, 0, size.width, size.height, null)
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
