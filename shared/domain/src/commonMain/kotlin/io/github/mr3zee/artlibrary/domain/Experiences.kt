package io.github.mr3zee.artlibrary.domain

import kotlin.math.roundToInt

object ExperienceLimits {
    /** 100,000 hours. */
    val MINUTES = 0..6_000_000

    const val MAX_HOLDINGS = 50
}

/** Where the user watched a film or a series. The names are part of the HTTP API. */
enum class Venue { CINEMA, HOME, ELSEWHERE }

/** How much of a game a play had. The names are part of the HTTP API. */
enum class PlayExtent { STORY, EVERYTHING }

/** The facts that only some kinds of items have. The server and the in-memory gateway reject each other one. */
enum class ItemFact(private vararg val kinds: ItemKind) {
    FORMAT(ItemKind.BOOK),

    /** An experience, an opinion, and private notes of one season, and the episodes that the user saw. */
    SEASON(ItemKind.SERIES),
    VENUE(ItemKind.FILM, ItemKind.SERIES),
    EXTENT(ItemKind.GAME),

    /** Of one play, and the total of the game. */
    MINUTES(ItemKind.GAME),

    /** The edition whose case is on the shelf. */
    EDITION(ItemKind.GAME),

    /** The part of the picture on the lid of a can. */
    POSTER_CROP(ItemKind.FILM, ItemKind.SERIES),

    /** The part of the picture on the front of a standing case. */
    FRONT_CROP(ItemKind.SERIES),
    ;

    fun isOf(kind: ItemKind): Boolean = kind in kinds
}

/** Checks the minutes of one play, or the total of a game. */
fun validatePlayMinutes(minutes: Int): Validation<Int> = validateNumber(ValueName.PLAY_TIME, minutes, ExperienceLimits.MINUTES)

fun validateSeasonNumber(season: Int): Validation<Int> = validateNumber(ValueName.SEASON_NUMBER, season, RecordLimits.SEASON_NUMBER)

/** Checks the number of episodes that the user saw. The server doesn't know how many the season has. */
fun validateEpisodesSeen(episodes: Int): Validation<Int> = validateNumber(ValueName.EPISODES, episodes, RecordLimits.EPISODES)

/**
 * The total time of a game on its card: the number that the user wrote, or else the sum of the plays (P-162). A service that knows only a total also
 * writes the own number.
 *
 * @param plays the minutes of each play. A play without a time is `null`.
 * @return `null` when nobody wrote a time
 */
fun totalMinutes(own: Int?, plays: List<Int?>): Long? = own?.toLong() ?: plays.filterNotNull().takeIf { it.isNotEmpty() }?.sumOf { it.toLong() }

/**
 * The part of the cover that an item shows (P-141). The width follows from the shape of the item. Each number is a part of the cover in units of
 * 1/10,000, so that a stored crop and a returned one are equal.
 */
data class CoverCrop(val left: Int, val top: Int, val height: Int)

const val COVER_CROP_UNITS = 10_000

/** The part on a lid and on a front is at least a third of the picture (P-260). A spine has no such limit: the one of a lying game is much lower. */
val CHOSEN_CROP_SIZE = 3_333..COVER_CROP_UNITS

/**
 * The part of a picture on the front of a standing case (P-259). The front has another shape for each number of seasons, so no rectangle fits all of them.
 *
 * @property middleX the middle of the part, in units of 1/10,000 of the width of the picture
 * @property middleY the same for the height
 * @property size how much of the largest part with the shape of the front it is, in units of 1/10,000
 */
data class FrontCrop(val middleX: Int, val middleY: Int, val size: Int)

fun validateFrontCrop(crop: FrontCrop): Validation<FrontCrop> = checked {
    number(ValueName.CROP, crop.middleX, 0..COVER_CROP_UNITS)
    number(ValueName.CROP, crop.middleY, 0..COVER_CROP_UNITS)
    number(ValueName.CROP_SIZE, crop.size, CHOSEN_CROP_SIZE)
    crop
}

fun validatePosterCrop(crop: CoverCrop): Validation<CoverCrop> = checked {
    number(ValueName.CROP_SIZE, validateCoverCrop(crop).orStop().height, CHOSEN_CROP_SIZE)
    crop
}

fun validateCoverCrop(crop: CoverCrop): Validation<CoverCrop> = checked {
    number(ValueName.CROP, crop.left, 0..COVER_CROP_UNITS)
    number(ValueName.CROP, crop.top, 0..COVER_CROP_UNITS)
    number(ValueName.CROP, crop.height, 1..COVER_CROP_UNITS - crop.top)
    crop
}

/**
 * The parts of one picture that an item shows. `null`: the user chose no part for this place.
 *
 * @property coverKey the key of the picture. The parts are only for this one: a new picture has another key, and shows none of them.
 * @property standing on the spine of a standing item
 * @property lying on the spine of a lying item
 * @property poster on the lid of a can, see [ItemFact.POSTER_CROP]
 * @property front on the front of a standing case, see [ItemFact.FRONT_CROP]. Use [frontOn], because the front follows the poster.
 */
data class CoverCrops(
    val coverKey: String,
    val standing: CoverCrop? = null,
    val lying: CoverCrop? = null,
    val poster: CoverCrop? = null,
    val front: FrontCrop? = null,
) {
    val isEmpty: Boolean get() = standing == null && lying == null && poster == null && front == null
}

const val COVER_KEY_MAX_LENGTH = 100

/** Checks the form of the key. Only the catalog knows if a picture has it, and parts of an unknown picture never show. */
fun validateCoverCrops(crops: CoverCrops): Validation<CoverCrops> = checked {
    when {
        crops.coverKey.isEmpty() -> stop(ValidationError.TOO_SHORT, ValueName.CROP)
        crops.coverKey.length > COVER_KEY_MAX_LENGTH -> stop(ValidationError.TOO_LONG, ValueName.CROP)
        !crops.coverKey.all { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' || it == '-' } -> stop(ValidationError.WRONG_CHARACTER, ValueName.CROP)
        crops.isEmpty -> stop(ValidationError.TOO_SHORT, ValueName.CROP)
    }
    listOfNotNull(crops.standing, crops.lying).forEach { validateCoverCrop(it).orStop() }
    crops.poster?.let { validatePosterCrop(it).orStop() }
    crops.front?.let { validateFrontCrop(it).orStop() }
    crops
}

/** A rectangle of a picture. Each number is a part of the width or of the height of the picture, from 0 to 1. */
data class CoverPart(val left: Double, val top: Double, val width: Double, val height: Double)

/**
 * Returns the rectangle of a picture that fills a shape without a distortion.
 *
 * A stored part has no width, so it can be wider than the picture. Then it gets lower around the same middle, and has the complete width. A part that is
 * too far to the right moves to the left.
 *
 * @param coverRatio the width of the picture divided by its height
 * @param shapeRatio the same for the place that shows the part
 */
fun CoverCrop.partFor(coverRatio: Double, shapeRatio: Double): CoverPart {
    val widthOfHeight = shapeRatio / coverRatio
    val stored = height.toDouble() / COVER_CROP_UNITS
    val shown = minOf(stored, 1 / widthOfHeight)
    val width = minOf(shown * widthOfHeight, 1.0)
    return CoverPart(
        left = minOf(left.toDouble() / COVER_CROP_UNITS, 1 - width),
        top = top.toDouble() / COVER_CROP_UNITS + (stored - shown) / 2,
        width = width,
        height = shown,
    )
}

/** Returns the rectangle of a picture for the front of a standing case. The parameters are the ones of [CoverCrop.partFor]. */
fun FrontCrop.partFor(coverRatio: Double, shapeRatio: Double): CoverPart {
    val widthOfHeight = shapeRatio / coverRatio
    val shown = size.toDouble() / COVER_CROP_UNITS
    val width = shown * minOf(widthOfHeight, 1.0)
    val height = shown * minOf(1 / widthOfHeight, 1.0)
    return CoverPart(
        left = (middleX.toDouble() / COVER_CROP_UNITS - width / 2).coerceIn(0.0, 1 - width),
        top = (middleY.toDouble() / COVER_CROP_UNITS - height / 2).coerceIn(0.0, 1 - height),
        width = width,
        height = height,
    )
}

/** The label on the lid of a can: its width divided by its height. */
const val LID_LABEL_RATIO = 2.0 / 3

/**
 * The part on the front of a standing case. The front follows the poster until the user moves it (P-259): then it has the middle of the poster's part.
 *
 * @param coverRatio the width of the picture divided by its height
 * @return `null` when the user chose none of the two parts. Then the front keeps the part that the room chooses (P-252).
 */
fun CoverCrops.frontOn(coverRatio: Double): FrontCrop? = front ?: poster?.partFor(coverRatio, LID_LABEL_RATIO)?.let {
    fun units(value: Double) = (value * COVER_CROP_UNITS).roundToInt()
    FrontCrop(units(it.left + it.width / 2), units(it.top + it.height / 2), COVER_CROP_UNITS)
}
