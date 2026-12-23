package io.github.mr3zee.artlibrary.federation.remote

import java.lang.Character.UnicodeScript

/**
 * Cleans a line of text that a friend sees or that comes from another instance, for example a name. Call it before the service stores, sends, or
 * shows the text.
 *
 * The user reads a name before the agreement. So it must not have characters that nobody sees or that change the direction of the text
 * around them: they can make a name look like another one, or hide a part of the address next to it. The two joiners and the emoji selector
 * stay only where they change the form of the characters next to them.
 *
 * @return an empty text when nothing visible is left
 */
internal fun cleanName(text: String): String =
    clean(text) { if (Character.isWhitespace(it) || Character.isSpaceChar(it)) ' ' else null }.trim().replace(SPACES, " ")

/** The same for a text with several lines. It keeps the line breaks, and at most one empty line between two lines. */
internal fun cleanLines(text: String): String = clean(text.replace("\r\n", "\n")) { char ->
    when {
        char in LINE_BREAKS -> '\n'
        Character.isWhitespace(char) || Character.isSpaceChar(char) -> ' '
        else -> null
    }
}.trim().withoutLongGaps()

/** Not a regular expression: a group in a loop needs a stack frame for each line, and the text can have thousands. */
private fun String.withoutLongGaps(): String = buildString(length) {
    var emptyLines = 0
    for ((index, line) in this@withoutLongGaps.split('\n').withIndex()) {
        emptyLines = if (line.isBlank()) emptyLines + 1 else 0
        if (emptyLines > 1) continue
        if (index > 0) append('\n')
        append(line.trimEnd(' '))
    }
}

/** The name of a user of this instance, as the friends see it. A name without a visible character becomes the user name. */
internal fun shownName(displayName: String, userName: String): String = cleanName(displayName).ifEmpty { userName }

private val SPACES = Regex(" {2,}")
private val LINE_BREAKS = setOf('\n'.code, '\r'.code, 0x0B, 0x0C, 0x85, 0x2028, 0x2029)

/** @param space returns the replacement of a white space, or `null` for all other characters */
private fun clean(text: String, space: (Int) -> Char?): String = buildString(text.length) {
    val chars = text.codePoints().toArray()
    // The last two characters in the result.
    var beforeLast = NONE
    var last = NONE
    chars.forEachIndexed { index, char ->
        val replacement = space(char)?.code
        val cleaned = replacement ?: char
        val next = chars.getOrElse(index + 1) { NONE }
        val isKept = when (char) {
            ZWNJ -> joinsArabic(last, next) || last in VIRAMAS && isLetterOf(next, UnicodeScript.of(last))
            ZWJ -> last in VIRAMAS || last == BENGALI_RA && next == BENGALI_VIRAMA || endsEmoji(beforeLast, last) && isPictograph(next)
            EMOJI_SELECTOR -> isPictograph(last) || next == KEYCAP && Character.isEmoji(last)
            else -> replacement != null || !isUnsafe(char)
        }
        if (isKept) {
            appendCodePoint(cleaned)
            beforeLast = last
            last = cleaned
        }
    }
}

private const val NONE = -1
private const val ZWNJ = 0x200C
private const val ZWJ = 0x200D
private const val EMOJI_SELECTOR = 0xFE0F
private const val KEYCAP = 0x20E3
private const val BENGALI_RA = 0x09B0
private const val BENGALI_VIRAMA = 0x09CD

/** The characters of the Indic scripts that join two consonants. A joiner after them selects the form. */
private val VIRAMAS = setOf(0x094D, BENGALI_VIRAMA, 0x0A4D, 0x0ACD, 0x0B4D, 0x0BCD, 0x0C4D, 0x0CCD, 0x0D4D, 0x0DCA)

private fun isPictograph(char: Int) = char != NONE && Character.isExtendedPictographic(char)

private fun endsEmoji(beforeLast: Int, last: Int) =
    isPictograph(last) || isPictograph(beforeLast) && (last == EMOJI_SELECTOR || Character.isEmojiModifier(last))

private fun isLetterOf(char: Int, script: UnicodeScript) = char != NONE && Character.isLetter(char) && UnicodeScript.of(char) == script

/** Between two letters that would join, as in Persian. After a letter that never joins the next one, nobody sees the joiner. */
private fun joinsArabic(last: Int, next: Int) = isLetterOf(last, UnicodeScript.ARABIC) && isLetterOf(next, UnicodeScript.ARABIC) &&
    NOT_DUAL_JOINING.none { last in it } && next !in NOT_JOINING

private val NOT_JOINING = setOf(0x0621, 0x0674, 0x08AD)

/** The Arabic letters with another `Joining_Type` than `Dual_Joining`. */
private val NOT_DUAL_JOINING = listOf(
    0x0621..0x0625, 0x0627..0x0627, 0x0629..0x0629, 0x062F..0x0632, 0x0648..0x0648, 0x0671..0x0677, 0x0688..0x0699, 0x06C0..0x06C0,
    0x06C3..0x06CB, 0x06CD..0x06CD, 0x06CF..0x06CF, 0x06D2..0x06D5, 0x06EE..0x06EF, 0x0759..0x075B, 0x076B..0x076C, 0x0771..0x0771,
    0x0773..0x0774, 0x0778..0x0779, 0x0870..0x0885, 0x0887..0x0888, 0x088E..0x088E, 0x08AA..0x08AE, 0x08B1..0x08B2, 0x08B9..0x08B9,
)

/** Control characters, characters that change the direction of the text, and characters without a visible form. */
private fun isUnsafe(char: Int): Boolean = when (Character.getType(char).toByte()) {
    // FORMAT has the marks for the direction, the zero-width characters, and the tags.
    Character.CONTROL, Character.FORMAT, Character.SURROGATE, Character.PRIVATE_USE, Character.UNASSIGNED -> true
    else -> INVISIBLE.any { char in it }
}

/** The characters of `Default_Ignorable_Code_Point` in Unicode with another category, and the empty Braille pattern. */
private val INVISIBLE = listOf(
    0x034F..0x034F, 0x115F..0x1160, 0x17B4..0x17B5, 0x180B..0x180F, 0x2800..0x2800, 0x3164..0x3164, 0xFE00..0xFE0F, 0xFFA0..0xFFA0,
    0xE0100..0xE01EF,
)
