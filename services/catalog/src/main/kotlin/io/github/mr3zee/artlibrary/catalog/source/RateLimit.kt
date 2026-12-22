package io.github.mr3zee.artlibrary.catalog.source

import kotlinx.coroutines.delay
import kotlin.coroutines.cancellation.CancellationException
import kotlin.time.ComparableTimeMark
import kotlin.time.Duration
import kotlin.time.TimeSource

/** Allows [burst] requests at once, and then one more request after each [interval]. */
internal class RateLimit(
    private val burst: Int,
    private val interval: Duration,
    private val timeSource: TimeSource.WithComparableMarks = TimeSource.Monotonic,
) {
    /** The time when all [burst] requests are possible again. */
    private var full: ComparableTimeMark = timeSource.markNow()

    /** Waits until the next request is possible. */
    suspend fun acquire() {
        val wait = synchronized(this) {
            val now = timeSource.markNow()
            full = maxOf(full, now) + interval
            full - now - interval * burst
        }
        try {
            // Does nothing for a negative time.
            delay(wait)
        } catch (e: CancellationException) {
            // The caller sends no request, so another caller can.
            synchronized(this) { full -= interval }
            throw e
        }
    }
}
