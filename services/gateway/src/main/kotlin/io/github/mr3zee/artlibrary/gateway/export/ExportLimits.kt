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
    private val running = mutableSetOf<String>()

    /** The last start of each account. A start that is older than [pause] goes away with the next export. */
    private val starts = mutableMapOf<String, TimeMark>()

    /** Runs [export], or throws the reason why it can't run now. */
    suspend fun <T> withPlace(accountId: String, export: suspend () -> T): T {
        start(accountId)
        try {
            return export()
        } finally {
            end(accountId)
        }
    }

    @Synchronized
    private fun start(accountId: String) {
        starts.values.removeAll { it.elapsedNow() >= pause }
        if (accountId in running || accountId in starts) {
            throw ApiException(HttpStatusCode.TooManyRequests, ApiErrorCode.TOO_MANY_REQUESTS, "You asked for a copy a moment ago. Wait a minute.")
        }
        if (running.size >= maxRunning) {
            throw ApiException(
                HttpStatusCode.ServiceUnavailable, ApiErrorCode.SERVICE_UNAVAILABLE, "The library makes copies for other readers now. Try again later.",
            )
        }
        running += accountId
        starts[accountId] = time.markNow()
    }

    @Synchronized
    private fun end(accountId: String) {
        running -= accountId
    }

    fun checkSize(coverBytes: Long) {
        if (coverBytes > maxCoverBytes) {
            throw ApiException(HttpStatusCode.Conflict, ApiErrorCode.EXPORT_TOO_LARGE, "Your pictures are too large for one copy.")
        }
    }
}
