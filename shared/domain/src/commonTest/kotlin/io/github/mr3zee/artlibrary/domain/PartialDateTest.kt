package io.github.mr3zee.artlibrary.domain

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals

class PartialDateTest {
    private fun date(text: String) = checkNotNull(PartialDate.parse(text).valueOrNull()) { text }

    @Test
    fun keepsPrecision() {
        for (text in listOf("2015", "2015-03", "2015-03-14", "0001-01-01", "2024-02-29", "2000-02-29", "9999-12-31")) {
            assertEquals(text, date(text).toString())
        }
        assertValid(date("2015-03"), PartialDate.of(2015, 3))
        assertNotEquals(date("2015"), date("2015-01"))
    }

    @Test
    fun rejectsWrongFormat() {
        for (text in listOf("", "15", "2015-3", "2015-03-1", "2015-03-14T00:00", " 2015", "2015-", "14.03.2015", "-2015")) {
            assertInvalid(ValidationError.WRONG_FORMAT, PartialDate.parse(text))
        }
    }

    @Test
    fun rejectsDatesThatDoNotExist() {
        for (text in listOf("0000", "2015-00", "2015-13", "2015-03-00", "2015-04-31", "2015-02-29", "1900-02-29")) {
            assertInvalid(ValidationError.OUT_OF_RANGE, PartialDate.parse(text))
        }
        assertInvalid(ValidationError.OUT_OF_RANGE, PartialDate.of(2015, day = 1))
    }

    @Test
    fun hasTheOrderOfTheTexts() {
        val texts = listOf("0999", "2014-12-31", "2015", "2015-01", "2015-01-01", "2015-01-02", "2015-02", "2016")
        assertEquals(texts, texts.reversed().map(::date).sorted().map { it.toString() })
        assertEquals(texts, texts.reversed().sorted())
    }

    @Test
    fun aMissingDateIsTheOldest() {
        val dates = listOf("2020-01-02", "2020-01", "2020", "0001", null).map { text -> text?.let { PartialDate.parse(it).valueOrNull() } }
        assertEquals(dates, dates.reversed().sortedWith(newestDateFirst))
    }
}
