package io.github.mr3zee.artlibrary.domain

/**
 * Changes a title or the words of a search to the form in which the catalog compares them: without case, accents, and punctuation, and with
 * one space between two words. So `amelie` finds `Amélie`, and `Елка` finds `Ёлка`.
 *
 * A text with only punctuation stays as it is, because it can be a title.
 */
fun searchText(text: String): String {
    val letters = decomposed(text.lowercase()).filter { it !in ACCENT_MARKS }.map { LETTERS[it] ?: it.toString() }.joinToString("")
    val words = letters.map { if (it.isPartOfWord()) it else ' ' }.joinToString("").split(' ').filter { it.isNotEmpty() }
    return words.joinToString(" ").ifEmpty { text.trim().lowercase() }
}

/** The title without case, accents, punctuation, and an English article at its start. */
fun sortTitle(title: String): String = titleSortKey(searchText(title))

/** Splits each letter with an accent into the letter and the accent, and replaces a variant of a letter by the letter (Unicode NFKD). */
internal expect fun decomposed(text: String): String

/** The accents of Latin, Greek, and Cyrillic letters. The marks of other scripts are parts of a word. */
private val ACCENT_MARKS = '\u0300'..'\u036f'

/** The letters that Unicode doesn't split, and the last form of the sigma. */
private val LETTERS = mapOf(
    'ß' to "ss", 'æ' to "ae", 'œ' to "oe", 'ø' to "o", 'ł' to "l", 'đ' to "d", 'ð' to "d", 'þ' to "th", 'ı' to "i", 'ħ' to "h", 'ŧ' to "t", 'ς' to "σ",
)

private fun Char.isPartOfWord() = isLetterOrDigit() || category in WORD_MARKS

/** A surrogate is a part of a rare letter or of an emoji. */
private val WORD_MARKS = setOf(CharCategory.NON_SPACING_MARK, CharCategory.COMBINING_SPACING_MARK, CharCategory.SURROGATE)
