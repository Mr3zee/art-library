package io.github.mr3zee.artlibrary.domain

import kotlin.jvm.JvmInline

/** A valid ISBN-13: 13 digits without separators. */
@JvmInline
value class Isbn13 private constructor(val value: String) {
    override fun toString(): String = value

    /** Returns the ISBN-10 of the same book, or `null`: an ISBN-13 with the prefix 979 has no ISBN-10. */
    fun toIsbn10(): String? {
        if (!value.startsWith("978")) return null
        val body = value.substring(3, 12)
        return body + isbn10CheckDigit(body)
    }

    companion object {
        /**
         * Reads an ISBN-10 or an ISBN-13 from [text] and ignores hyphens and spaces.
         * An ISBN-10 becomes the ISBN-13 with the prefix 978.
         */
        fun parse(text: String): IsbnParseResult {
            val compact = text.filterNot { it.isIsbnSeparator() }.uppercase()
            return when (compact.length) {
                0 -> IsbnParseResult.Invalid(IsbnError.EMPTY)
                10 -> parseIsbn10(compact)
                13 -> parseIsbn13(compact)
                else -> IsbnParseResult.Invalid(IsbnError.WRONG_LENGTH)
            }
        }

        private fun parseIsbn10(compact: String): IsbnParseResult {
            val body = compact.dropLast(1)
            val check = compact.last()
            return when {
                !body.all { it in '0'..'9' } || !(check in '0'..'9' || check == 'X') ->
                    IsbnParseResult.Invalid(IsbnError.WRONG_CHARACTER)

                check != isbn10CheckDigit(body) -> IsbnParseResult.Invalid(IsbnError.WRONG_CHECK_DIGIT)
                else -> "978$body".let { IsbnParseResult.Valid(Isbn13(it + isbn13CheckDigit(it))) }
            }
        }

        private fun parseIsbn13(compact: String): IsbnParseResult = when {
            !compact.all { it in '0'..'9' } -> IsbnParseResult.Invalid(IsbnError.WRONG_CHARACTER)
            !compact.startsWith("978") && !compact.startsWith("979") ->
                IsbnParseResult.Invalid(IsbnError.WRONG_PREFIX)

            compact.last() != isbn13CheckDigit(compact.dropLast(1)) ->
                IsbnParseResult.Invalid(IsbnError.WRONG_CHECK_DIGIT)

            else -> IsbnParseResult.Valid(Isbn13(compact))
        }
    }
}

sealed interface IsbnParseResult {
    data class Valid(val isbn: Isbn13) : IsbnParseResult
    data class Invalid(val error: IsbnError) : IsbnParseResult
}

enum class IsbnError(val message: String) {
    EMPTY("Enter an ISBN."),
    WRONG_LENGTH("An ISBN has 10 or 13 characters."),
    WRONG_CHARACTER("An ISBN has only digits. The last character of an ISBN-10 can be X."),
    WRONG_PREFIX("An ISBN-13 starts with 978 or 979."),
    WRONG_CHECK_DIGIT("The check digit doesn't match. Check the number for a typing error."),
}

/** The message for a list of ISBNs: it also names the wrong [text]. */
fun IsbnError.messageFor(text: String): String = "\"${text.trim().take(40)}\": $message"

// Text from web pages often has typographic dashes (U+2010 to U+2015) in place of hyphens.
private fun Char.isIsbnSeparator(): Boolean = this == '-' || this in '\u2010'..'\u2015' || isWhitespace()

private fun isbn10CheckDigit(body: String): Char {
    val sum = body.foldIndexed(0) { index, sum, digit -> sum + (10 - index) * digit.digitToInt() }
    val check = (11 - sum % 11) % 11
    return if (check == 10) 'X' else check.digitToChar()
}

private fun isbn13CheckDigit(body: String): Char {
    val sum = body.foldIndexed(0) { index, sum, digit -> sum + (if (index % 2 == 0) 1 else 3) * digit.digitToInt() }
    return ((10 - sum % 10) % 10).digitToChar()
}
