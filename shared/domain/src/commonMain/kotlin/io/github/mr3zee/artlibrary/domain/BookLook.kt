package io.github.mr3zee.artlibrary.domain

import kotlin.math.roundToInt

/** The size and the colors of the spine of a book. */
data class BookLook(
    val thicknessMm: Int,
    val heightMm: Int,
    val spineColor: RgbColor,
    /** Has a contrast of at least 4.5 on [spineColor]. */
    val textColor: RgbColor,
) {
    companion object {
        val THICKNESS_MM = 6..80
        val HEIGHT_MM = 120..340

        /**
         * Generates the look of a book. The same arguments always give the same look, on each platform.
         *
         * A missing value gets a typical value that the [seed] selects. The spine has the first color of
         * [dominantColors]. Without a color, the seed selects one of the [clothPalette].
         *
         * @param thicknessMm the measured thickness. Without it, the page count gives the thickness.
         * @param dominantColors the colors of the cover, most dominant first
         * @param seed the ID of the edition
         */
        fun of(
            thicknessMm: Int?,
            pageCount: Int?,
            heightMm: Int?,
            dominantColors: List<RgbColor>,
            seed: String,
        ): BookLook {
            val thickness = thicknessMm
                ?: pageCount?.let { (COVER_BOARDS_MM + it * PAGE_MM).roundToInt() }
                ?: TYPICAL_THICKNESS_MM.pick(seed, "thickness")
            val height = heightMm ?: TYPICAL_HEIGHT_MM.pick(seed, "height")
            val spine = dominantColors.firstOrNull() ?: clothPalette.pick(seed, "color")
            return BookLook(
                thicknessMm = thickness.coerceIn(THICKNESS_MM),
                heightMm = height.coerceIn(HEIGHT_MM),
                spineColor = spine,
                textColor = readableTextColor(spine),
            )
        }
    }
}

/** The colors of book cloth for a book without a cover. */
val clothPalette: List<RgbColor> = listOf(
    0x7a2e2a, // Oxblood
    0x9c4a2f, // Rust
    0xb07d3c, // Ochre
    0x5e6b3a, // Olive
    0x2f5142, // Bottle green
    0x2f5d62, // Teal
    0x2b3f5c, // Navy
    0x51405e, // Plum
    0x5b4636, // Walnut
    0x8c8271, // Linen
).map(RgbColor::of)

// A sheet of typical book paper is 0.11 mm thick and has two pages.
private const val PAGE_MM = 0.055
private const val COVER_BOARDS_MM = 3.0

private val TYPICAL_THICKNESS_MM = (14..30).toList()

// The heights of common paperback and hardcover formats.
private val TYPICAL_HEIGHT_MM = listOf(178, 190, 198, 203, 210, 216, 229, 234)

private val CREAM = RgbColor.of(0xf7f0e0)
private val INK = RgbColor.of(0x1f1a14)
private val WHITE = RgbColor.of(0xffffff)
private val BLACK = RgbColor.of(0x000000)
private const val READABLE_CONTRAST = 4.5

private fun readableTextColor(background: RgbColor): RgbColor {
    val soft = listOf(CREAM, INK).maxBy(background::contrastWith)
    // On some medium colors, only pure white or pure black is readable.
    return if (background.contrastWith(soft) >= READABLE_CONTRAST) soft
    else listOf(WHITE, BLACK).maxBy(background::contrastWith)
}

private fun <T> List<T>.pick(seed: String, purpose: String): T = this[stableHash("$purpose:$seed").mod(size)]

/** FNV-1a with a final mix, because `mod` uses the low bits. `String.hashCode` isn't stable on all platforms. */
private fun stableHash(text: String): Int {
    val hash = text.fold(0x811c9dc5.toInt()) { hash, char -> (hash xor char.code) * 0x01000193 }
    val mixed = (hash xor (hash ushr 16)) * 0x45d9f3b
    return mixed xor (mixed ushr 16)
}
