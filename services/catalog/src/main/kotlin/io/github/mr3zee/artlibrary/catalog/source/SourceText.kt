package io.github.mr3zee.artlibrary.catalog.source

import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import io.github.mr3zee.artlibrary.domain.ManualEditionLimits
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.valueOrNull
import java.util.Locale
import kotlin.math.roundToInt

// The sources have free text in many fields. A text that a function can't read counts as absent.

/** Returns the valid ISBNs as ISBN-13, without duplicates. */
internal fun parseIsbns(texts: List<String>): Set<String> =
    texts.mapNotNullTo(linkedSetOf()) { (Isbn13.parse(it) as? IsbnParseResult.Valid)?.isbn?.value }

private val YEAR = Regex("""(?<!\d)(?:1\d|20)\d{2}(?!\d)""")
private val MONTH_FIRST = Regex("""([A-Za-z]{3,})\.?(?: (\d{1,2}))?,? (\d{4})""")
private val DAY_FIRST = Regex("""(\d{1,2}) ([A-Za-z]{3,})\.?,? (\d{4})""")
private val MONTHS = listOf(
    "january", "february", "march", "april", "may", "june",
    "july", "august", "september", "october", "november", "december",
)

/**
 * Reads an ISO date, or an English date such as `October 1, 1988`, `1 Oct 1988`, or `June 1975`. Another text
 * gives only its year: in `03/04/2010`, the order of the day and the month isn't known.
 */
internal fun parsePublishDate(text: String): PartialDate? {
    PartialDate.parse(text).valueOrNull()?.let { return it }
    val english = MONTH_FIRST.matchEntire(text)?.destructured?.let { (month, day, year) -> Triple(year, month, day) }
        ?: DAY_FIRST.matchEntire(text)?.destructured?.let { (day, month, year) -> Triple(year, month, day) }
    if (english != null) {
        val (year, monthName, day) = english
        val month = MONTHS.indexOfFirst { it.startsWith(monthName.lowercase()) } + 1
        if (month > 0) PartialDate.of(year.toInt(), month, day.toIntOrNull()).valueOrNull()?.let { return it }
    }
    return YEAR.find(text)?.let { PartialDate.of(it.value.toInt()).valueOrNull() }
}

internal data class BookSize(val heightMm: Int?, val widthMm: Int?, val thicknessMm: Int?)

private val SIZE = Regex("""([\d.,]*)\s*x\s*([\d.,]*)\s*(?:x\s*([\d.,]*))?\s*(inches|centimeters|millimeters)""")

/** Reads a text such as `7.8 x 5.1 x 0.4 inches`: the height, the width, and the thickness. */
internal fun parseSize(text: String): BookSize? {
    val (first, second, third, unit) = SIZE.matchEntire(text.lowercase())?.destructured ?: return null
    val millimeters = when (unit) {
        "inches" -> 25.4
        "centimeters" -> 10.0
        else -> 1.0
    }
    val (height, width, thickness) = listOf(first, second, third).map { toMillimeters(it, millimeters) }
    // Some records have another order. The smallest side is always the thickness.
    if (height != null && width != null && thickness != null && thickness > minOf(height, width)) {
        val (small, middle, large) = listOf(height, width, thickness).sorted()
        return BookSize(heightMm = large, widthMm = middle, thicknessMm = small)
    }
    return BookSize(height, width, thickness)
}

/** Reads a text such as `24.00 cm`. */
internal fun parseCentimeters(text: String): Int? =
    if (text.endsWith("cm")) toMillimeters(text.removeSuffix("cm").trim(), 10.0) else null

private fun toMillimeters(number: String, factor: Double): Int? =
    number.replace(',', '.').toDoubleOrNull()?.times(factor)?.takeIf { it.isFinite() }?.roundToInt()
        ?.takeIf { it in ManualEditionLimits.SIZE_MM }

/** The MARC codes of Open Library that differ from ISO 639-2/T, which [Locale] knows. */
private val MARC_LANGUAGES = mapOf(
    "alb" to "sq", "arm" to "hy", "baq" to "eu", "bur" to "my", "chi" to "zh", "cze" to "cs", "dut" to "nl",
    "fre" to "fr", "geo" to "ka", "ger" to "de", "gre" to "el", "ice" to "is", "mac" to "mk", "mao" to "mi",
    "may" to "ms", "per" to "fa", "rum" to "ro", "slo" to "sk", "tib" to "bo", "wel" to "cy",
)

// JDK also lists the old codes iw, in, and ji.
private val ISO_LANGUAGES: Map<String, String> =
    (Locale.getISOLanguages().toSet() - setOf("iw", "in", "ji"))
        .associateBy { Locale.of(it).isO3Language }

/** Codes for more than one language, an unknown language, and no language. */
private val NO_LANGUAGE = setOf("mul", "und", "zxx", "mis")

/** Returns the code with 2 letters when the language has one. Accepts `eng`, `fre`, `en`, and `pt-BR`. */
internal fun parseLanguage(code: String): String? {
    val base = code.lowercase().substringBefore('-')
    return when {
        base in NO_LANGUAGE || !base.all { it in 'a'..'z' } -> null
        base.length == 2 -> base
        base.length == 3 -> MARC_LANGUAGES[base] ?: ISO_LANGUAGES[base] ?: base
        else -> null
    }
}

internal fun parsePageCount(count: Int?): Int? = count?.takeIf { it in ManualEditionLimits.PAGE_COUNT }
