package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.valueOrNull
import java.math.BigDecimal
import java.math.RoundingMode

/** @property isWrong the source has a value, and it isn't on the scale from 0 to 5 */
internal data class StarsResult(val rating: Rating?, val isWrong: Boolean)

private val STARS = Regex("[0-9]{1,3}(\\.[0-9]{1,20})?")

/** Doubles the stars, and takes the next step of 0.25 (P-070, T-105). It computes with the decimal text: a binary fraction can go up one step too much. */
internal fun ratingOfStars(text: String): StarsResult {
    if (text.isEmpty()) return StarsResult(null, isWrong = false)
    if (!STARS.matches(text)) return StarsResult(null, isWrong = true)
    val stars = BigDecimal(text)
    if (stars.signum() == 0) return StarsResult(null, isWrong = false)
    val quarters = (stars * BigDecimal(8)).setScale(0, RoundingMode.CEILING).toInt().coerceAtLeast(Rating.MIN_QUARTERS)
    val rating = if (stars > BigDecimal(5)) null else Rating.ofQuarters(quarters).valueOrNull()
    return StarsResult(rating, isWrong = rating == null)
}
