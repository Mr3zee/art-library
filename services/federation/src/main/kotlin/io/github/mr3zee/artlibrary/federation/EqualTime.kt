package io.github.mr3zee.artlibrary.federation

import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Longer than the lookup of a user and the transactions after it, and too short for a user to see. On 2 busy processors, 95% of the calls
 * need less than 15 ms, and 99% less than 60 ms.
 */
internal val EQUAL_TIME = 50.milliseconds

/**
 * Runs [work] that depends on the recipient of a message. It ends after [time] or later, also with an exception, so its time tells
 * nothing about the recipient (P-046).
 *
 * The same statements aren't enough: PostgreSQL needs up to 0.15 ms more or less for them, because one recipient has a row to change and
 * another one gets a new row. So [work] must have the lookup and all transactions after it.
 *
 * The timer starts before [work]. A delay after it would keep the difference.
 *
 * @param time [EQUAL_TIME], except in a test
 */
internal suspend fun <T> inEqualTime(time: Duration, work: suspend () -> T): T = coroutineScope {
    val timer = launch(start = CoroutineStart.UNDISPATCHED) { delay(time) }
    try {
        work()
    } finally {
        timer.join()
    }
}
