package io.github.mr3zee.artlibrary.domain

/**
 * A year, a month, or a day in the Gregorian calendar, from the year 1 to the year 9999.
 *
 * The order is by year, month, and day. A date without a month or a day is before all dates in the same
 * year or month: `2015` < `2015-01` < `2015-01-01`. The texts have the same order when they are compared
 * by their bytes.
 *
 * @property day `null` when [month] is `null`
 */
class PartialDate private constructor(val year: Int, val month: Int?, val day: Int?) : Comparable<PartialDate> {
    override fun compareTo(other: PartialDate): Int =
        compareValuesBy(this, other, PartialDate::year, PartialDate::month, PartialDate::day)

    override fun equals(other: Any?): Boolean =
        other is PartialDate && year == other.year && month == other.month && day == other.day

    override fun hashCode(): Int = (year * 13 + (month ?: 0)) * 32 + (day ?: 0)

    /** Returns the ISO 8601 text: `2015`, `2015-03`, or `2015-03-14`. */
    override fun toString(): String = listOfNotNull(
        year.toString().padStart(4, '0'),
        month?.toString()?.padStart(2, '0'),
        day?.toString()?.padStart(2, '0'),
    ).joinToString("-")

    companion object {
        private val FORMAT = Regex("([0-9]{4})(?:-([0-9]{2})(?:-([0-9]{2}))?)?")

        fun of(year: Int, month: Int? = null, day: Int? = null): Validation<PartialDate> {
            val valid = year in 1..9999 &&
                (month == null || month in 1..12) &&
                (day == null || month != null && day in 1..daysInMonth(year, month))
            return if (valid) Validation.Valid(PartialDate(year, month, day))
            else Validation.Invalid(ValidationError.OUT_OF_RANGE, "This date doesn't exist.")
        }

        /** Reads the text form of [toString]. Doesn't trim the text. */
        fun parse(text: String): Validation<PartialDate> {
            val match = FORMAT.matchEntire(text) ?: return Validation.Invalid(
                ValidationError.WRONG_FORMAT,
                "A date has the form 2015, 2015-03, or 2015-03-14.",
            )
            val (year, month, day) = match.destructured
            return of(year.toInt(), month.toIntOrNull(), day.toIntOrNull())
        }

        private fun daysInMonth(year: Int, month: Int): Int = when (month) {
            2 -> if (year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)) 29 else 28
            4, 6, 9, 11 -> 30
            else -> 31
        }
    }
}

/** The order of reads by their dates: the newest date first, and a read without a date after all others (P-085). */
val newestDateFirst: Comparator<PartialDate?> = nullsLast(reverseOrder())
