package io.github.mr3zee.artlibrary.domain

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs

class PasswordLinkTest {
    private val code = "aB3-_".repeat(8) + "xyz"

    @Test
    fun readsItsOwnText() {
        for (url in listOf("https://b.example", "https://b.example/")) {
            val text = PasswordLink(code).toText(url)
            assertEquals("https://b.example/password#code=$code", text)
            assertEquals(code, PasswordLink.parse(" $text\n").valueOrNull()?.code)
        }
        assertEquals(code, PasswordLink.parse("#later=1&code=$code").valueOrNull()?.code)
    }

    @Test
    fun rejectsIncompleteLinks() {
        val texts = listOf("", code, "#code=", "#code=${code.dropLast(1)}", "#code=${code}a", "#code=${code.dropLast(1)}+", "#code=$code&code=$code")
        for (text in texts) assertIs<Validation.Invalid>(PasswordLink.parse(text), text)
    }

    @Test
    fun hidesTheCode() = assertFalse(code in PasswordLink(code).toString())
}
