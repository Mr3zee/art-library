package io.github.mr3zee.artlibrary.federation.remote

/**
 * Cleans a name from another instance. Call it before the service stores or shows the name.
 *
 * The user reads the name before the agreement. So it must not have characters that nobody sees or that change the direction of the text
 * around them: they can make a name look like another one, or hide a part of the address next to it.
 *
 * @return an empty text when nothing visible is left
 */
internal fun cleanName(text: String): String = buildString {
    text.codePoints().forEach { char ->
        when {
            Character.isWhitespace(char) || Character.isSpaceChar(char) -> append(' ')
            !isUnsafe(char) -> appendCodePoint(char)
        }
    }
}.trim().replace(SPACES, " ")

private val SPACES = Regex(" {2,}")

/** Control characters, characters that change the direction of the text, and characters without a visible form. */
internal fun isUnsafe(char: Int): Boolean = when (Character.getType(char).toByte()) {
    // FORMAT has the marks for the direction, the zero-width characters, and the tags.
    Character.CONTROL, Character.FORMAT, Character.SURROGATE, Character.PRIVATE_USE, Character.UNASSIGNED -> true
    else -> INVISIBLE.any { char in it }
}

/** The characters of `Default_Ignorable_Code_Point` in Unicode with another category, and the empty Braille pattern. */
private val INVISIBLE = listOf(
    0x034F..0x034F, 0x115F..0x1160, 0x17B4..0x17B5, 0x180B..0x180F, 0x2800..0x2800, 0x3164..0x3164, 0xFE00..0xFE0F, 0xFFA0..0xFFA0,
    0xE0100..0xE01EF,
)
