package io.github.mr3zee.artlibrary.common.federation

/**
 * A message inside a message.
 *
 * @property memory the memory of an empty message with its place in a list. `LibraryAnswerMemoryTest` measures the parser.
 * @property inside the messages inside this one, by the number of their field
 */
private class Shape(val memory: Int, vararg val inside: Pair<Int, Shape>) {
    fun find(field: Int): Shape? = inside.firstOrNull { it.first == field }?.second
}

/** The memory of a value that isn't a message, without its text. */
private const val VALUE_MEMORY = 100

/** The bytes of the message and of each text on its way through the parser. A text with one letter outside Latin-1 needs the most: 7 times. */
private const val COPIES = 8L

/** `ReadSharedLibraryResponse` of `artlibrary.federation.v1`. */
private val LIBRARY_ANSWER = run {
    val value = Shape(330)
    val read = Shape(480)
    val edition = Shape(700, 1 to value, 13 to value)
    val gameCopy = Shape(330, 4 to value)
    val copy = Shape(330, 2 to gameCopy)
    val season = Shape(330, 3 to value)
    val item = Shape(
        660, 2 to edition, 3 to value, 5 to read, 6 to value, 11 to gameCopy, 12 to copy, 13 to season, 15 to value, 16 to value,
    )
    val library = Shape(420, 2 to value, 3 to value, 4 to value)
    Shape(1_000, 1 to Shape(420, 3 to library), 2 to Shape(420, 1 to item, 2 to Shape(420, 2 to read)))
}

/**
 * Returns the memory that a message of a library needs at most, with all objects that the parser makes, or `null` when the bytes aren't a message.
 *
 * An empty read has 2 bytes in the message and needs about 200 times more after the parser. So a small hostile answer can fill all memory. This
 * function runs before the parser and creates no object.
 */
internal fun memoryOfLibraryAnswer(message: ByteArray): Long? {
    val objects = ObjectCounter(message).count(0, message.size, LIBRARY_ANSWER)
    return if (objects < 0) null else COPIES * message.size + objects
}

private class ObjectCounter(private val bytes: ByteArray) {
    private var position = 0

    /** Returns the memory of the objects, or -1 for bytes that aren't a message. The shape limits the depth. */
    fun count(start: Int, end: Int, shape: Shape): Long {
        var memory = shape.memory.toLong()
        position = start
        while (position < end) {
            val tag = readNumber(end)
            if (tag < 0) return -1
            memory += VALUE_MEMORY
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
                        memory += inner
                    }
                    position = next
                }

                else -> return -1
            }
        }
        return if (position == end) memory else -1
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
