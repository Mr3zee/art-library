package io.github.mr3zee.artlibrary.catalog.cover

import io.github.mr3zee.artlibrary.catalog.stripes
import java.awt.Color
import java.awt.image.BufferedImage
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class DominantColorsTest {
    @Test
    fun ordersColorsByArea() {
        val image = stripes(90, Color.BLUE to 20, Color.RED to 60, Color.WHITE to 40)
        assertEquals(listOf("#ff0000", "#ffffff", "#0000ff"), dominantColors(image))
    }

    @Test
    fun ignoresSmallAreasAndLimitsTheNumber() {
        assertEquals(listOf("#ff0000"), dominantColors(stripes(50, Color.RED to 99, Color.BLUE to 1)))
        val many = listOf(Color.RED, Color.GREEN, Color.BLUE, Color.WHITE, Color.BLACK, Color.YELLOW, Color.CYAN)
        val image = stripes(50, *many.mapIndexed { index, color -> color to 70 - index * 5 }.toTypedArray())
        assertEquals(listOf("#ff0000", "#00ff00", "#0000ff", "#ffffff", "#000000"), dominantColors(image))
    }

    @Test
    fun joinsShadesOfOneColor() {
        val image = stripes(60, Color(200, 40, 40) to 30, Color(190, 35, 45) to 30, Color(20, 20, 120) to 40)
        assertEquals(listOf("#c3252a", "#141478"), dominantColors(image))
    }

    @Test
    fun givesTheSameColorsForTheSamePixels() {
        val random = Random(1)
        val image = BufferedImage(700, 500, BufferedImage.TYPE_INT_RGB)
        for (x in 0 until 700) for (y in 0 until 500) image.setRGB(x, y, random.nextInt())
        val colors = dominantColors(image)
        assertEquals(colors, dominantColors(image))
        assertTrue(colors.size in 1..5)
        assertTrue(colors.all { Regex("#[0-9a-f]{6}").matches(it) }, "$colors")
    }

    @Test
    fun acceptsTheSmallestImage() {
        assertEquals(listOf("#ffffff"), dominantColors(stripes(1, Color.WHITE to 1)))
    }
}
