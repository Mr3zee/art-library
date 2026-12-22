package io.github.mr3zee.artlibrary.domain

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class BookLookTest {
    private fun color(text: String) = checkNotNull(RgbColor.parse(text).valueOrNull()) { text }

    private fun look(
        thickness: Int? = null,
        pages: Int? = null,
        height: Int? = null,
        colors: List<String> = emptyList(),
        seed: String = "s",
    ) = BookLook.of(thickness, pages, height, colors.map(::color), seed)

    @Test
    fun usesFactsOfTheEdition() {
        val look = look(pages = 300, height = 210, colors = listOf("#123456", "#ffffff"))
        assertEquals(20, look.thicknessMm)
        assertEquals(210, look.heightMm)
        assertEquals(color("#123456"), look.spineColor)
    }

    @Test
    fun measuredThicknessWinsOverPageCount() {
        assertEquals(35, look(thickness = 35, pages = 300).thicknessMm)
        assertEquals(80, look(thickness = 500, pages = 300).thicknessMm)
    }

    @Test
    fun limitsSize() {
        assertEquals(6 to 120, look(pages = 1, height = 10).let { it.thicknessMm to it.heightMm })
        assertEquals(80 to 280, look(pages = 20_000, height = 2_000).let { it.thicknessMm to it.heightMm })
    }

    // The values must be the same on the JVM and on JavaScript, so they are constants here.
    @Test
    fun isStableForTheSeed() {
        val looks = listOf("a", "b", "9780140328721").map { look(seed = it) }
        assertEquals(EXPECTED_LOOKS, looks.map { "${it.thicknessMm} ${it.heightMm} ${it.spineColor} ${it.textColor}" })
    }

    @Test
    fun aTallBookIsOnlyALittleTaller() {
        assertEquals(listOf(249, 250, 257, 272), listOf(249, 250, 280, 340).map { look(height = it).heightMm })
    }

    @Test
    fun usesTypicalWidthWithoutMeasuredWidth() {
        assertEquals(131, look(height = 200).widthMm)
        assertEquals(150, BookLook.of(null, null, 200, emptyList(), "s", widthMm = 150).widthMm)
        assertEquals(300, BookLook.of(null, null, 200, emptyList(), "s", widthMm = 900).widthMm)
    }

    @Test
    fun variesTheBinding() {
        val looks = List(500) { look(height = 210, seed = "edition-$it") }
        assertEquals(BookBinding.entries.toSet(), looks.map { it.binding }.toSet())
        assertEquals(SpineOrnament.entries.toSet(), looks.map { it.ornament }.toSet())
        assertEquals(SpineTypeface.entries.toSet(), looks.map { it.typeface }.toSet())
        assertEquals(setOf(true, false), looks.map { it.authorFirst }.toSet())
        assertTrue(looks.map { it.variation }.distinct().size > 450)
        assertTrue(looks.all { it.variation in 0..9999 })
        for (look in looks) {
            assertEquals(look.binding == BookBinding.LEATHER, look.ornament == SpineOrnament.RAISED_BANDS)
        }
    }

    @Test
    fun smallBooksArePaperbacks() {
        assertEquals(setOf(BookBinding.PAPER), List(50) { look(height = 175, seed = "$it").binding }.toSet())
    }

    @Test
    fun usesTheWholePalette() {
        val looks = List(500) { look(seed = "edition-$it") }
        assertEquals(clothPalette.toSet(), looks.map { it.spineColor }.toSet())
        assertTrue(looks.map { it.thicknessMm }.distinct().size > 10)
        assertTrue(looks.map { it.heightMm }.distinct().size > 5)
    }

    @Test
    fun hasReadableText() {
        val channels = listOf("00", "33", "66", "77", "99", "cc", "ff")
        for (r in channels) for (g in channels) for (b in channels) {
            val look = look(colors = listOf("#$r$g$b"))
            assertTrue(look.spineColor.contrastWith(look.textColor) >= 4.5, "$look")
        }
    }

    @Test
    fun readsColors() {
        assertEquals("#0a0b0c", color("#0A0B0C").toString())
        for (text in listOf("", "0a0b0c", "#0a0b0", "#0a0b0c0", "#0a0b0g", "red")) {
            assertInvalid(ValidationError.WRONG_FORMAT, RgbColor.parse(text))
        }
    }

    @Test
    fun computesHue() {
        assertEquals(
            listOf(0.0, 60.0, 120.0, 180.0, 240.0, 300.0),
            listOf("#ff0000", "#ffff00", "#00ff00", "#00ffff", "#0000ff", "#ff00ff").map { color(it).hue },
        )
        for (gray in listOf("#000000", "#ffffff", "#808080", "#80858a")) assertNull(color(gray).hue)
    }

    private companion object {
        val EXPECTED_LOOKS = listOf("26 198 #51405e #f7f0e0", "25 190 #8c8271 #1f1a14", "26 198 #5e6b3a #f7f0e0")
    }
}
