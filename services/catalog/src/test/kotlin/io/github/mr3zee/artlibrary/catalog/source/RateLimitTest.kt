package io.github.mr3zee.artlibrary.catalog.source

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.testTimeSource
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

@OptIn(ExperimentalCoroutinesApi::class)
class RateLimitTest {
    @Test
    fun allowsBurstAndThenOneRequestPerInterval() = runTest {
        val limit = RateLimit(burst = 3, interval = 1.seconds, testTimeSource)
        val times = List(5) { limit.acquire(); currentTime }
        assertEquals(listOf(0L, 0L, 0L, 1_000L, 2_000L), times)

        delay(2.seconds)
        val later = List(3) { limit.acquire(); currentTime }
        assertEquals(listOf(4_000L, 4_000L, 5_000L), later)
    }

    @Test
    fun cancelledRequestUsesNothing() = runTest {
        val limit = RateLimit(burst = 1, interval = 1.seconds, testTimeSource)
        limit.acquire()
        repeat(5) { assertNull(withTimeoutOrNull(100.milliseconds) { limit.acquire() }) }
        limit.acquire()
        assertEquals(1_000, currentTime)
    }
}
