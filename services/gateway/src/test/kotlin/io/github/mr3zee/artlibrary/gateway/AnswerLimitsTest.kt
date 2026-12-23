package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.testTimeSource
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.time.Duration.Companion.seconds

private const val MIB = 1024 * 1024

@OptIn(ExperimentalCoroutinesApi::class)
class AnswerLimitsTest {
    private suspend fun assertBusy(call: suspend () -> Unit) {
        val exception = assertFailsWith<ApiException> { call() }
        assertEquals(503 to ApiErrorCode.SERVICE_UNAVAILABLE, exception.status.value to exception.code)
    }

    /** Holds an answer of [mib] until the result completes. */
    private fun TestScope.hold(limits: AnswerLimits, account: String, mib: Int): CompletableDeferred<Unit> {
        val end = CompletableDeferred<Unit>()
        backgroundScope.launch {
            limits.withAnswerOf(account) {
                it.resizeToBytes(mib * MIB)
                end.await()
            }
        }
        runCurrent()
        return end
    }

    @Test
    fun limitsAnswersOfOneAccount() = runTest {
        val limits = AnswerLimits(memoryMib = 1_000, answersPerAccount = 2, maxWait = 5.seconds)
        val first = hold(limits, "ann", 1)
        hold(limits, "ann", 1)
        assertBusy { limits.withAnswerOf("ann") {} }
        assertEquals(5_000, currentTime)
        limits.withAnswerOf("bob") {}
        first.complete(Unit)
        limits.withAnswerOf("ann") {}
        assertEquals(5_000, currentTime)
    }

    @Test
    fun limitsMemoryOfAllAnswers() = runTest {
        val limits = AnswerLimits(memoryMib = 64, maxWait = 5.seconds)
        val large = hold(limits, "ann", 60)
        assertBusy { limits.withAnswerOf("bob") {} }
        large.complete(Unit)
        // It is larger than all the memory, so it gets all of it.
        val huge = hold(limits, "ann", 500)
        assertBusy { limits.withAnswerOf("bob") {} }
        huge.complete(Unit)
        // An answer that is smaller than the start value frees the rest.
        repeat(10) { hold(limits, "account$it", 1) }
        limits.withAnswerOf("bob") {}
    }

    @Test
    fun freesEverythingAfterFailureAndCancellation() = runTest {
        val limits = AnswerLimits(memoryMib = 16, answersPerAccount = 1, maxWait = 5.seconds)
        repeat(3) {
            assertFailsWith<IllegalStateException> { limits.withAnswerOf("ann") { error("x") } }
            val job = launch { limits.withAnswerOf("ann") { awaitCancellation() } }
            runCurrent()
            job.cancel()
            runCurrent()
        }
        val start = currentTime
        limits.withAnswerOf("ann") { it.resizeToBytes(16 * MIB) }
        assertEquals(start, currentTime)
    }

    @Test
    fun waitsOnlyWhileTheRequestHasTime() = runTest {
        val limits = AnswerLimits(answersPerAccount = 1, maxWait = 5.seconds)
        hold(limits, "ann", 1)
        withRequestLimit(1.seconds, testTimeSource) { assertBusy { limits.withAnswerOf("ann") {} } }
        assertEquals(1_000, currentTime)
    }
}
