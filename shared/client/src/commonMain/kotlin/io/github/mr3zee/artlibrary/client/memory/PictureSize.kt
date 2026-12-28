package io.github.mr3zee.artlibrary.client.memory

/** @property width in pixels, as [height] */
internal data class PictureSize(val width: Int, val height: Int)

/** Reads the size from the header of a PNG or a JPEG. `null`: another file, or a header that isn't complete. */
internal fun pictureSizeOf(content: ByteArray): PictureSize? {
    val size = when {
        content.startsWith(0x89, 0x50, 0x4E, 0x47) && content.size >= 24 -> PictureSize(content.number(16, 4), content.number(20, 4))
        content.startsWith(0xFF, 0xD8) -> jpegSize(content)
        else -> null
    }
    return size?.takeIf { it.width > 0 && it.height > 0 }
}

/** A JPEG is a row of segments. The one with the size has a marker from C0 to CF, without the three that have tables or settings. */
private fun jpegSize(content: ByteArray): PictureSize? {
    var position = 2
    while (position + 9 <= content.size && content.number(position, 1) == 0xFF) {
        val marker = content.number(position + 1, 1)
        if (marker in 0xC0..0xCF && marker !in setOf(0xC4, 0xC8, 0xCC)) {
            return PictureSize(width = content.number(position + 7, 2), height = content.number(position + 5, 2))
        }
        position += 2 + content.number(position + 2, 2)
    }
    return null
}

private fun ByteArray.startsWith(vararg bytes: Int) = size >= bytes.size && bytes.indices.all { number(it, 1) == bytes[it] }

private fun ByteArray.number(from: Int, count: Int): Int = (from until from + count).fold(0) { value, index -> (value shl 8) or (this[index].toInt() and 0xFF) }
