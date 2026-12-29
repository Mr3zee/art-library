package io.github.mr3zee.artlibrary.sync.file

import kotlin.test.Test
import kotlin.test.assertEquals

class PlainTextTest {
    private fun check(expected: String, html: String) = assertEquals(expected, htmlToText(html), html)

    @Test
    fun keepsLineBreaksAndParagraphs() {
        check("one\ntwo\n\nthree", "one<br>two<br/><br />three")
        check("one\n\ntwo\n\nthree", "<p>one</p><p class=\"x\">two</p>three")
        check("one\ntwo\nthree", "one\r\ntwo\rthree")
        check("a\n- b\n- c\nd", "a<ul><li>b</li><li>c</li></ul>d")
    }

    @Test
    fun removesFormats() = check("very good, H2O", "<b>very</b> <I>good</I>, H<sub>2</sub>O")

    @Test
    fun aLinkBecomesItsTextAndItsAddress() {
        check("see this (https://a.example/?x=1&y=2) now", "see <a rel='x' href=\"https://a.example/?x=1&amp;y=2\">this</a> now")
        check("https://a.example/b", "<a href='https://a.example/b'>https://a.example/b</a>")
        check("open (https://a.example)", "<a href=https://a.example>open")
        check("a https://a.example/1.png b", "a <img src=\"https://a.example/1.png\"/> b")
        check("no address", "<a>no address</a>")
    }

    @Test
    fun keepsWhatIsNoTag() {
        check("I <3 it, 1 < 2 > 0, <sigh> </sigh>", "I <3 it, 1 < 2 > 0, <sigh> </sigh>")
        check("a <b", "a <b")
    }

    @Test
    fun decodesEntitiesOneTime() {
        check("<b> & \"é\" 'x' &unknown; &amp;", "&lt;b&gt; &amp; &quot;&#233;&quot; &#x27;x&#39; &unknown; &amp;amp;")
        check("a\$1", "a&#36;1")
        check("&#1114112; &#xD800;", "&#1114112; &#xD800;")
    }

    @Test
    fun removesControlCharacters() = check("ab\tc", "a\u0000&#0;b\tc\u0007")

    @Test
    fun aHostileTextNeedsLittleTime() {
        val length = FileLimits.MAX_FIELD_LENGTH
        check("<a ".repeat(length / 3).trim(), "<a ".repeat(length / 3))
        check("<".repeat(length), "<".repeat(length))
        check("", "<b>".repeat(length / 3))
        check("&".repeat(length), "&".repeat(length))
        check("", "<p>".repeat(length / 3))
        htmlToText("<a href=x>y".repeat(length / 11))
    }
}
