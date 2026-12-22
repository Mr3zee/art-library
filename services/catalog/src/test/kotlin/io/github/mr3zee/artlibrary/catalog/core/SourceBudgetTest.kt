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
    fun failureIsNoAnswer() = runTest {
        val budget = SourceBudget(8.seconds, testTimeSource)
        for (failure in listOf(IOException("x"), IllegalStateException("x"))) {
            assertEquals(Answer.Unavailable, budget.ask("source") { throw failure })
        }
        assertEquals(Answer.Value(null), budget.ask("source") { null })
    }
}
