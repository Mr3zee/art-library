package io.github.mr3zee.artlibrary.client.items

import io.github.mr3zee.artlibrary.domain.CHOSEN_CROP_SIZE
import io.github.mr3zee.artlibrary.domain.COVER_CROP_UNITS
import io.github.mr3zee.artlibrary.domain.CoverCrop
import io.github.mr3zee.artlibrary.domain.CoverPart
import io.github.mr3zee.artlibrary.domain.FrontCrop
import kotlin.math.roundToInt

/** The least size of a part, as a share of 1 (P-260). */
private val LEAST = CHOSEN_CROP_SIZE.first.toDouble() / COVER_CROP_UNITS

/** Without a chosen part, the front of a standing case leaves out this share of the free height above the picture. `travelCaseShader.ts` has the same number. */
private const val FRONT_FROM = 0.3

/**
 * The window over the picture on the light table. It has the shape of the place that shows the part, and it never leaves the picture.
 *
 * @property x the middle of the window, as a share of the width of the picture
 * @property y the same for the height
 * @property size the share of the largest window with this shape
 */
data class PictureWindow(val x: Double, val y: Double, val size: Double)

/**
 * The picture and the place that shows a part of it.
 *
 * @param coverRatio the width of the picture divided by its height
 * @param shapeRatio the same for the place
 */
internal class WindowShape(coverRatio: Double, shapeRatio: Double) {
    /** The largest window, as shares of the picture. One of the two is 1. */
    private val width = minOf(shapeRatio / coverRatio, 1.0)
    private val height = minOf(coverRatio / shapeRatio, 1.0)

    /** The part of a poster has at least a third of the height of the picture. A picture that is very narrow has only one size. */
    val leastPoster: Double get() = minOf(LEAST / height, 1.0)

    val leastFront: Double get() = LEAST

    /** Moves the window back into the picture. */
    fun fit(window: PictureWindow, least: Double): PictureWindow {
        val size = window.size.coerceIn(least, 1.0)
        val (halfWidth, halfHeight) = size * width / 2 to size * height / 2
        return PictureWindow(window.x.coerceIn(halfWidth, 1 - halfWidth), window.y.coerceIn(halfHeight, 1 - halfHeight), size)
    }

    fun partOf(window: PictureWindow) = CoverPart(
        left = window.x - window.size * width / 2, top = window.y - window.size * height / 2, width = window.size * width, height = window.size * height,
    )

    fun windowOf(part: CoverPart) = PictureWindow(part.left + part.width / 2, part.top + part.height / 2, part.height / height)

    /** What the lid of a can shows without a chosen part. */
    val middle: PictureWindow get() = PictureWindow(0.5, 0.5, 1.0)

    /** What the front of a standing case shows without a chosen part (P-252). */
    val upperPart: PictureWindow get() = PictureWindow(0.5, (1 - height) * FRONT_FROM + height / 2, 1.0)

    fun toPosterCrop(window: PictureWindow): CoverCrop {
        val part = partOf(window)
        val height = units(part.height).coerceIn(CHOSEN_CROP_SIZE)
        // The part of a very narrow picture is lower than the least one, so it is stored around the same middle.
        val top = units(window.y - height.toDouble() / COVER_CROP_UNITS / 2).coerceIn(0, COVER_CROP_UNITS - height)
        return CoverCrop(units(part.left), top, height)
    }

    fun toFrontCrop(window: PictureWindow) = FrontCrop(units(window.x), units(window.y), units(window.size).coerceIn(CHOSEN_CROP_SIZE))
}

private fun units(share: Double): Int = (share * COVER_CROP_UNITS).roundToInt().coerceIn(0, COVER_CROP_UNITS)
