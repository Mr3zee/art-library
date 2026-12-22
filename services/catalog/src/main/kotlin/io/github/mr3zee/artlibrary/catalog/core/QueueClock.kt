package io.github.mr3zee.artlibrary.catalog.core

import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.AbstractCoroutineContextElement
import kotlin.coroutines.CoroutineContext
import kotlin.time.Duration
import kotlin.time.TimeMark
import kotlin.time.TimeSource

/**
 * Measures the time of a request to a source without the time that the request waits for other requests of this
 * service. So a queue in this service doesn't look like a slow source.
 */
internal class QueueClock(private val timeSource: TimeSource = TimeSource.Monotonic) :
    AbstractCoroutineContextElement(QueueClock) {
    private val start = timeSource.markNow()
    private var waited = Duration.ZERO
    private var waitStart: TimeMark? = null

    val active: Duration
        get() = synchronized(this) { start.elapsedNow() - waited - (waitStart?.elapsedNow() ?: Duration.ZERO) }

    private fun startWait() = synchronized(this) { waitStart = timeSource.markNow() }

    private fun endWait() = synchronized(this) {
        waited += waitStart?.elapsedNow() ?: Duration.ZERO
        waitStart = null
    }

    companion object Key : CoroutineContext.Key<QueueClock> {
        /** Runs [wait], which waits for other requests of this service. */
        suspend fun queue(wait: suspend () -> Unit) {
            val clock = currentCoroutineContext()[Key]
            clock?.startWait()
            try {
                wait()
            } finally {
                clock?.endWait()
            }
        }
    }
}

/** Returns `null` when [block] is active for longer than [limit]. The time in [QueueClock.queue] doesn't count. */
internal suspend fun <T> withActiveTimeoutOrNull(limit: Duration, block: suspend () -> T): T? {
    val clock = currentCoroutineContext()[QueueClock] ?: QueueClock()
    val end = clock.active + limit
    return withContext(clock) {
        coroutineScope {
            val work = async { block() }
            while (true) {
                val left = end - clock.active
                if (left <= Duration.ZERO) break
                withTimeoutOrNull(left) { work.join() }
                if (work.isCompleted) return@coroutineScope work.await()
            }
            work.cancel()
            null
        }
    }
}
