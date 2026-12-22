package io.github.mr3zee.artlibrary.domain

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs

class CatalogTextTest {
    private fun isbn(text: String): CatalogText.Isbn = assertIs<CatalogText.Isbn>(readCatalogText(text), text)

    private fun wrong(text: String): IsbnError = assertIs<CatalogText.WrongIsbn>(readCatalogText(text), text).error

    @Test
    fun findsAnIsbn() {
        for (text in listOf("9780441172719", " 978-0-441-17271-9 ", "ISBN 9780441172719", "isbn: 978 0441172719", "ISBN-13: 9780441172719", "9780441172719,", "9780441172719.", "9780441172719 ;", "978\u00A00441172719", "\u200B9780441172719")) {
            assertEquals("9780441172719", isbn(text).isbn.value, text)
            assertEquals(false, isbn(text).isConverted, text)
        }
    }

    @Test
    fun convertsAnIsbn10() {
        for (text in listOf("0441172717", "0-441-17271-7", "ISBN-10: 0441172717", "ISBN0441172717")) {
            assertEquals("9780441172719", isbn(text).isbn.value, text)
            assertEquals(true, isbn(text).isConverted, text)
        }
        assertEquals(true, isbn("0-8044-2957-X").isConverted)
    }

    @Test
    fun givesTheReasonForAWrongIsbn() {
        assertEquals(IsbnError.WRONG_CHECK_DIGIT, wrong("9780441172718"))
        assertEquals(IsbnError.WRONG_CHECK_DIGIT, wrong("0441172718"))
        assertEquals(IsbnError.WRONG_CHARACTER, wrong("978O441172719"))
        assertEquals(IsbnError.WRONG_PREFIX, wrong("1230441172719"))
        assertEquals(IsbnError.WRONG_LENGTH, wrong("978044117"))
        assertEquals(IsbnError.WRONG_LENGTH, wrong("97804411727199"))
        assertEquals(IsbnError.WRONG_LENGTH, wrong("ISBN 978"))
        assertEquals(IsbnError.WRONG_LENGTH, wrong("9780441172"))
    }

    @Test
    fun allOtherTextsAreASearch() {
        val texts = listOf("1984", "2666", "451", "1914-1918", "Dune", "ISBN", "isbn history", "11/22/63", "Catch-22", "The 39 Steps", "X")
        for (text in texts) assertEquals(CatalogText.Search(text), readCatalogText(text))
        assertEquals(CatalogText.Search("le guin"), readCatalogText("  le guin "))
    }

    @Test
    fun splitsAListOfIsbns() {
        assertEquals(listOf("9780441172719", "0441172717", "x"), readIsbnLines("9780441172719, 0441172717; x"))
        assertEquals(listOf("9780441172719", "Dune, Frank Herbert"), readIsbnLines("9780441172719,\r\n\n Dune, Frank Herbert"))
        assertEquals(emptyList(), readIsbnLines(" \n"))
    }

    @Test
    fun aBlankTextIsNothing() {
        assertEquals(CatalogText.Blank, readCatalogText(" \n"))
    }

    @Test
    fun rejectsATextThatIsTooLong() {
        assertIs<CatalogText.WrongSearch>(readCatalogText("a".repeat(BookLimits.SEARCH_QUERY_MAX_LENGTH + 1)))
        assertIs<CatalogText.WrongSearch>(readCatalogText("two\nlines"))
    }
}
