package io.github.mr3zee.artlibrary.federation

import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.nanoseconds
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.coroutines.yield

/**
 * Longer than the lookup of a user and the transactions after it, and too short for a user to see. On 2 busy processors, 95% of the calls
 * need less than 15 ms, and 99% less than 60 ms.
 */
internal val EQUAL_TIME = 50.milliseconds

/** One thread, so all exact waits together need one processor core at most. They must not take a thread of the other calls. */
private val exactWaits = Dispatchers.IO.limitedParallelism(1)

/**
 * The fixed time for work that depends on the recipient of a message (P-046, T-137).
 *
 * @property time [EQUAL_TIME], except in a test
 * @property exactWait the last part of the time, which doesn't use a timer. Longer than the usual delay of a timer, up to about 1 ms.
 * @property nanoTime the time since any fixed moment. It never goes back.
 */
internal class EqualTime(
    private val time: Duration = EQUAL_TIME,
    private val exactWait: Duration = 2.milliseconds,
    private val nanoTime: () -> Long = System::nanoTime,
) {
    /**
     * Runs [work]. It ends [time] after its start, also with an exception, so its time tells nothing about the recipient. Only work that takes
     * longer ends later.
     *
     * The same statements aren't enough: PostgreSQL needs up to 0.15 ms more or less for them, because one recipient has a row to change and
     * another one gets a new row. So [work] must have the lookup and all transactions after it.
     */
    suspend operator fun <T> invoke(work: suspend () -> T): T {
        val end = nanoTime() + time.inWholeNanoseconds
        return try {
            work()
        } finally {
            waitExactlyUntil(end)
        }
    }

    /**
     * A timer alone wakes 0.3 to 0.8 ms late, and this delay depends on the length of the work before it. So the timer ends early, and a loop
     * waits for the rest. The loop needs a processor core for [exactWait] at most.
     *
     * With [yield], all waits at the same time take turns in the one thread. Otherwise a wait could end up to [exactWait] late, after one with
     * a later end, and other senders could cause that.
     */
    private suspend fun waitExactlyUntil(end: Long) {
        delay((end - nanoTime()).nanoseconds - exactWait)
        if (end - nanoTime() <= 0) return
        withContext(exactWaits) {
            while (end - nanoTime() > 0) yield()
        }
    }
}
