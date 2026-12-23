package io.github.mr3zee.artlibrary.catalog.source

import io.github.mr3zee.artlibrary.catalog.core.QueueClock
import kotlinx.coroutines.delay
import kotlin.coroutines.cancellation.CancellationException
import kotlin.time.ComparableTimeMark
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource

/** Allows [burst] requests at once, and then one more request after each [interval]. */
internal class RateLimit(
    private val burst: Int,
    internal val interval: Duration,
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
            QueueClock.queue { delay(wait) }
        } catch (e: CancellationException) {
            // The caller sends no request, so another caller can.
            synchronized(this) { full -= interval }
            throw e
        }
    }

    /**
     * Waits until all [burst] requests are possible, and takes one of them. So the requests of the users go first, and
     * one of them never waits for more than one request of [BackgroundWork].
     *
     * After [MAX_IDLE_WAIT], the call takes its turn between the users, so steady lookups can't stop a job.
     */
    suspend fun acquireWhenIdle() {
        val end = timeSource.markNow() + MAX_IDLE_WAIT
        while (true) {
            val wait = timeUntilIdle() ?: return
            val left = -end.elapsedNow()
            if (left <= Duration.ZERO) return acquire()
            QueueClock.queue { delay(minOf(wait, left)) }
        }
    }

    /** Takes a request when all of them are possible. Otherwise returns the time until then. */
    private fun timeUntilIdle(): Duration? = synchronized(this) {
        val now = timeSource.markNow()
        if (full > now) return full - now
        full = now + interval
        null
    }

    private companion object {
        val MAX_IDLE_WAIT = 30.seconds
    }
}

private val CONTACT = Regex("""[^\s@]+@[^\s@]+\.[^\s@]+|https?://\S+""")

/** Open Library accepts 3 requests per second from an app with a contact in its user agent, and 1 from others. */
internal fun openLibraryLimit(userAgent: String): RateLimit =
    RateLimit(burst = 3, interval = if (CONTACT.containsMatchIn(userAgent)) 1.seconds / 3 else 1.seconds)
