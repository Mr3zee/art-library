package io.github.mr3zee.artlibrary.domain

import kotlin.jvm.JvmInline

/**
 * A number from 1 to 10 in steps of 0.25.
 *
 * @property quarters the number times 4, so each integer from [MIN_QUARTERS] to [MAX_QUARTERS] is a valid rating
 */
@JvmInline
value class Rating private constructor(val quarters: Int) : Comparable<Rating> {
    /** The rating for the user: `8`, `8.25`, `8.5`, or `8.75`. */
    val text: String get() = "${quarters / 4}" + when (quarters % 4) {
        1 -> ".25"
        2 -> ".5"
        3 -> ".75"
        else -> ""
    }

    override fun compareTo(other: Rating): Int = quarters.compareTo(other.quarters)

    override fun toString(): String = text

    companion object {
        const val MIN_QUARTERS = 4
        const val MAX_QUARTERS = 40

        fun ofQuarters(quarters: Int): Validation<Rating> =
            if (quarters in MIN_QUARTERS..MAX_QUARTERS) Validation.Valid(Rating(quarters))
            else Validation.Invalid(
                ValidationError.OUT_OF_RANGE,
                "The rating must be from 1 to 10 in steps of 0.25, which is $MIN_QUARTERS to $MAX_QUARTERS quarters.",
            )
    }
}

/**
 * The one rating of an item that its sticker shows and that [ShelfSort.RATING] uses (P-086, T-103).
 *
 * Without reads, it is the rating of the opinion. Otherwise only the latest read counts: without a rating of this read, the item has no
 * shelf rating. An older rating never takes the place of a missing one.
 *
 * @param readRatings the ratings of the reads, with the latest read first
 */
fun shelfRating(readRatings: List<Rating?>, opinionRating: Rating?): Rating? =
    if (readRatings.isEmpty()) opinionRating else readRatings.first()
