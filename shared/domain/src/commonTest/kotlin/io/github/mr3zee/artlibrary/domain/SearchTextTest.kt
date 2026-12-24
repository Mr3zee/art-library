package io.github.mr3zee.artlibrary.domain

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals

class SearchTextTest {
    @Test
    fun ignoresCaseAccentsAndPunctuation() {
        for ((title, words) in listOf(
            "Amélie" to "amelie",
            "Ame\u0301lie" to "amelie",
            "  Łódź:  Straße—Øst! " to "lodz strasse ost",
            "Ёлка, Їжак" to "елка іжак",
            "Ο ΔΡΌΜΟΣ" to "ο δρομοσ",
            "İstanbul ışık" to "istanbul isik",
            "Tiếng Việt" to "tieng viet",
            "ＡＢＣ １２" to "abc 12",
            "S.O.S. 2-in-1" to "s o s 2 in 1",
        )) assertEquals(words, searchText(title), title)
    }

    /** These marks are parts of a word, not accents. */
    @Test
    fun keepsOtherScripts() {
        assertEquals(searchText("ガラス"), searchText("カ\u3099ラス"))
        assertNotEquals(searchText("カラス"), searchText("ガラス"))
        assertNotEquals(searchText("किताब"), searchText("कताब"))
        assertEquals("雪国", searchText("「雪国」"))
        assertEquals("ألف ليلة".length, searchText("الف ليلة").length)
        assertEquals("𠮷 🎬", searchText("𠮷, 🎬"))
        assertEquals(1, searchText("한글").split(' ').size)
    }

    @Test
    fun titleCanBeOnlyPunctuation() {
        assertEquals("?!", searchText(" ?! "))
        assertEquals("", searchText(" "))
    }

    @Test
    fun sortsWithoutArticle() {
        assertEquals("ecole", sortTitle("The École"))
        assertEquals("a", sortTitle("A"))
    }
}
