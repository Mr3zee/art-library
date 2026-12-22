package io.github.mr3zee.artlibrary.catalog.source

import io.github.mr3zee.artlibrary.catalog.core.searchWords
import kotlin.test.Test
import kotlin.test.assertEquals

/** The dates and the sizes are from records of Open Library. */
class SourceTextTest {
    @Test
    fun readsPublishDates() {
        val dates = mapOf(
            "1988" to "1988",
            "1975-09" to "1975-09",
            "2006-12-31" to "2006-12-31",
            "October 1, 1988" to "1988-10-01",
            "Nov 01, 2022" to "2022-11-01",
            "Sept. 1990" to "1990-09",
            "16 July 2015" to "2015-07-16",
            "June 1975" to "1975-06",
            "28/04/2017" to "2017",
            "11.03.2020" to "2020",
            "Mars 2021" to "2021",
            "c1995" to "1995",
            "[1999?]" to "1999",
            "February 30, 2001" to "2001",
            "2001-13-45" to "2001",
            "198-" to null,
            "19881" to null,
            "" to null,
        )
        assertEquals(dates, dates.mapValues { parsePublishDate(it.key)?.toString() })
    }

    @Test
    fun readsSizes() {
        val sizes = mapOf(
            "7.8 x 5.1 x 0.4 inches" to BookSize(198, 130, 10),
            "23 x 15,5 x 5 centimeters" to BookSize(230, 155, 50),
            "19 x 13 x  centimeters" to BookSize(190, 130, null),
            "200 x 130 millimeters" to BookSize(200, 130, null),
            // A landscape format.
            "8 x 10 x 1 inches" to BookSize(203, 254, 25),
            "1 x 5 x 8 inches" to BookSize(203, 127, 25),
            "900 x 5 x 1 inches" to BookSize(null, 127, 25),
            "8.5 inches" to null,
            "8 x 5" to null,
        )
        assertEquals(sizes, sizes.mapValues { parseSize(it.key) })
        assertEquals(listOf(240, 27, null, null), listOf("24.00 cm", "2.74 cm", "x cm", "24").map(::parseCentimeters))
    }

    @Test
    fun readsLanguages() {
        val languages = mapOf(
            "eng" to "en", "fre" to "fr", "fra" to "fr", "ger" to "de", "heb" to "he", "ast" to "ast",
            "en" to "en", "pt-BR" to "pt", "mul" to null, "und" to null, "e1" to null, "" to null,
        )
        assertEquals(languages, languages.mapValues { parseLanguage(it.key) })
    }

    @Test
    fun normalizesIsbns() {
        assertEquals(setOf("9780140328721"), parseIsbns(listOf("0-14-032872-6", "9780140328721", "x", "123")))
    }

    @Test
    fun removesSearchOperators() {
        assertEquals("title Jean Paul or not C", searchWords("title:Jean-Paul OR (NOT) \"C++\""))
        assertEquals("", searchWords("?!"))
    }
}
