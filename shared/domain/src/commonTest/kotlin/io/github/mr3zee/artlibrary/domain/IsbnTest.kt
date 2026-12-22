package io.github.mr3zee.artlibrary.domain

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs

class IsbnTest {
    private fun assertValid(expected: String, text: String) {
        assertEquals(expected, assertIs<IsbnParseResult.Valid>(Isbn13.parse(text), text).isbn.value)
    }

    private fun assertInvalid(expected: IsbnError, text: String) {
        assertEquals(expected, assertIs<IsbnParseResult.Invalid>(Isbn13.parse(text), text).error)
    }

    @Test
    fun acceptsIsbn13() {
        assertValid("9780140328721", "9780140328721")
        assertValid("9780306406157", "9780306406157")
        assertValid("9791034731213", "9791034731213")
    }

    @Test
    fun acceptsIsbn13WithCheckDigitZero() {
        assertValid("9780000000040", "9780000000040")
    }

    @Test
    fun convertsIsbn10() {
        assertValid("9780140328721", "0140328726")
        assertValid("9780306406157", "0306406152")
    }

    @Test
    fun derivesIsbn10() {
        fun isbn10(text: String) = assertIs<IsbnParseResult.Valid>(Isbn13.parse(text)).isbn.toIsbn10()

        assertEquals("0140328726", isbn10("9780140328721"))
        assertEquals("080442957X", isbn10("9780804429573"))
        assertEquals(null, isbn10("9791034731213"))
    }

    @Test
    fun acceptsIsbn10WithCheckDigitX() {
        assertValid("9780804429573", "080442957X")
        assertValid("9780804429573", "080442957x")
    }

    @Test
    fun ignoresHyphensAndSpaces() {
        assertValid("9780306406157", "978-0-306-40615-7")
        assertValid("9780306406157", " 978 0 306 40615 7\n")
        assertValid("9780306406157", "978\u20130\u2013306\u201340615\u20137")
        assertValid("9780306406157", "0-306-40615-2")
    }

    @Test
    fun rejectsWrongCheckDigit() {
        for (last in "012345689") assertInvalid(IsbnError.WRONG_CHECK_DIGIT, "978030640615$last")
        for (last in "013456789X") assertInvalid(IsbnError.WRONG_CHECK_DIGIT, "030640615$last")
    }

    @Test
    fun rejectsSwappedDigits() {
        assertInvalid(IsbnError.WRONG_CHECK_DIGIT, "0304606152")
    }

    @Test
    fun rejectsWrongLength() {
        assertInvalid(IsbnError.EMPTY, "")
        assertInvalid(IsbnError.EMPTY, " - ")
        assertInvalid(IsbnError.WRONG_LENGTH, "978030640615")
        assertInvalid(IsbnError.WRONG_LENGTH, "97803064061577")
    }

    @Test
    fun rejectsWrongCharacters() {
        assertInvalid(IsbnError.WRONG_CHARACTER, "97803064O6157")
        assertInvalid(IsbnError.WRONG_CHARACTER, "978030640615X")
        assertInvalid(IsbnError.WRONG_CHARACTER, "03064X6152")
        assertInvalid(IsbnError.WRONG_CHARACTER, "\u0660306406152")
    }

    @Test
    fun rejectsWrongPrefix() {
        assertInvalid(IsbnError.WRONG_PREFIX, "4006381333931")
    }
}
