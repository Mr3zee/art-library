package io.github.mr3zee.artlibrary.domain

/** The meaning of a text that a user writes to find a book. */
sealed interface CatalogText {
    data object Blank : CatalogText

    /** @property isConverted the user wrote an ISBN-10 */
    data class Isbn(val isbn: Isbn13, val isConverted: Boolean) : CatalogText

    /** The text looks like an ISBN, but it isn't one. */
    data class WrongIsbn(val error: IsbnError) : CatalogText

    /** @property query the trimmed words of a title or an author */
    data class Search(val query: String) : CatalogText

    /** The text can't be a search. */
    data class WrongSearch(val problem: Validation.Invalid) : CatalogText
}

private val ISBN_WORD = Regex("^isbn(?:[-\\s]?1[03](?=[:\\s]))?[:\\s]*", RegexOption.IGNORE_CASE)

/**
 * Tells an ISBN from a title. A text is an ISBN when it starts with the word ISBN, when it has only digits and at
 * least 9 of them, or when it has the length of an ISBN and at most 2 wrong characters. So `1984` and `1914-1918` are
 * titles.
 */
fun readCatalogText(text: String): CatalogText {
    val trimmed = text.withPlainSpaces().trim()
    if (trimmed.isEmpty()) return CatalogText.Blank
    val number = trimmed.replace(ISBN_WORD, "").trimEnd(',', '.', ';', ' ')
    val hasIsbnWord = ISBN_WORD.containsMatchIn(trimmed) && number.any { it.isDigit() }
    if (hasIsbnWord || number.looksLikeIsbn()) return readIsbn(number)
    return when (val query = validateSearchQuery(trimmed)) {
        is Validation.Valid -> CatalogText.Search(query.value)
        is Validation.Invalid -> CatalogText.WrongSearch(query)
    }
}

private val LIST_SEPARATOR = Regex("[,;]")

/**
 * Splits a pasted list of ISBNs into its lines. A line with commas or semicolons is more than one line when one of its
 * parts is an ISBN. Blank lines disappear.
 */
fun readIsbnLines(text: String): List<String> = text.lines().flatMap { line ->
    val parts = line.split(LIST_SEPARATOR)
    if (parts.any { readCatalogText(it) is CatalogText.Isbn }) parts else listOf(line)
}.map { it.withPlainSpaces().trim() }.filter { it.isNotEmpty() }

private fun String.looksLikeIsbn(): Boolean {
    val characters = filter { it.isLetterOrDigit() }
    val digits = characters.count { it in '0'..'9' }
    // A title has other punctuation or more letters.
    if (any { !it.isLetterOrDigit() && !it.isWhitespace() && it != '-' && it !in '\u2010'..'\u2015' }) return false
    return when (characters.length) {
        10, 13 -> digits >= characters.length - 2
        else -> digits >= 9 && digits == characters.length
    }
}

private fun readIsbn(number: String): CatalogText = when (val result = Isbn13.parse(number)) {
    is IsbnParseResult.Valid ->
        CatalogText.Isbn(result.isbn, isConverted = number.count { it.isLetterOrDigit() } == 10)

    is IsbnParseResult.Invalid -> {
        val digits = number.filter { it.isLetterOrDigit() }
        // The first 10 digits of an ISBN-13 aren't a wrong ISBN-10. The user is still typing.
        val isUnfinished = digits.length == 10 && (digits.startsWith("978") || digits.startsWith("979"))
        CatalogText.WrongIsbn(if (isUnfinished) IsbnError.WRONG_LENGTH else result.error)
    }
}
