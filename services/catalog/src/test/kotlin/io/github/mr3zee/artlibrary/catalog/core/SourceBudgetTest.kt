package io.github.mr3zee.artlibrary.catalog.core

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.testTimeSource
import java.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

@OptIn(ExperimentalCoroutinesApi::class)
class SourceBudgetTest {
    @Test
    fun allRequestsShareTheTime() = runTest {
        val budget = SourceBudget(8.seconds, testTimeSource)
        assertEquals(Answer.Unavailable, budget.ask("first", isLast = false) { awaitCancellation() })
        assertEquals(5_000, currentTime)
        assertEquals(Answer.Value(1), budget.ask("second") { delay(2.seconds); 1 })
        assertEquals(1.seconds, budget.left)
        assertEquals(Answer.Unavailable, budget.ask("third") { awaitCancellation() })
        assertEquals(8_000, currentTime)
        assertEquals(Duration.ZERO, budget.left)
        assertEquals(Answer.Unavailable, budget.ask("fourth") { 1 })
    }

    @Test
    fun timeInTheQueueIsNotTimeOfTheSource() = runTest {
        val budget = SourceBudget(8.seconds, testTimeSource)
        // 3 seconds in the queue and 4.5 seconds for the answer.
        val answer = budget.ask("first", isLast = false) {
            delay(1.seconds)
            QueueClock.queue { delay(3.seconds) }
            delay(3.5.seconds)
            1
        }
        assertEquals(Answer.Value(1), answer)
        assertEquals(7_500, currentTime)
    }

    @Test
    fun queueUsesTheTotalTime() = runTest {
        val budget = SourceBudget(8.seconds, testTimeSource)
        val answer = budget.ask("first", isLast = false) { QueueClock.queue { awaitCancellation() } }
        assertEquals(Answer.Unavailable, answer)
        assertEquals(8_000, currentTime)
        assertEquals(Duration.ZERO, budget.left)
    }

    @Test
    fun describesTheCause() {
        val failure = IOException("no answer", IllegalStateException("closed"))
        assertEquals(
            "java.io.IOException: no answer, caused by java.lang.IllegalStateException: closed",
            failure.withCauses(),
        )
    }

    @Test
    fun failureIsNoAnswer() = runTest {
        val budget = SourceBudget(8.seconds, testTimeSource)
        for (failure in listOf(IOException("x"), IllegalStateException("x"))) {
            assertEquals(Answer.Unavailable, budget.ask("source") { throw failure })
        }
        assertEquals(Answer.Value(null), budget.ask("source") { null })
    }
}
