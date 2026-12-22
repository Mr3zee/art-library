package io.github.mr3zee.artlibrary.catalog.cover

import java.nio.BufferUnderflowException
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Returns the content type for the first bytes of an image, or `null` for an unsupported format. */
internal fun detectContentType(content: ByteArray): String? = when {
    content.hasText(0, "\u00ff\u00d8\u00ff") -> "image/jpeg"
    content.hasText(0, "\u0089PNG\r\n\u001a\n") -> "image/png"
    content.hasText(0, "RIFF") && content.hasText(8, "WEBP") -> "image/webp"
    else -> null
}

/** A part of an image file. [end] is after the last byte. */
private class Chunk(val type: String, val start: Int, val end: Int)

/** Returns the width and the height of each frame of a WebP file. */
internal fun webpFrameSizes(content: ByteArray): List<Pair<Int, Int>> = webpChunks(content).mapNotNull { chunk ->
    val data = ByteBuffer.wrap(content, chunk.start, chunk.end - chunk.start).slice().order(ByteOrder.LITTLE_ENDIAN)
    when {
        // The size comes after the frame tag (3 bytes) and the start code (3 bytes).
        chunk.type == "VP8 " && data.limit() >= 10 ->
            (data.getShort(6).toInt() and 0x3fff) to (data.getShort(8).toInt() and 0x3fff)
        // The size comes after the signature (1 byte).
        chunk.type == "VP8L" && data.limit() >= 5 ->
            data.getInt(1).let { (it and 0x3fff) + 1 to (it shr 14 and 0x3fff) + 1 }

        else -> null
    }
}.toList()

/** Returns the EXIF orientation from 1 to 8. It is 1 when the file has no valid orientation. */
internal fun exifOrientation(content: ByteArray, contentType: String): Int {
    val exif = when (contentType) {
        "image/jpeg" -> jpegSegments(content).find { it.type == "APP1" && content.hasText(it.start, EXIF_PREFIX) }
        "image/png" -> pngChunks(content).find { it.type == "eXIf" }
        "image/webp" -> webpChunks(content).find { it.type == "EXIF" }
        else -> null
    } ?: return 1
    // Some programs write the prefix of JPEG also in the other formats.
    val start = if (content.hasText(exif.start, EXIF_PREFIX)) exif.start + EXIF_PREFIX.length else exif.start
    if (start >= exif.end) return 1
    return try {
        tiffOrientation(ByteBuffer.wrap(content, start, exif.end - start).slice()) ?: 1
    } catch (_: IndexOutOfBoundsException) {
        1
    } catch (_: BufferUnderflowException) {
        1
    }
}

private const val EXIF_PREFIX = "Exif\u0000\u0000"
private const val ORIENTATION_TAG = 0x0112
private const val TIFF_ENTRY_BYTES = 12

/** EXIF data is a TIFF file. The orientation is in its first directory. */
private fun tiffOrientation(tiff: ByteBuffer): Int? {
    tiff.order(if (tiff.get(0) == 'I'.code.toByte()) ByteOrder.LITTLE_ENDIAN else ByteOrder.BIG_ENDIAN)
    val directory = tiff.getInt(4)
    val entries = tiff.getShort(directory).toInt() and 0xffff
    return (0 until entries).map { directory + 2 + it * TIFF_ENTRY_BYTES }
        .firstOrNull { (tiff.getShort(it).toInt() and 0xffff) == ORIENTATION_TAG }
        ?.let { tiff.getShort(it + 8).toInt() }
        ?.takeIf { it in 1..8 }
}

private fun jpegSegments(content: ByteArray): Sequence<Chunk> = sequence {
    val data = ByteBuffer.wrap(content)
    var position = 2
    while (position + 4 <= content.size && content[position] == 0xff.toByte()) {
        val marker = content[position + 1].toInt() and 0xff
        // 0xda starts the image data.
        if (marker == 0xda) break
        val end = position + 2 + (data.getShort(position + 2).toInt() and 0xffff)
        if (end > content.size) break
        yield(Chunk(if (marker == 0xe1) "APP1" else marker.toString(16), position + 4, maxOf(position + 4, end)))
        position = end
    }
}

private fun pngChunks(content: ByteArray): Sequence<Chunk> = sequence {
    val data = ByteBuffer.wrap(content)
    var position = 8L
    while (position + 8 <= content.size) {
        val start = position.toInt() + 8
        val length = data.getInt(position.toInt())
        if (length < 0 || start.toLong() + length > content.size) break
        yield(Chunk(content.text(position.toInt() + 4), start, start + length))
        // A checksum of 4 bytes follows the data.
        position = start.toLong() + length + 4
    }
}

/** Also returns the chunks inside animation frames. */
private fun webpChunks(content: ByteArray): Sequence<Chunk> = sequence {
    val data = ByteBuffer.wrap(content).order(ByteOrder.LITTLE_ENDIAN)
    var position = 12L
    while (position + 8 <= content.size) {
        val start = position.toInt() + 8
        val length = data.getInt(position.toInt() + 4).toLong() and 0xffffffffL
        val type = content.text(position.toInt())
        yield(Chunk(type, start, minOf(start + length, content.size.toLong()).toInt()))
        // The data of a frame is a header of 16 bytes and then chunks. A chunk has an even length.
        position = if (type == "ANMF") start + 16L else start + length + (length and 1)
    }
}

private fun ByteArray.text(offset: Int): String = String(this, offset, 4, Charsets.ISO_8859_1)

private fun ByteArray.hasText(offset: Int, text: String): Boolean =
    size >= offset + text.length && text.indices.all { this[offset + it] == text[it].code.toByte() }
