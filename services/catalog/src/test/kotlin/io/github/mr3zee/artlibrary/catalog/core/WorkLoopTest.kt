package io.github.mr3zee.artlibrary.catalog.core

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.minutes

@OptIn(ExperimentalCoroutinesApi::class)
class WorkLoopTest {
    @Test
    fun continuesAfterErrorAndStopsAfterCancellation() = runTest {
        val steps = mutableListOf<Long>()
        val loop = WorkLoop("The test")
        val work = launch {
            loop.run {
                steps += currentTime
                if (steps.size == 1) throw OutOfMemoryError("test")
                null
            }
        }
        delay(1.minutes)
        assertEquals(listOf(0L, 10_000L), steps)
        assertTrue(work.isActive)
        loop.wake()
        delay(1)
        assertEquals(3, steps.size)
        work.cancelAndJoin()
        assertTrue(work.isCancelled)
    }
}
