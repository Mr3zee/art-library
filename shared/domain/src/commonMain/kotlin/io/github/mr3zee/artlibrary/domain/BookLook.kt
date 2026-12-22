package io.github.mr3zee.artlibrary.domain

import kotlin.math.roundToInt

/** The size, the colors, and the binding of a book. */
data class BookLook(
    val thicknessMm: Int,
    val heightMm: Int,
    /** The width of the front cover. */
    val widthMm: Int,
    val spineColor: RgbColor,
    /** Has a contrast of at least 4.5 on [spineColor]. */
    val textColor: RgbColor,
    val binding: BookBinding,
    val ornament: SpineOrnament,
    val typeface: SpineTypeface,
    /** The author is above the title. */
    val authorFirst: Boolean,
    /** A number from 0 to 9999 for the small differences between two copies: the wear, the place on the board. */
    val variation: Int,
) {
    companion object {
        val THICKNESS_MM = 6..80
        val HEIGHT_MM = 120..280
        val WIDTH_MM = 80..300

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
            widthMm: Int? = null,
        ): BookLook {
            val thickness = thicknessMm
                ?: pageCount?.let { (COVER_BOARDS_MM + it * PAGE_MM).roundToInt() }
                ?: TYPICAL_THICKNESS_MM.pick(seed, "thickness")
            val height = (heightMm ?: TYPICAL_HEIGHT_MM.pick(seed, "height")).let(::softHeight).coerceIn(HEIGHT_MM)
            val binding = if (height <= MASS_MARKET_HEIGHT_MM) BookBinding.PAPER else BINDINGS.pick(seed, "binding")
            val spine = dominantColors.firstOrNull() ?: clothPalette.pick(seed, "color")
            return BookLook(
                thicknessMm = thickness.coerceIn(THICKNESS_MM),
                heightMm = height,
                widthMm = (widthMm ?: (height * TYPICAL_WIDTH_RATIO).roundToInt()).coerceIn(WIDTH_MM),
                spineColor = spine,
                textColor = readableTextColor(spine),
                binding = binding,
                ornament = ornaments(binding).pick(seed, "ornament"),
                typeface = SpineTypeface.entries.pick(seed, "typeface"),
                authorFirst = listOf(true, false).pick(seed, "author"),
                variation = stableHash("variation:$seed").mod(VARIATIONS),
            )
        }
    }
}

enum class BookBinding { CLOTH, PAPER, LEATHER }

/** The decoration at the head and the foot of the spine. */
enum class SpineOrnament {
    NONE,

    /** One thin line at each end. */
    RULES,

    /** A thick and a thin line at each end. */
    DOUBLE_RULES,

    /** A field in another tone behind the title. */
    PANEL,

    /** The cords of a leather binding. */
    RAISED_BANDS,
}

enum class SpineTypeface { OLD_STYLE, MODERN, CONDENSED, GEOMETRIC }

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

/**
 * All boards of a bookcase have the height of the tallest book. So a very tall book is only a little taller
 * than the others, and one atlas doesn't make all other books small.
 */
private fun softHeight(heightMm: Int): Int =
    if (heightMm <= TALL_HEIGHT_MM) heightMm else TALL_HEIGHT_MM + (heightMm - TALL_HEIGHT_MM) / 4

private const val VARIATIONS = 10_000
private const val TALL_HEIGHT_MM = 250
private const val TYPICAL_WIDTH_RATIO = 0.655

// Books of this height and below are mass-market paperbacks.
private const val MASS_MARKET_HEIGHT_MM = 180

private val BINDINGS = listOf(
    BookBinding.CLOTH, BookBinding.CLOTH, BookBinding.CLOTH, BookBinding.PAPER, BookBinding.PAPER, BookBinding.LEATHER,
)

private fun ornaments(binding: BookBinding): List<SpineOrnament> = when (binding) {
    BookBinding.CLOTH -> listOf(SpineOrnament.RULES, SpineOrnament.DOUBLE_RULES, SpineOrnament.PANEL, SpineOrnament.NONE)
    BookBinding.PAPER -> listOf(SpineOrnament.NONE, SpineOrnament.NONE, SpineOrnament.RULES, SpineOrnament.PANEL)
    BookBinding.LEATHER -> listOf(SpineOrnament.RAISED_BANDS)
}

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
