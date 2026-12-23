package io.github.mr3zee.artlibrary.common.federation

import kotlin.time.Duration
import kotlin.time.Duration.Companion.nanoseconds

/**
 * Allows [limit] events for each key in one [window]. The window of a key starts with its first event, so two windows
 * next to each other can have twice the limit in a short time.
 *
 * It holds at most [maxKeys] keys. For one more key, it forgets the key with the oldest window. Otherwise a stranger with
 * many addresses could lock out all others.
 *
 * @param nanoTime the time since any fixed moment. It never goes back.
 */
class RateLimiter<Key : Any>(
    private val limit: Int,
    private val window: Duration,
    private val maxKeys: Int = 10_000,
    private val nanoTime: () -> Long,
) {
    internal constructor(limit: Int, window: Duration, clock: FederationClock, maxKeys: Int = 10_000) :
        this(limit, window, maxKeys, clock::nanoTime)

    private class Window(val start: Long, var events: Int)

    /** In the order of the start. */
    private val windows = LinkedHashMap<Key, Window>()

    /** Counts one event. Returns `null` when the limit allows it, otherwise the time to wait. */
    @Synchronized
    fun tryAcquire(key: Key): Duration? {
        val now = nanoTime()
        val oldest = windows.values.iterator()
        while (oldest.hasNext() && now - oldest.next().start >= window.inWholeNanoseconds) oldest.remove()
        val current = windows[key]
        if (current == null) {
            if (windows.size == maxKeys) windows.remove(windows.keys.first())
            windows[key] = Window(now, 1)
            return null
        }
        if (current.events >= limit) return window - (now - current.start).nanoseconds
        current.events++
        return null
    }

    /** Takes back one event of [key]. */
    @Synchronized
    fun giveBack(key: Key) {
        val current = windows[key] ?: return
        if (current.events > 0) current.events--
    }

    @get:Synchronized
    val size: Int get() = windows.size
}
