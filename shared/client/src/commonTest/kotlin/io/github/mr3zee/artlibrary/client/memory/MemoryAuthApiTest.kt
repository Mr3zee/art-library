package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.client.suite.AuthApiSuite
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.time.Duration.Companion.seconds

class MemoryAuthApiTest : AuthApiSuite() {
    override fun newGateway(mode: RegistrationMode) =
        InMemoryGateway(MemorySeed.EMPTY, registrationMode = mode, clock = clock)

    override fun run(test: suspend () -> Unit) = runTest { test() }

    @OptIn(ExperimentalCoroutinesApi::class)
    @Test
    fun waitsForTheDelay() = runTest {
        InMemoryGateway(delay = 2.seconds).auth.me()
        assertEquals(2_000, testScheduler.currentTime)
    }
}
