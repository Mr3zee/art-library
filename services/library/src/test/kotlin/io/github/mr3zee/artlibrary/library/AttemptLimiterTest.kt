package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.common.RequestSource
import io.github.mr3zee.artlibrary.library.account.Attempt
import io.github.mr3zee.artlibrary.library.account.AttemptLimit
import io.github.mr3zee.artlibrary.library.account.AttemptLimits
import io.github.mr3zee.artlibrary.library.account.InMemoryAttemptLimiter
import io.github.mr3zee.artlibrary.library.account.SourceLimit
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TestTimeSource
import kotlinx.coroutines.runBlocking

class AttemptLimiterTest {
    private val time = TestTimeSource()
    private var names = 0

    private fun ipv4(number: Int) = "10.${number / 65536}.${number / 256 % 256}.${number % 256}".let { RequestSource(it, it) }

    /** Each attempt has another user name, so its limit has no effect. */
    private suspend fun InMemoryAttemptLimiter.next(source: RequestSource): Attempt? = start("user${names++}", source)

    @Test
    fun oneSourceCannotBlockAnotherOne() = runBlocking {
        for (limits in listOf(AttemptLimits(), AttemptLimits.REGISTRATION)) {
            val limiter = InMemoryAttemptLimiter(limits, time)
            // A stranger with a complete IPv6 network of 48 bits, and one with an IPv4 address.
            repeat(2_000) { limiter.next(RequestSource("network ${it % 500}", "site")) }
            repeat(2_000) { limiter.next(ipv4(1)) }
            assertNull(limiter.next(RequestSource("network 501", "site")))
            assertNull(limiter.next(ipv4(1)))
            assertNotNull(limiter.next(ipv4(2)))
        }
    }

    @Test
    fun limitsFailuresOfAddressAndSite() = runBlocking {
        val limits = NO_LIMITS.copy(failures = SourceLimit(AttemptLimit(2, 15.minutes), AttemptLimit(3, 15.minutes)))
        val limiter = InMemoryAttemptLimiter(limits, time)
        val first = RequestSource("a", "site")
        repeat(2) { assertNotNull(limiter.next(first)).failed() }
        assertNull(limiter.next(first))
        // An attempt over the limit doesn't count for the site.
        assertNotNull(limiter.next(RequestSource("b", "site")))
        assertNull(limiter.next(RequestSource("c", "site")))
        time += 15.minutes - 1.seconds
        assertNull(limiter.next(first))
        time += 1.seconds
        assertNotNull(limiter.next(first))
        Unit
    }

    @Test
    fun successIsNoFailureAndDoesNotDeleteFailures() = runBlocking {
        val limiter = InMemoryAttemptLimiter(NO_LIMITS.copy(failures = SourceLimit(2, 15.minutes)), time)
        repeat(50) { assertNotNull(limiter.next(ipv4(1))).succeeded() }
        assertNotNull(limiter.next(ipv4(1))).failed()
        val attempt = assertNotNull(limiter.next(ipv4(1)))
        assertNull(limiter.next(ipv4(1)))
        // The second call must not remove the other failure.
        repeat(2) { attempt.succeeded() }
        // An attempt without a result counts.
        assertNotNull(limiter.next(ipv4(1)))
        assertNull(limiter.next(ipv4(1)))
    }

    @Test
    fun successfulAttemptsHaveALimitForOneMinute() = runBlocking {
        val limiter = InMemoryAttemptLimiter(NO_LIMITS.copy(requests = SourceLimit(3, 1.minutes)), time)
        repeat(3) { assertNotNull(limiter.next(ipv4(1))).succeeded() }
        assertNull(limiter.next(ipv4(1)))
        assertNotNull(limiter.next(ipv4(2)))
        time += 1.minutes
        assertNotNull(limiter.next(ipv4(1)))
        Unit
    }

    @Test
    fun limitsSuccesses() = runBlocking {
        val limiter = InMemoryAttemptLimiter(NO_LIMITS.copy(successes = SourceLimit(2, 1.days)), time)
        repeat(5) { assertNotNull(limiter.next(ipv4(1))).failed() }
        assertNotNull(limiter.next(ipv4(1))).succeeded()
        // An attempt that still runs can become a success.
        val running = assertNotNull(limiter.next(ipv4(1)))
        assertNull(limiter.next(ipv4(1)))
        running.failed()
        assertNotNull(limiter.next(ipv4(1))).succeeded()
        time += 23.hours
        assertNull(limiter.next(ipv4(1)))
        time += 1.hours
        assertNotNull(limiter.next(ipv4(1)))
        Unit
    }

    @Test
    fun userNameHasOneLimitForAllSources() = runBlocking {
        val limiter = InMemoryAttemptLimiter(AttemptLimits(), time)
        repeat(10) { assertNotNull(limiter.start("ann", ipv4(it))) }
        assertNull(limiter.start("ann", ipv4(100)))
        assertNotNull(limiter.start("bob", ipv4(100))).succeeded()
        assertNull(limiter.start("ann", ipv4(100)))
    }

    @Test
    fun memoryHasALimit() = runBlocking {
        val limits = NO_LIMITS.copy(remembersSources = false, failures = SourceLimit(1, 15.minutes), successes = SourceLimit(100, 1.days))
        val limiter = InMemoryAttemptLimiter(limits, time, maxKeys = 10)
        // The instance, and 10 keys for the user names and for the addresses and the sites of three counts.
        val largest = 1 + 10 + 3 * 2 * 10
        repeat(100) {
            assertNotNull(limiter.next(ipv4(it)))
            assertTrue(limiter.size <= largest)
        }
        assertEquals(largest, limiter.size)
        // The count forgets the oldest source only.
        assertNull(limiter.next(ipv4(99)))
        assertNull(limiter.next(ipv4(90)))
        assertNotNull(limiter.next(ipv4(89)))

        time += 2.days
        limiter.next(ipv4(1))
        assertEquals(1 + 1 + 3 * 2, limiter.size)
    }

    private suspend fun InMemoryAttemptLimiter.isBlocked(name: String, source: RequestSource) = start(name, source)?.broke() == null

    private suspend fun InMemoryAttemptLimiter.block(name: String) {
        do {
            val attempt = start(name, ipv4(names++))
        } while (attempt != null)
    }

    private suspend fun InMemoryAttemptLimiter.signIn(name: String, source: RequestSource) =
        assertNotNull(start(name, source)).succeeded()

    @Test
    fun remembersTheLastSourcesOfAUserName() = runBlocking {
        val limiter = InMemoryAttemptLimiter(NO_LIMITS.copy(userName = AttemptLimit(10, 15.minutes)), time)
        names = 1_000
        for (number in 1..6) limiter.signIn("ann", ipv4(number))
        // A new sign-in from the second source makes the third one the oldest.
        limiter.signIn("ann", ipv4(2))
        limiter.signIn("ann", ipv4(7))
        limiter.block("ann")
        assertEquals(listOf(2, 4, 5, 6, 7), (1..8).filter { !limiter.isBlocked("ann", ipv4(it)) }.sorted())
        // The source has this right for this user name only.
        limiter.block("bob")
        assertTrue(limiter.isBlocked("bob", ipv4(7)))

        // A sign-in from a remembered source doesn't delete the count of the strangers.
        limiter.signIn("ann", ipv4(7))
        assertTrue(limiter.isBlocked("ann", ipv4(8)))

        time += 30.days - 1.seconds
        limiter.block("ann")
        assertTrue(!limiter.isBlocked("ann", ipv4(7)))
        time += 1.seconds
        assertTrue(limiter.isBlocked("ann", ipv4(7)))
    }

    @Test
    fun rememberedSourceHasTheOtherLimits() = runBlocking {
        val limiter = InMemoryAttemptLimiter(AttemptLimits(), time)
        limiter.signIn("ann", ipv4(1))
        repeat(10) { assertNotNull(limiter.start("ann", ipv4(1))).failed() }
        assertNull(limiter.start("ann", ipv4(1)))
        time += 15.minutes
        repeat(30) { limiter.next(ipv4(1)) }
        assertNull(limiter.start("ann", ipv4(1)))
    }

    @Test
    fun failureOrMissingSourceIsNotRemembered() = runBlocking {
        val limiter = InMemoryAttemptLimiter(NO_LIMITS.copy(userName = AttemptLimit(10, 15.minutes)), time)
        assertNotNull(limiter.start("ann", ipv4(1))).failed()
        limiter.signIn("ann", RequestSource.UNKNOWN)
        limiter.block("ann")
        assertTrue(limiter.isBlocked("ann", ipv4(1)))
        assertTrue(limiter.isBlocked("ann", RequestSource.UNKNOWN))
    }

    @Test
    fun memoryForRememberedSourcesHasALimit() = runBlocking {
        val limiter = InMemoryAttemptLimiter(NO_LIMITS, time, maxKeys = 10)
        for (name in 1..100) for (source in 1..20) limiter.signIn("user$name", ipv4(source))
        // The instance, the addresses and the sites of 2 counts, and 5 sources of 10 user names.
        assertTrue(limiter.size <= 1 + 2 * 2 * 10 + 10 * 5, "${limiter.size}")
        time += 30.days
        limiter.signIn("ann", ipv4(1))
        // The instance, the address and the site of the attempt, and one remembered source.
        assertEquals(1 + 2 + 1, limiter.size)
    }

    @Test
    fun brokenAttemptCountsOnlyForTheProcessor() = runBlocking {
        val limits = AttemptLimits(requests = SourceLimit(30, 1.minutes), successes = SourceLimit(5, 1.days))
        val limiter = InMemoryAttemptLimiter(limits, time)
        repeat(30) { assertNotNull(limiter.start("ann", ipv4(1))).broke() }
        assertNull(limiter.start("ann", ipv4(1)))
        time += 1.minutes
        assertNotNull(limiter.start("ann", ipv4(1)))
        Unit
    }

    /** The instance limit must be out of the reach of one source, and below the number of keys in the memory. */
    @Test
    fun defaultLimitsFitTogether() {
        for (limits in listOf(AttemptLimits(), AttemptLimits.REGISTRATION)) {
            assertEquals(limits.instance.window, limits.requests.site.window)
            assertTrue(limits.instance.count >= 4 * limits.requests.site.count)
            assertTrue(limits.instance.count * (limits.userName.window / limits.instance.window) < 10_000)
        }
    }
}
