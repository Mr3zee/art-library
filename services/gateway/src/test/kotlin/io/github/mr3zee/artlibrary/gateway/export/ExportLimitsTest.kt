package io.github.mr3zee.artlibrary.gateway.export

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.gateway.ApiException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TestTimeSource
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest

@OptIn(ExperimentalCoroutinesApi::class)
class ExportLimitsTest {
    private val time = TestTimeSource()
    private val limits = ExportLimits(pause = 1.minutes, maxRunning = 2, maxCoverBytes = 100, time = time)

    private suspend fun assertFails(status: Int, code: ApiErrorCode, call: suspend () -> Unit) {
        val exception = assertFailsWith<ApiException> { call() }
        assertEquals(status to code, exception.status.value to exception.code)
    }

    private suspend fun assertPause(account: String) = assertFails(429, ApiErrorCode.TOO_MANY_REQUESTS) { limits.withPlace(account) {} }

    private fun TestScope.hold(account: String) = backgroundScope.launch { limits.withPlace(account) { awaitCancellation() } }.also { runCurrent() }

    @Test
    fun oneStartAMinute() = runTest {
        limits.withPlace("ann") {}
        assertPause("ann")
        time += 59.seconds
        assertPause("ann")
        // A refused start doesn't count as a start.
        time += 1.seconds
        limits.withPlace("ann") {}
    }

    /** Also when it takes longer than the pause. */
    @Test
    fun oneExportOfAnAccountAtATime() = runTest {
        val job = hold("ann")
        time += 5.minutes
        assertPause("ann")
        job.cancel()
        runCurrent()
        limits.withPlace("ann") {}
    }

    @Test
    fun allAccountsShareThePlaces() = runTest {
        hold("ann")
        val bob = hold("bob")
        assertFails(503, ApiErrorCode.SERVICE_UNAVAILABLE) { limits.withPlace("eve") {} }
        bob.cancel()
        runCurrent()
        // The refused start of before doesn't make a pause.
        limits.withPlace("eve") {}
    }

    @Test
    fun aFailureFreesThePlace() = runTest {
        for (account in listOf("ann", "bob", "eve")) assertFailsWith<IllegalStateException> { limits.withPlace(account) { error("x") } }
        limits.withPlace("joe") {}
    }

    /** The late end of the first export must not take the place of the second one away. */
    @Test
    fun aPlaceCanBeFreeBeforeTheEnd() = runTest {
        limits.withPlace("ann") { first ->
            first.free()
            time += 1.minutes
            val second = hold("ann")
            first.free()
            time += 1.minutes
            assertPause("ann")
            second.cancel()
        }
    }

    @Test
    fun picturesHaveALimit() = runTest {
        limits.checkSize(100)
        assertFails(409, ApiErrorCode.EXPORT_TOO_LARGE) { limits.checkSize(101) }
    }
}
