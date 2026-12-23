package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.federation.remote.cleanLines
import io.github.mr3zee.artlibrary.federation.remote.cleanName
import io.github.mr3zee.artlibrary.federation.remote.shownName
import kotlin.test.Test
import kotlin.test.assertEquals

class RemoteTextTest {
    private val directions = "\u061C\u200E\u200F\u202A\u202B\u202C\u202D\u202E\u2066\u2067\u2068\u2069"
    private val invisible = "\u00AD\u034F\u115F\u1160\u17B4\u180B\u180E\u200B\u200C\u200D\u2060\u2064\u2800\u3164\uFE00\uFE0F\uFEFF\uFFA0"

    // A tag, a variation selector, an unassigned character, a private one, and a half of a pair.
    private val others = "\uDB40\uDC41\uDB40\uDD00\u0378\uE000\uD800"

    @Test
    fun removesWhatNobodySees() {
        assertEquals("ab", cleanName("a$directions$invisible${others}b"))
        assertEquals("", cleanName(directions + invisible))
        assertEquals("a\nb", cleanLines("a$directions$invisible$others\u0000\n${invisible}b"))
    }

    @Test
    fun keepsTextInEachScript() {
        val names = listOf(
            "Kim O'Neil-Ü", "Мария", "ליאור", "محمد", "नेहा", "山田 太郎", "Zoë 📚",
            // Persian words with a non-joiner between letters that would join.
            "می\u200Cخواهم", "علی\u200Cرضا", "خانه\u200Cها",
            // Malayalam and Sinhala names, a Bengali and a Hindi form with a joiner, and a Hindi and a Kannada form without one.
            "രമേശന്\u200D", "ශ්\u200Dරී", "র\u200D্যাব", "क्\u200Dष", "क्\u200Cष", "ರಾಜ್\u200Cಕುಮಾರ್",
            // A family, a flag, a heart on fire, a person with a skin tone, a heart, and a key cap.
            "👩\u200D👩\u200D👧", "🏳\uFE0F\u200D🌈", "❤\uFE0F\u200D🔥", "👩🏽\u200D🚀", "❤\uFE0F", "1\uFE0F\u20E3",
        )
        for (name in names) {
            assertEquals(name, cleanName(name))
            assertEquals(name, cleanLines(name))
        }
    }

    /** They make two names that look equal. */
    @Test
    fun removesJoinersWithoutAnEffect() {
        val cases = listOf(
            "k\u200Dim" to "kim", "k\u200Cim" to "kim", "\u200Dkim\u200C" to "kim", "Мар\u200Dия" to "Мария", "1\uFE0F" to "1", "a\uFE0F" to "a",
            // Alef and reh never join the next letter.
            "دا\u200Cنا" to "دانا", "کار\u200Cها" to "کارها",
            // At the end of a word, before another script, and two joiners.
            "علی\u200C" to "علی", "علی\u200Ckim" to "علیkim", "می\u200C\u200Cخواهم" to "می\u200Cخواهم", "ನ್\u200C" to "ನ್", "क्\u200D\u200Dष" to "क्\u200Dष",
            "👩\u200D" to "👩", "👩\u200Dkim" to "👩kim", "📚\uFE0F\uFE0F" to "📚\uFE0F", "👩\u200D\u200D👧" to "👩\u200D👧",
        )
        for ((text, expected) in cases) assertEquals(expected, cleanName(text), text.map { it.code.toString(16) }.toString())
    }

    @Test
    fun joinsSpaces() = assertEquals("a b c", cleanName(" \u00A0a\u3000\u2028b \n c\u2009"))

    @Test
    fun keepsTheLinesOfAReview() {
        assertEquals("a\nb\nc\nd  e", cleanLines("\n a\r\nb\rc\u2028d\t\u00A0e \n"))
        assertEquals("a\n\nb", cleanLines("a\n\nb"))
        assertEquals("a\n\nb", cleanLines("a" + "\n \t".repeat(5_000) + "\nb"))
    }

    @Test
    fun aNameWithoutAVisibleCharacterBecomesTheUserName() {
        assertEquals("Kim", shownName("\u202EKim", "kim"))
        assertEquals("kim", shownName(directions + invisible, "kim"))
    }
}
