package io.github.mr3zee.artlibrary.federation

import java.util.concurrent.atomic.AtomicLong
import kotlin.math.sqrt
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import kotlin.time.Duration
import kotlin.time.Duration.Companion.microseconds
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.nanoseconds
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource
import kotlin.time.measureTime
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withTimeout
import org.junit.jupiter.api.Tag

/** The rules of [EqualTime]. `EqualWorkTest` measures the complete calls. */
@OptIn(ExperimentalCoroutinesApi::class)
class EqualTimeTest {
    /** The virtual time of the delays. Each look at the clock takes [LOOK], so a loop that waits for a time ends. */
    private class FakeClock(private val scope: TestScope) {
        private val looks = AtomicLong()

        fun nanoTime(): Long = scope.currentTime * 1_000_000 + looks.incrementAndGet() * LOOK.inWholeNanoseconds

        suspend fun timeOf(action: suspend () -> Unit): Duration {
            val start = nanoTime()
            action()
            return (nanoTime() - start).nanoseconds
        }
    }

    private fun assertEndsAt(expected: Duration, time: Duration, what: String) =
        assertTrue(time in expected..expected + LOOK * 5, "$what: $time instead of $expected")

    /** The delay of a timer is in whole milliseconds, and the end must not show that either. */
    @Test
    fun theTimeDoesNotDependOnTheWork() = runTest {
        val clock = FakeClock(this)
        for (work in listOf(0, 1, 20, 47, 48, 49)) {
            val time = clock.timeOf { EqualTime(TIME, nanoTime = clock::nanoTime)() { delay(work.milliseconds) } }
            assertEndsAt(TIME, time, "$work ms of work")
        }
        val time = clock.timeOf { EqualTime(TIME, nanoTime = clock::nanoTime)() { delay(80.milliseconds) } }
        assertEndsAt(80.milliseconds, time, "Work that takes longer")
        assertEquals("result", EqualTime(TIME, nanoTime = clock::nanoTime)() { "result" })
    }

    @Test
    fun anExceptionComesAfterTheTime() = runTest {
        val clock = FakeClock(this)
        val time = clock.timeOf {
            assertFailsWith<IllegalStateException> {
                EqualTime(TIME, nanoTime = clock::nanoTime)() {
                    delay(20.milliseconds)
                    error("The work failed")
                }
            }
        }
        assertEndsAt(TIME, time, "An exception")
    }

    /** Both calls are in the exact wait. The one that came later has the earlier end. */
    @Test
    fun aWaitDoesNotDelayAnotherOne() = runBlocking {
        val now = AtomicLong()
        fun start(time: Duration) = async(start = CoroutineStart.UNDISPATCHED) { EqualTime(time, exactWait = time, now::get)() { } }
        val first = start(TIME)
        val second = start(TIME - 1.milliseconds)
        try {
            now.set((TIME - 1.milliseconds).inWholeNanoseconds)
            withTimeout(10.seconds) { second.await() }
            assertTrue(first.isActive)
        } finally {
            now.set(TIME.inWholeNanoseconds)
        }
        first.await()
    }

    /**
     * A timer without the exact wait ends 0.3 to 0.8 ms late, and the median depends on the work by up to 0.4 ms.
     *
     * The test adds rounds until the interval of each median is narrow enough (T-123). Only the width decides about the end, not the
     * difference. So more rounds don't make a false result more probable.
     */
    @Test
    @Tag("timing")
    fun theRealTimeDoesNotDependOnTheWork() = runBlocking {
        val inEqualTime = EqualTime(SHORT_TIME)
        val late = listOf(1, 5, 9, 13, 17, 21).associateWith { mutableListOf<Duration>() }
        val random = Random(46)
        suspend fun measure(rounds: Int) = repeat(rounds) {
            for (work in late.keys.shuffled(random)) late.getValue(work) += measureTime { inEqualTime { delay(work.milliseconds) } } - SHORT_TIME
        }
        measure(WARM_UP)
        late.values.forEach { it.clear() }
        val end = TimeSource.Monotonic.markNow() + 5.minutes
        do measure(ROUNDS) while (late.values.any { widthOfMedian(it) > MAX_WIDTH } && end.hasNotPassedNow())

        val medians = late.mapValues { (_, times) -> median(times) }
        for ((work, times) in late) println("$work ms of work: median ${medians[work]} late, 90% below ${times.sorted()[times.size * 9 / 10]}")
        val widths = late.values.map { widthOfMedian(it) }
        assertTrue(widths.max() <= MAX_WIDTH, "The machine was too busy to measure: run this task alone. Widths: $widths, medians: $medians")
        val spread = medians.values.max() - medians.values.min()
        println("The medians differ by $spread after ${late.values.first().size} rounds")
        assertTrue(spread < MAX_SPREAD, "The medians differ by $spread: $medians")
    }

    private fun median(times: List<Duration>): Duration = times.sorted()[times.size / 2]

    /** The number of values below the median has a binomial distribution, so 95% of the medians are within the root of the number of values. */
    private fun widthOfMedian(times: List<Duration>): Duration {
        val sorted = times.sorted()
        val distance = sqrt(times.size.toDouble()).toInt()
        return sorted[times.size / 2 + distance] - sorted[times.size / 2 - distance]
    }

    private companion object {
        val TIME = 50.milliseconds

        /** Longer than the longest work and the exact wait together, and short, so the test has many rounds. */
        val SHORT_TIME = 25.milliseconds
        val LOOK = 10.microseconds
        const val WARM_UP = 20
        const val ROUNDS = 100

        /** Smaller than the difference of two real recipients in PostgreSQL, about 0.1 ms. */
        val MAX_SPREAD = 50.microseconds

        /** With this width, equal times differ by 50 microseconds in fewer than 1 of 1,000 runs. */
        val MAX_WIDTH = 30.microseconds
    }
}
