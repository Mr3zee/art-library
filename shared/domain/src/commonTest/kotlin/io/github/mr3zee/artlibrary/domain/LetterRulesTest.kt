package io.github.mr3zee.artlibrary.domain

import kotlin.test.Test
import kotlin.test.assertEquals

class LetterRulesTest {
    private fun assertRefused(ids: List<String>, error: ValidationError, max: Int? = null) =
        assertEquals(Validation.Invalid(error, ValueName.LETTER_ID, max = max), validateLetterIds(ids))

    @Test
    fun acceptsTheIdOfEachKindOfLetter() {
        val ids = listOf("friends-exist", "lock-3f-SHA256.a", "password-link-2026-12-24T10:00:00.123Z", "instance-key-true-false", "a".repeat(100))
        assertEquals(ids, validateLetterIds(ids).valueOrNull())
        assertEquals(emptyList(), validateLetterIds(emptyList()).valueOrNull())
        assertEquals(100, validateLetterIds(List(100) { "letter-$it" }).valueOrNull()?.size)
    }

    @Test
    fun refusesOtherTexts() {
        for (id in listOf("", " ", "a b", "ann@a.example", "a/b", "a\n", "\u00e4")) assertRefused(listOf("fine", id), ValidationError.WRONG_FORMAT)
        assertRefused(listOf("a".repeat(101)), ValidationError.TOO_LONG, 100)
        val tooMany = Validation.Invalid(ValidationError.OUT_OF_RANGE, ValueName.LETTER_COUNT, 0, 100)
        assertEquals(tooMany, validateLetterIds(List(101) { "letter-$it" }))
    }
}
