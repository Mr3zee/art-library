package io.github.mr3zee.artlibrary.domain

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

class TypedDateTest {
    /** Reads a text that means the same in each locale. */
    private fun parse(text: String): Validation<PartialDate> {
        val dayFirst = parseTypedDate(text, DateOrder.DAY_FIRST)
        assertEquals(dayFirst, parseTypedDate(text, DateOrder.MONTH_FIRST), text)
        return dayFirst
    }

    private fun read(text: String): String? = parse(text).valueOrNull()?.toString()

    private fun problem(text: String): Validation.Invalid = assertIs<Validation.Invalid>(parse(text), text)

    @Test
    fun readsTheYearFirst() {
        assertEquals("2015", read("2015"))
        assertEquals("2015", read("  2015 "))
        assertEquals("2015-03", read("2015-03"))
        assertEquals("2015-03", read("2015-3"))
        assertEquals("2015-03", read("2015/3"))
        assertEquals("2015-03-14", read("2015-03-14"))
        assertEquals("2015-03-04", read("2015.3.4"))
        assertEquals("2015-03-14", read("2015 – 03 – 14"))
    }

    @Test
    fun readsAMonthAndAYear() {
        for (text in listOf("3/2015", "03/2015", "03.2015", "3-2015", "3 / 2015")) assertEquals("2015-03", read(text), text)
    }

    @Test
    fun readsTheYearLast() {
        assertEquals("2015-03-14", read("14.03.2015"))
        assertEquals("2015-03-14", read("14. 3. 2015"))
        assertEquals("2015-03-04", read("4.3.2015"))
        assertEquals("2015-03-14", read("14/3/2015"))
        assertEquals("2015-03-14", read("3/14/2015"))
        assertEquals("2015-03-14", read("14-03-2015"))
        assertEquals("2015-05-05", read("5/5/2015"))
    }

    @Test
    fun readsADateWithTwoMeaningsInTheOrderOfTheLocale() {
        for (text in listOf("3/4/2015", "3-4-2015", "03/04/2015", " 3 / 4 / 2015 ")) {
            assertEquals("2015-04-03", parseTypedDate(text, DateOrder.DAY_FIRST).valueOrNull()?.toString(), text)
            assertEquals("2015-03-04", parseTypedDate(text, DateOrder.MONTH_FIRST).valueOrNull()?.toString(), text)
        }
        // 12 is still a month.
        assertEquals("2015-12-12", read("12/12/2015"))
        assertEquals("2015-12-11", parseTypedDate("11/12/2015", DateOrder.DAY_FIRST).valueOrNull()?.toString())
        assertEquals("2015-11-12", parseTypedDate("11/12/2015", DateOrder.MONTH_FIRST).valueOrNull()?.toString())
        for (text in listOf("0/5/2015", "5/0/2015", "0-5-2015", "13/13/2015", "3/4/0000")) assertEquals(ValidationError.OUT_OF_RANGE, problem(text).error, text)
    }

    @Test
    fun readsMonthNames() {
        for (text in listOf("March 2015", "mar 2015", "Mar. 2015", "MARCH, 2015", "2015 March")) {
            assertEquals("2015-03", read(text), text)
        }
        for (text in listOf("14 March 2015", "14th March 2015", "14th of March 2015", "14\u00A0March\u202F2015", "\uFEFF14 March 2015", "March 14, 2015", "Mar 14th 2015", "2015 march 14", "14-Mar-2015")) {
            assertEquals("2015-03-14", read(text), text)
        }
        assertEquals("2015-09", read("Sept 2015"))
        assertEquals("2015-05", read("May 2015"))
    }

    @Test
    fun rejectsDatesThatDontExist() {
        for (text in listOf("2015-13", "2015-02-29", "31.04.2015", "13/2015", "30 February 2016", "0000", "0 March 2015")) {
            assertEquals(ValidationError.OUT_OF_RANGE, problem(text).error, text)
        }
        assertEquals("2016-02-29", read("29 Feb 2016"))
    }

    @Test
    fun rejectsOtherTexts() {
        assertEquals(ValidationError.TOO_SHORT, problem(" ").error)
        val texts = listOf(
            "15", "03/15", "3/4/15", "14.03.15", "March", "March 15", "ma 2015", "summer 2015", "March April 2015",
            "14 15 March 2015", "2015 2016 March", "14x March 2015", "yesterday", "2015-03/14", "14.03-2015",
        )
        for (text in texts) assertEquals(ValidationError.WRONG_FORMAT, problem(text).error, text)
    }

    @Test
    fun writesTheDateInWords() {
        assertEquals("2015", parse("2015").valueOrNull()?.toWords())
        assertEquals("March 2015", parse("3/2015").valueOrNull()?.toWords())
        assertEquals("4 March 2015", parse("2015-03-04").valueOrNull()?.toWords())
        for (month in 1..12) {
            val date = assertIs<Validation.Valid<PartialDate>>(PartialDate.of(2015, month, 7)).value
            assertTrue(parse(date.toWords()) == Validation.Valid(date), date.toWords())
        }
    }
}
