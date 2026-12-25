package io.github.mr3zee.artlibrary.domain

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs

internal fun <T : Any> assertValid(expected: T, result: Validation<T>) =
    assertEquals(expected, assertIs<Validation.Valid<T>>(result, "$result").value)

internal fun assertInvalid(expected: ValidationError, result: Validation<*>) =
    assertEquals(expected, assertIs<Validation.Invalid>(result, "$result").error)

class RulesTest {
    @Test
    fun checksUserName() {
        assertValid("a-1", validateUserName("a-1"))
        assertValid("a".repeat(30), validateUserName("a".repeat(30)))
        assertInvalid(ValidationError.TOO_SHORT, validateUserName("ab"))
        assertInvalid(ValidationError.TOO_LONG, validateUserName("a".repeat(31)))
        for (name in listOf("Alex", "al ex", " alex", "alëx", "al.ex", "alex\n")) {
            assertInvalid(ValidationError.WRONG_CHARACTER, validateUserName(name))
        }
    }

    @Test
    fun trimsNames() {
        assertValid("Ann Lee", validateDisplayName("  Ann Lee\n"))
        assertValid("a".repeat(60), validateShelfName(" " + "a".repeat(60)))
        assertInvalid(ValidationError.TOO_SHORT, validateShelfName("  "))
        assertInvalid(ValidationError.TOO_LONG, validateDisplayName("a".repeat(61)))
        assertInvalid(ValidationError.TOO_LONG, validateCustomStatusName("a".repeat(31)))
        assertInvalid(ValidationError.WRONG_CHARACTER, validateShelfName("a\nb"))
    }

    @Test
    fun keepsSpacesOfPassword() {
        assertValid(" ".repeat(10), validatePassword(" ".repeat(10)))
        assertInvalid(ValidationError.TOO_SHORT, validatePassword("a".repeat(9)))
        assertInvalid(ValidationError.TOO_LONG, validatePassword("a".repeat(201)))
    }

    @Test
    fun checksReview() {
        assertValid("", validateReview(null))
        assertValid("", validateReview(" \n"))
        assertValid("a\nb", validateReview("a\nb\n"))
        assertValid("a".repeat(10_000), validateReview("a".repeat(10_000) + " "))
        assertInvalid(ValidationError.TOO_LONG, validateReview("a".repeat(10_001)))
        assertInvalid(ValidationError.WRONG_CHARACTER, validateReview("a\u0000b"))
    }

    @Test
    fun checksPrivateNotes() {
        assertValid("", validatePrivateNotes(null))
        assertValid("", validatePrivateNotes(" \n"))
        assertValid("a\n\tb", validatePrivateNotes(" a\n\tb\n"))
        assertValid("a".repeat(10_000), validatePrivateNotes("a".repeat(10_000) + " "))
        assertInvalid(ValidationError.TOO_LONG, validatePrivateNotes("a".repeat(10_001)))
        assertInvalid(ValidationError.WRONG_CHARACTER, validatePrivateNotes("a\u0000b"))
    }

    @Test
    fun limitsIndexToTheEndOfTheList() {
        assertValid(0, validateIndex(0, size = 0))
        assertValid(2, validateIndex(2, size = 2))
        assertValid(2, validateIndex(Int.MAX_VALUE, size = 2))
        assertInvalid(ValidationError.OUT_OF_RANGE, validateIndex(-1, size = 2))
    }

    @Test
    fun checksRating() {
        assertEquals((4..40).toList(), (-40..50).mapNotNull { Rating.ofQuarters(it).valueOrNull()?.quarters })
        for (quarters in listOf(Int.MIN_VALUE, -4, 0, 3, 41, Int.MAX_VALUE)) {
            assertInvalid(ValidationError.OUT_OF_RANGE, Rating.ofQuarters(quarters))
        }
    }

    /** P-086. */
    @Test
    fun choosesTheShelfRating() {
        val (low, middle, high) = listOf(4, 22, 40).map { Rating.ofQuarters(it).valueOrNull() }
        val cases = listOf(
            // The reads, the opinion, and the shelf rating.
            Triple(listOf(), null, null),
            Triple(listOf(), low, low),
            Triple(listOf(middle), null, middle),
            Triple(listOf(middle), low, middle),
            Triple(listOf(middle, high), low, middle),
            Triple(listOf(high, middle), null, high),
            // The latest read has no rating.
            Triple(listOf(null), low, null),
            Triple(listOf(null, high), null, null),
            Triple(listOf(null, high), low, null),
        )
        for (case in cases) assertEquals(case.third, shelfRating(case.first, case.second), "$case")
    }

    @Test
    fun writesRatingWithoutZerosAtTheEnd() {
        val texts = (1..9).flatMap { listOf("$it", "$it.25", "$it.5", "$it.75") } + "10"
        assertEquals(texts, (4..40).map { Rating.ofQuarters(it).valueOrNull()?.text })
    }

    @Test
    fun changesStatusAfterNewExperience() {
        val custom = ItemStatus.Custom("1")
        assertEquals(custom, custom.afterNewExperience())
        assertEquals(
            listOf(
                BuiltInStatus.FINISHED,
                BuiltInStatus.FINISHED,
                BuiltInStatus.FINISHED,
                BuiltInStatus.POSTPONED,
                BuiltInStatus.DROPPED,
                BuiltInStatus.WAITING,
                BuiltInStatus.ENDLESS,
            ).map(ItemStatus::BuiltIn),
            BuiltInStatus.entries.map { ItemStatus.BuiltIn(it).afterNewExperience() },
        )
    }

    @Test
    fun normalizesManualEdition() {
        assertValid(
            ManualEdition("T", authors = listOf("A", "B"), publishDate = "2015-03", language = "en"),
            validateManualEdition(
                ManualEdition(
                    " T ",
                    subtitle = " ",
                    authors = listOf(" A", "", "B "),
                    publisher = "",
                    publishDate = " 2015-03",
                    language = "en ",
                    isbn13 = "",
                ),
            ),
        )
        assertValid(ManualEdition("T"), validateManualEdition(ManualEdition("T", publishDate = " ", language = "")))
        assertValid(
            ManualEdition("T", isbn13 = "9780140328721"),
            validateManualEdition(ManualEdition("T", isbn13 = "0-14-032872-6")),
        )
    }

    @Test
    fun rejectsWrongManualEdition() {
        val valid = ManualEdition("T")
        val expected = mapOf(
            valid.copy(title = " ") to ValidationError.TOO_SHORT,
            valid.copy(subtitle = "a".repeat(501)) to ValidationError.TOO_LONG,
            valid.copy(authors = List(51) { "A$it" }) to ValidationError.TOO_LONG,
            valid.copy(authors = listOf("A", "a".repeat(201))) to ValidationError.TOO_LONG,
            valid.copy(publisher = "a\tb") to ValidationError.WRONG_CHARACTER,
            valid.copy(publishDate = "March 2015") to ValidationError.WRONG_FORMAT,
            valid.copy(pageCount = 0) to ValidationError.OUT_OF_RANGE,
            valid.copy(language = "English") to ValidationError.WRONG_FORMAT,
            valid.copy(heightMm = 0) to ValidationError.OUT_OF_RANGE,
            valid.copy(widthMm = 2001) to ValidationError.OUT_OF_RANGE,
            valid.copy(thicknessMm = -1) to ValidationError.OUT_OF_RANGE,
            valid.copy(isbn13 = "9780140328722") to ValidationError.WRONG_FORMAT,
        )
        for ((edition, error) in expected) assertInvalid(error, validateManualEdition(edition))
    }

    @Test
    fun checksSourceKeys() {
        assertValid("OL7353617M", validateOpenLibraryKey("OL7353617M"))
        for (key in listOf("", "OL7353617W", "OL0M", "ol1M", "/books/OL1M", "OL1M\n")) {
            assertInvalid(ValidationError.WRONG_FORMAT, validateOpenLibraryKey(key))
        }
        assertValid("zyTCAlFPjgYC", validateGoogleBooksKey("zyTCAlFPjgYC"))
        for (key in listOf("", "a/b", "a b", "a".repeat(41))) {
            assertInvalid(ValidationError.WRONG_FORMAT, validateGoogleBooksKey(key))
        }
    }
}
