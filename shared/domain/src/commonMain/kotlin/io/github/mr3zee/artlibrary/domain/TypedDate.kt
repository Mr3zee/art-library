package io.github.mr3zee.artlibrary.domain

private val monthNames = listOf(
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
)

private val SPACE_AROUND_SEPARATOR = Regex("\\s*([-/.])\\s*")
private val YEAR_FIRST = Regex("([0-9]{4})(?:([-/.])([0-9]{1,2})(?:\\2([0-9]{1,2}))?)?")
private val MONTH_YEAR = Regex("([0-9]{1,2})[-/.]([0-9]{4})")
private val YEAR_LAST = Regex("([0-9]{1,2})([-/.])([0-9]{1,2})\\2([0-9]{4})")
private val WORD_SEPARATOR = Regex("[\\s,./-]+")
private val YEAR_WORD = Regex("[0-9]{4}")
private val DAY_WORD = Regex("([0-9]{1,2})(?:st|nd|rd|th)?")

private val WRONG_FORMAT =
    Validation.Invalid(ValidationError.WRONG_FORMAT, "Write a date like 2015, March 2015, or 14 March 2015.")

/**
 * Reads a date as a person types it. The year always has 4 digits. The rules don't depend on the language of the device:
 *
 * - `2015`, `2015-03`, `2015-03-14`: year first, with `-`, `/`, or `.`, and with or without leading zeros.
 * - `3/2015`, `03.2015`: month and year.
 * - `14.03.2015`: with dots, the day is always first.
 * - `14/3/2015`, `3/14/2015`: with `/` or `-`, the number above 12 is the day. When both numbers can be the month, the
 *   date has two meanings, and the result is an error.
 * - `March 2015`, `14 Mar 2015`, `14th of March 2015`, `March 14th, 2015`: an English month name with 3 or more letters, in any order.
 */
fun parseTypedDate(text: String): Validation<PartialDate> {
    val clean = text.withPlainSpaces().trim().lowercase().replace('\u2013', '-').replace(SPACE_AROUND_SEPARATOR, "$1")
    if (clean.isEmpty()) return Validation.Invalid(ValidationError.TOO_SHORT, "Write a date.")

    YEAR_FIRST.matchEntire(clean)?.let { match ->
        val (year, _, month, day) = match.destructured
        return PartialDate.of(year.toInt(), month.toIntOrNull(), day.toIntOrNull())
    }
    MONTH_YEAR.matchEntire(clean)?.let { match ->
        val (month, year) = match.destructured
        return PartialDate.of(year.toInt(), month.toInt())
    }
    YEAR_LAST.matchEntire(clean)?.let { match ->
        val (first, separator, second, year) = match.destructured
        return parseYearLast(first.toInt(), separator, second.toInt(), year.toInt())
    }
    return parseWords(clean.split(WORD_SEPARATOR).filter { it.isNotEmpty() && it != "of" })
}

private fun parseYearLast(first: Int, separator: String, second: Int, year: Int): Validation<PartialDate> = when {
    separator == "." || first > 12 || first == second || first == 0 || second == 0 -> PartialDate.of(year, month = second, day = first)
    second > 12 -> PartialDate.of(year, month = first, day = second)
    else -> Validation.Invalid(
        ValidationError.WRONG_FORMAT,
        "This date has two meanings. Write the month as a word, for example $first ${monthNames[second - 1]} $year.",
    )
}

private fun parseWords(words: List<String>): Validation<PartialDate> {
    val month = words.singleOrNull { monthOf(it) != null } ?: return WRONG_FORMAT
    val year = words.singleOrNull { YEAR_WORD.matches(it) } ?: return WRONG_FORMAT
    val rest = words - month - year
    if (rest.size > 1) return WRONG_FORMAT
    val day = rest.singleOrNull()?.let { word ->
        DAY_WORD.matchEntire(word)?.groupValues?.get(1)?.toInt() ?: return WRONG_FORMAT
    }
    return PartialDate.of(year.toInt(), monthOf(month), day)
}

private fun monthOf(word: String): Int? {
    if (word.length < 3) return null
    if (word == "sept") return 9
    val index = monthNames.indexOfFirst { it.lowercase().startsWith(word) }
    return if (index < 0) null else index + 1
}

/** Returns the date in words: `2015`, `March 2015`, or `14 March 2015`. */
fun PartialDate.toWords(): String =
    listOfNotNull(day?.toString(), month?.let { monthNames[it - 1] }, year.toString()).joinToString(" ")
