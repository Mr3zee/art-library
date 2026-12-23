package io.github.mr3zee.artlibrary.common.federation

/** The memory of one value of a parsed message, without its text. A read with three values and its object needs about 400 bytes. */
private const val FIELD_BYTES = 100L

/** The messages inside a message, by the number of their field. */
private class Shape(vararg val inside: Pair<Int, Shape>) {
    fun find(field: Int): Shape? = inside.firstOrNull { it.first == field }?.second
}

/** `ReadSharedLibraryResponse` of `artlibrary.federation.v1`. */
private val LIBRARY_ANSWER = run {
    val value = Shape()
    val item = Shape(2 to Shape(1 to value, 13 to value), 3 to value, 5 to value)
    Shape(1 to Shape(2 to value, 3 to value, 4 to value), 2 to Shape(1 to item, 2 to Shape(2 to value)))
}

/**
 * Returns the memory that a message of a library needs with its parsed objects, or `null` when the bytes aren't a message.
 *
 * An empty read has 2 bytes in the message and needs a hundred times more after the parser. So a hostile answer of 64 MiB can fill all
 * memory. This function runs before the parser and creates no object.
 */
internal fun memoryOfLibraryAnswer(message: ByteArray): Long? {
    val fields = FieldCounter(message).count(0, message.size, LIBRARY_ANSWER)
    return if (fields < 0) null else message.size + fields * FIELD_BYTES
}

private class FieldCounter(private val bytes: ByteArray) {
    private var position = 0

    /** Returns -1 for bytes that aren't a message. The shape limits the depth. */
    fun count(start: Int, end: Int, shape: Shape): Long {
        var fields = 0L
        position = start
        while (position < end) {
            val tag = readNumber(end)
            if (tag < 0) return -1
            fields++
            when ((tag and 7).toInt()) {
                VARINT -> if (readNumber(end) == BROKEN) return -1
                FIXED_64 -> position += 8
                FIXED_32 -> position += 4
                LENGTH -> {
                    val length = readNumber(end)
                    if (length !in 0..(end - position).toLong()) return -1
                    val next = position + length.toInt()
                    val inside = shape.find((tag ushr 3).coerceAtMost(Int.MAX_VALUE.toLong()).toInt())
                    if (inside != null) {
                        val inner = count(position, next, inside)
                        if (inner < 0) return -1
                        fields += inner
                    }
                    position = next
                }

                else -> return -1
            }
        }
        return if (position == end) fields else -1
    }

    /** Returns [BROKEN] for a number without an end. A number above 63 bits is negative, and no other number is [BROKEN]. */
    private fun readNumber(end: Int): Long {
        var value = 0L
        for (shift in 0 until 70 step 7) {
            if (position >= end) return BROKEN
            val byte = bytes[position++].toInt()
            if (shift < 63) value = value or ((byte and 0x7F).toLong() shl shift)
            if (byte >= 0) return value
        }
        return BROKEN
    }

    private companion object {
        const val VARINT = 0
        const val FIXED_64 = 1
        const val LENGTH = 2
        const val FIXED_32 = 5
        const val BROKEN = Long.MIN_VALUE
    }
}
