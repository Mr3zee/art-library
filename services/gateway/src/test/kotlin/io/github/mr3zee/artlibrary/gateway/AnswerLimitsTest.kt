package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.testTimeSource
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds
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
        val large = hold(limits, "ann", 30)
        // It is larger than the share of the account, so it gets the complete share.
        val huge = hold(limits, "bob", 500)
        assertBusy { limits.withAnswerOf("eve") {} }
        assertEquals(5_000, currentTime)
        huge.complete(Unit)
        limits.withAnswerOf("eve") {}
        large.complete(Unit)
        // An answer that is smaller than the start value frees the rest.
        repeat(10) { hold(limits, "account$it", 1) }
        limits.withAnswerOf("eve") {}
        assertEquals(5_000, currentTime)
    }

    @Test
    fun oneAccountGetsHalfOfTheMemory() = runTest {
        val limits = AnswerLimits(memoryMib = 200, maxWait = 5.seconds)
        val first = hold(limits, "ann", 60)
        hold(limits, "ann", 24)
        // The third answer waits. It must not stop the answers of other accounts.
        val third = async { limits.withAnswerOf("ann") { it.resizeToBytes(50 * MIB) } }
        runCurrent()
        limits.withAnswerOf("bob") { it.resizeToBytes(100 * MIB) }
        assertEquals(0, currentTime)
        assertFalse(third.isCompleted)
        first.complete(Unit)
        third.await()
        assertEquals(0, currentTime)
    }

    @Test
    fun largeAnswersDoNotBlockEachOther() = runTest {
        // The first parts of four answers use all the memory: of all accounts, or of one account.
        for ((memoryMib, accounts) in listOf(64 to listOf("ann", "bob", "eve", "joe"), 128 to List(4) { "ann" })) {
            val limits = AnswerLimits(memoryMib, maxWait = 5.seconds)
            val start = currentTime
            val answers = accounts.map { account ->
                async {
                    limits.withAnswerOf(account) {
                        delay(1.seconds)
                        it.resizeToBytes(30 * MIB)
                        delay(1.seconds)
                    }
                }
            }
            answers.awaitAll()
            assertEquals(3_000, currentTime - start)
        }
    }

    @Test
    fun limitsCompleteAnswersThatWaitForMemory() = runTest {
        for ((memoryMib, starts, granted) in listOf(Triple(64, 4, 2), Triple(256, 16, 8))) {
            val limits = AnswerLimits(memoryMib, maxWait = 5.seconds)
            var complete = 0
            var most = 0
            val answers = List(40) { index ->
                async {
                    try {
                        limits.withAnswerOf("account$index") {
                            delay(500.milliseconds)
                            most = maxOf(most, ++complete)
                            try {
                                it.resizeToBytes(30 * MIB)
                                // The browser is slow.
                                delay(10.seconds)
                            } finally {
                                complete--
                            }
                        }
                        1
                    } catch (_: ApiException) {
                        0
                    }
                }
            }
            val served = answers.awaitAll().sum()
            assertTrue(most <= starts + granted, "$most complete answers with $memoryMib MiB")
            assertTrue(served >= granted, "$served answers with $memoryMib MiB")
            assertEquals(0, complete)
        }
    }

    @Test
    fun waitingAnswersOfOneAccountDoNotStopOthers() = runTest {
        val limits = AnswerLimits(memoryMib = 64, maxWait = 5.seconds)
        // The services need long for the first two answers. The other two wait for the memory of the account.
        val waiting = List(4) { async { runCatching { limits.withAnswerOf("ann") { awaitCancellation() } } } }
        runCurrent()
        limits.withAnswerOf("bob") { it.resizeToBytes(32 * MIB) }
        assertEquals(0, currentTime)
        waiting.forEach { it.cancel() }
    }

    @Test
    fun freesEverythingAfterFailureAndCancellation() = runTest {
        val limits = AnswerLimits(memoryMib = 32, answersPerAccount = 1, maxWait = 5.seconds)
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
