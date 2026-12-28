package io.github.mr3zee.artlibrary.domain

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

fun validateCoverCrop(crop: CoverCrop): Validation<CoverCrop> = checked {
    number(ValueName.CROP, crop.left, 0..COVER_CROP_UNITS)
    number(ValueName.CROP, crop.top, 0..COVER_CROP_UNITS)
    number(ValueName.CROP, crop.height, 1..COVER_CROP_UNITS - crop.top)
    crop
}
