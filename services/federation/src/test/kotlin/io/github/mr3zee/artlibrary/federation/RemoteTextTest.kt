package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.federation.remote.cleanName
import kotlin.test.Test
import kotlin.test.assertEquals

class RemoteTextTest {
    @Test
    fun removesWhatNobodySees() {
        val directions = "\u061C\u200E\u200F\u202A\u202B\u202C\u202D\u202E\u2066\u2067\u2068\u2069"
        val invisible = "\u00AD\u034F\u115F\u1160\u17B4\u180B\u180E\u200B\u200C\u200D\u2060\u2064\u2800\u3164\uFE00\uFE0F\uFEFF\uFFA0"
        // A tag, a variation selector, an unassigned character, a private one, and a half of a pair.
        val others = "\uDB40\uDC41\uDB40\uDD00\u0378\uE000\uD800"
        assertEquals("ab", cleanName("a$directions$invisible${others}b"))
        assertEquals("", cleanName(directions + invisible))
    }

    @Test
    fun keepsTextInEachScript() {
        for (name in listOf("Kim O'Neil-Ü", "Мария", "ליאור", "محمد", "नेहा", "山田 太郎", "Zoë 📚")) assertEquals(name, cleanName(name))
    }

    @Test
    fun joinsSpaces() = assertEquals("a b c", cleanName(" \u00A0a\u3000\u2028b \n c\u2009"))
}
