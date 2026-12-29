package io.github.mr3zee.artlibrary.sync

import kotlin.test.Test
import kotlin.test.assertEquals

class StarsTest {
    /** The table of `docs/import-sync.md`. */
    @Test
    fun doublesTheStars() {
        val table = mapOf(
            "" to null, "0" to null, "0.0" to null, "0.25" to "1", "0.5" to "1", "1" to "2", "3.3" to "6.75", "3.5" to "7", "3.75" to "7.5", "4" to "8",
            "4.25" to "8.5", "4.75" to "9.5", "5" to "10",
        )
        for ((stars, rating) in table) {
            val result = ratingOfStars(stars)
            assertEquals(rating to false, result.rating?.text to result.isWrong, stars)
        }
    }

    @Test
    fun aValueOnAStepStaysOnIt() {
        for (quarters in 4..40) {
            val stars = (quarters * 125).toBigDecimal().movePointLeft(3).toPlainString()
            assertEquals(quarters, ratingOfStars(stars).rating?.quarters, stars)
        }
    }

    @Test
    fun aValueOutsideTheScaleIsNoRating() {
        for (stars in listOf("5.01", "6", "-1", "1e9", "four", "4,5", "999")) assertEquals(StarsResult(null, isWrong = true), ratingOfStars(stars), stars)
    }
}
