package io.github.mr3zee.artlibrary.domain

import kotlin.jvm.JvmInline
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/** @property rgb the color as `0xRRGGBB` */
@JvmInline
value class RgbColor private constructor(val rgb: Int) {
    val red: Int get() = rgb shr 16
    val green: Int get() = rgb shr 8 and 0xff
    val blue: Int get() = rgb and 0xff

    /**
     * The hue in degrees from 0 to 360, or `null` for a color that looks gray, black, or white.
     * Red is 0, green is 120, blue is 240.
     */
    val hue: Double?
        get() {
            val max = maxOf(red, green, blue)
            val chroma = max - minOf(red, green, blue)
            if (chroma < MIN_CHROMA) return null
            val sector = when (max) {
                red -> (green - blue).toDouble() / chroma
                green -> (blue - red).toDouble() / chroma + 2
                else -> (red - green).toDouble() / chroma + 4
            }
            return (sector * 60 + 360) % 360
        }

    /** The relative luminance of WCAG 2: from 0 for black to 1 for white. */
    val luminance: Double
        get() = 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)

    /** Returns the contrast ratio of WCAG 2: from 1 to 21. Text is readable from 4.5. */
    fun contrastWith(other: RgbColor): Double =
        (max(luminance, other.luminance) + 0.05) / (min(luminance, other.luminance) + 0.05)

    /** Returns the color as `#rrggbb` in lowercase. */
    override fun toString(): String = "#" + rgb.toString(16).padStart(6, '0')

    companion object {
        private const val MIN_CHROMA = 24
        private val FORMAT = Regex("#[0-9a-fA-F]{6}")

        /** Reads `#a1b2c3`. */
        fun parse(text: String): Validation<RgbColor> =
            if (FORMAT.matches(text)) Validation.Valid(RgbColor(text.drop(1).toInt(16)))
            else Validation.Invalid(ValidationError.WRONG_FORMAT, ValueName.COLOR)

        private fun linear(channel: Int): Double {
            val value = channel / 255.0
            return if (value <= 0.04045) value / 12.92 else ((value + 0.055) / 1.055).pow(2.4)
        }

        internal fun of(rgb: Int) = RgbColor(rgb)
    }
}
