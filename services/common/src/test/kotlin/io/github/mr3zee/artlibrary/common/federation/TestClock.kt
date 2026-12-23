package io.github.mr3zee.artlibrary.common.federation

import java.time.Instant
import java.util.concurrent.TimeUnit
import kotlin.time.Duration
import kotlin.time.toJavaDuration

/** A clock that only moves with [advance], which also runs the timers. */
internal class TestClock : FederationClock {
    private class Timer(val time: Long, val task: () -> Unit)

    private val timers = mutableListOf<Timer>()
    private var nanos = 0L

    /** A test can change it without a change of [nanoTime]. */
    @Volatile
    var time: Instant = Instant.ofEpochSecond(1782212400)

    override fun now(): Instant = time

    @Synchronized
    override fun nanoTime(): Long = nanos

    @Synchronized
    override fun schedule(delay: Duration, task: () -> Unit): () -> Unit {
        val timer = Timer(nanos + delay.inWholeNanoseconds, task)
        timers += timer
        scheduled++
        return { synchronized(this) { timers -= timer } }
    }

    /** All timers since the start. */
    @get:Synchronized
    var scheduled = 0
        private set

    @get:Synchronized
    val timerCount: Int get() = timers.size

    fun advance(duration: Duration) {
        val due = synchronized(this) {
            nanos += duration.inWholeNanoseconds
            time += duration.toJavaDuration()
            timers.filter { it.time <= nanos }.also { timers -= it.toSet() }
        }
        due.forEach { it.task() }
    }
}

internal fun await(condition: () -> Boolean) {
    val end = System.nanoTime() + TimeUnit.SECONDS.toNanos(20)
    while (!condition()) {
        check(System.nanoTime() < end) { "The condition didn't become true." }
        Thread.sleep(5)
    }
}
