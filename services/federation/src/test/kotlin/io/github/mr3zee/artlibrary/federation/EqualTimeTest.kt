package io.github.mr3zee.artlibrary.federation

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest

/** The rules of [inEqualTime] with virtual time. `EqualWorkTest` measures the real time. */
@OptIn(ExperimentalCoroutinesApi::class)
class EqualTimeTest {
    private suspend fun TestScope.timeOf(action: suspend () -> Unit): Duration {
        val start = currentTime
        action()
        return (currentTime - start).milliseconds
    }

    /** The timer starts before the work. A delay after the work would keep the difference. */
    @Test
    fun theWorkIsAPartOfTheTime() = runTest {
        for (work in listOf(0, 20, 49)) assertEquals(50.milliseconds, timeOf { inEqualTime(50.milliseconds) { delay(work.milliseconds) } })
        assertEquals(80.milliseconds, timeOf { inEqualTime(50.milliseconds) { delay(80.milliseconds) } })
        assertEquals("result", inEqualTime(50.milliseconds) { "result" })
    }

    @Test
    fun anExceptionComesAfterTheTime() = runTest {
        val time = timeOf {
            assertFailsWith<IllegalStateException> {
                inEqualTime(50.milliseconds) {
                    delay(20.milliseconds)
                    error("The work failed")
                }
            }
        }
        assertEquals(50.milliseconds, time)
    }
}
