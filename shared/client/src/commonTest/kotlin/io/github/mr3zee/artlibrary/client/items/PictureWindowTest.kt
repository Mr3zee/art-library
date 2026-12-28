package io.github.mr3zee.artlibrary.client.items

import io.github.mr3zee.artlibrary.domain.LID_LABEL_RATIO
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.partFor
import io.github.mr3zee.artlibrary.domain.validateFrontCrop
import io.github.mr3zee.artlibrary.domain.validatePosterCrop
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

class PictureWindowTest {
    /** From a strip that stands to one that lies, and from the lid of a can to the front of a narrow case. */
    private val coverRatios = listOf(0.05, 0.3, 0.6667, 1.0, 1.78, 20.0)
    private val shapeRatios = listOf(LID_LABEL_RATIO, 0.5, 1.2, 3.4)
    private val places = listOf(-1.0, 0.0, 0.2, 0.5, 0.93, 2.0)

    @Test
    fun aWindowNeverLeavesThePicture() = eachWindow { shape, window ->
        val part = shape.partOf(window)
        assertTrue(part.left >= -SMALL && part.top >= -SMALL && part.left + part.width <= 1 + SMALL && part.top + part.height <= 1 + SMALL, "$part")
    }

    /** The room calculates the part from the stored numbers, so it must be the one that the user saw in the window. */
    @Test
    fun theStoredPartIsTheOneInTheWindow() = eachWindow { shape, window, coverRatio, shapeRatio ->
        val seen = shape.partOf(window)
        val front = shape.toFrontCrop(window)
        assertIs<Validation.Valid<*>>(validateFrontCrop(front))
        val parts = mutableListOf(front.partFor(coverRatio, shapeRatio))
        if (shapeRatio == LID_LABEL_RATIO && window.size >= shape.leastPoster) {
            val poster = shape.toPosterCrop(window)
            assertIs<Validation.Valid<*>>(validatePosterCrop(poster))
            // A very narrow picture has at least a third of its height in the store, so near its ends the part moves a little.
            if (coverRatio > 0.25) parts += poster.partFor(coverRatio, shapeRatio)
        }
        for (part in parts) {
            assertEquals(seen.left, part.left, ROUNDED)
            assertEquals(seen.top, part.top, ROUNDED)
            assertEquals(seen.width, part.width, ROUNDED)
            assertEquals(seen.height, part.height, ROUNDED)
        }
    }

    /** P-260. */
    @Test
    fun aPartHasAtLeastAThirdOfThePicture() {
        val shape = WindowShape(coverRatio = LID_LABEL_RATIO, shapeRatio = LID_LABEL_RATIO)
        assertEquals(3_333, shape.toPosterCrop(shape.fit(PictureWindow(0.5, 0.5, 0.01), shape.leastPoster)).height)
        assertEquals(3_333, shape.toFrontCrop(shape.fit(PictureWindow(0.5, 0.5, 0.01), shape.leastFront)).size)
        assertEquals(1.0, WindowShape(coverRatio = 0.1, shapeRatio = LID_LABEL_RATIO).leastPoster)
    }

    private fun eachWindow(check: (WindowShape, PictureWindow) -> Unit) = eachWindow { shape, window, _, _ -> check(shape, window) }

    private fun eachWindow(check: (WindowShape, PictureWindow, Double, Double) -> Unit) {
        for (coverRatio in coverRatios) for (shapeRatio in shapeRatios) for (x in places) for (y in places) for (size in listOf(0.0, 0.4, 0.8, 1.0)) {
            val shape = WindowShape(coverRatio, shapeRatio)
            val least = if (shapeRatio == LID_LABEL_RATIO) shape.leastPoster else shape.leastFront
            check(shape, shape.fit(PictureWindow(x, y, size), least), coverRatio, shapeRatio)
        }
    }

    private companion object {
        const val SMALL = 1e-9
        const val ROUNDED = 2e-4
    }
}
