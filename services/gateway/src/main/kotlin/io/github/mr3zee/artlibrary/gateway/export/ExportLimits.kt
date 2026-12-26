package io.github.mr3zee.artlibrary.gateway.export

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.gateway.ApiException
import io.ktor.http.HttpStatusCode
import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes
import kotlin.time.TimeMark
import kotlin.time.TimeSource

/** An own upload has at most 2 MiB, so this is enough for 2,000 of the largest ones. */
private const val MAX_COVER_BYTES = 4L * 1024 * 1024 * 1024

/**
 * How often and how many exports run. An export reads everything that an account has, so it costs much more than each other request.
 *
 * @param pause the time between the starts of two exports of one account
 * @param maxRunning the exports of all accounts at the same time
 * @param maxCoverBytes the sum of the sizes of the uploaded pictures of one account
 */
internal class ExportLimits(
    private val pause: Duration = 1.minutes,
    private val maxRunning: Int = 2,
    private val maxCoverBytes: Long = MAX_COVER_BYTES,
    private val time: TimeSource = TimeSource.Monotonic,
) {
    private val running = mutableSetOf<Place>()

    /** The last start of each account. A start that is older than [pause] goes away with the next export. */
    private val starts = mutableMapOf<String, TimeMark>()

    /** The place of one running export. */
    inner class Place(val accountId: String) {
        /**
         * Gives the place back. Call it when the work is done, and before the browser can see the end of the answer. Otherwise the next export of a fast browser
         * finds the place still taken. A second call does nothing.
         */
        fun free() = end(this)
    }

    /** Runs [export], or throws the reason why it can't run now. The place is free at the end of [export] at the latest, see [Place.free]. */
    suspend fun <T> withPlace(accountId: String, export: suspend (Place) -> T): T {
        val place = start(accountId)
        try {
            return export(place)
        } finally {
            place.free()
        }
    }

    @Synchronized
    private fun start(accountId: String): Place {
        starts.values.removeAll { it.elapsedNow() >= pause }
        if (running.any { it.accountId == accountId } || accountId in starts) {
            throw ApiException(HttpStatusCode.TooManyRequests, ApiErrorCode.TOO_MANY_REQUESTS, "You asked for a copy a moment ago. Wait a minute.")
        }
        if (running.size >= maxRunning) {
            throw ApiException(
                HttpStatusCode.ServiceUnavailable, ApiErrorCode.SERVICE_UNAVAILABLE, "The library makes copies for other readers now. Try again later.",
            )
        }
        starts[accountId] = time.markNow()
        return Place(accountId).also { running += it }
    }

    @Synchronized
    private fun end(place: Place) {
        running -= place
    }

    fun checkSize(coverBytes: Long) {
        if (coverBytes > maxCoverBytes) {
            throw ApiException(HttpStatusCode.Conflict, ApiErrorCode.EXPORT_TOO_LARGE, "Your pictures are too large for one copy.")
        }
    }
}
