package io.github.mr3zee.artlibrary.library.account

import io.github.mr3zee.artlibrary.common.RequestSource
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Instant
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Limits the calls that check or create a password. */
interface AttemptLimiter {
    /** Counts one attempt. Returns `null`, and counts nothing, when a limit is reached. */
    suspend fun start(userName: String, source: RequestSource): Attempt?
}

/** An attempt without a result counts as a failure and as a success. */
interface Attempt {
    /**
     * Removes this attempt from the failures of its source, and forgets all attempts for the user name. The other failures
     * of the source stay. Otherwise a stranger with an own account could delete them with a sign-in.
     */
    suspend fun succeeded()

    suspend fun failed()
}

/** At most [count] attempts in each time span of the length [window]. */
data class AttemptLimit(val count: Int, val window: Duration)

/** The limits of [RequestSource.address] and of [RequestSource.site]. */
data class SourceLimit(val address: AttemptLimit, val site: AttemptLimit) {
    /** The same ratio as for the failed signatures of the federation port. */
    constructor(count: Int, window: Duration) : this(AttemptLimit(count, window), AttemptLimit(5 * count, window))
}

/**
 * @property instance protects the processor. One source can't reach it, because [requests] is lower.
 * @property requests all attempts of a source, also the successful ones. Each one costs a hash.
 * @property successes `null` for no limit
 */
data class AttemptLimits(
    val userName: AttemptLimit = AttemptLimit(10, 15.minutes),
    val instance: AttemptLimit = AttemptLimit(600, 1.minutes),
    val requests: SourceLimit = SourceLimit(30, 1.minutes),
    val failures: SourceLimit = SourceLimit(30, 15.minutes),
    val successes: SourceLimit? = null,
) {
    companion object {
        /** A failure is a guess of an invite code or a test of a user name. A success is a new account. */
        val REGISTRATION = AttemptLimits(failures = SourceLimit(20, 1.hours), successes = SourceLimit(20, 1.days))
    }
}

/**
 * Counts in the memory of the process. A restart deletes the counts, and two processes don't share them.
 *
 * @param maxKeys the highest number of user names, addresses, and sites in each count. Above it, the count forgets the key
 *   with the oldest last attempt. The default is above the 9,000 attempts that the instance limit allows in 15 minutes.
 */
class InMemoryAttemptLimiter(
    limits: AttemptLimits,
    private val clock: Clock,
    private val maxKeys: Int = 10_000,
) : AttemptLimiter {
    private val mutex = Mutex()
    private val instance = Counts(limits.instance)
    private val userNames = Counts(limits.userName)
    private val requests = SourceCounts(limits.requests)
    private val failures = SourceCounts(limits.failures)
    private val successes = limits.successes?.let(::SourceCounts)
    private val sources = listOfNotNull(requests, failures, successes)

    /** The number of keys in all counts. */
    internal val size: Int get() = instance.size + userNames.size + sources.sumOf { it.size }

    override suspend fun start(userName: String, source: RequestSource): Attempt? = mutex.withLock {
        val now = clock.now()
        if (instance.isReached(INSTANCE, now) || userNames.isReached(userName, now) || sources.any { it.isReached(source, now) }) {
            return null
        }
        instance.add(INSTANCE, now)
        userNames.add(userName, now)
        sources.forEach { it.add(source, now) }
        CountedAttempt(userName, source, now)
    }

    private inner class CountedAttempt(
        private val userName: String,
        private val source: RequestSource,
        private val time: Instant,
    ) : Attempt {
        private var isEnded = false

        override suspend fun succeeded() = end {
            userNames.removeAll(userName)
            failures.remove(source, time)
        }

        override suspend fun failed() = end { successes?.remove(source, time) }

        private suspend fun end(change: () -> Unit) = mutex.withLock {
            if (!isEnded) change()
            isEnded = true
        }
    }

    private inner class SourceCounts(limit: SourceLimit) {
        private val addresses = Counts(limit.address)
        private val sites = Counts(limit.site)
        val size: Int get() = addresses.size + sites.size

        fun isReached(source: RequestSource, now: Instant) =
            addresses.isReached(source.address, now) || sites.isReached(source.site, now)

        fun add(source: RequestSource, now: Instant) {
            addresses.add(source.address, now)
            sites.add(source.site, now)
        }

        fun remove(source: RequestSource, time: Instant) {
            addresses.remove(source.address, time)
            sites.remove(source.site, time)
        }
    }

    private inner class Counts(private val limit: AttemptLimit) {
        /** The key with the oldest last attempt is first. */
        private val attempts = LinkedHashMap<String, ArrayDeque<Instant>>()
        val size: Int get() = attempts.size

        fun isReached(key: String, now: Instant): Boolean {
            removeExpired(now)
            val times = attempts[key] ?: return false
            while (times.isNotEmpty() && times.first().isExpired(now)) times.removeFirst()
            return times.size >= limit.count
        }

        fun add(key: String, now: Instant) {
            val times = attempts.remove(key) ?: ArrayDeque()
            times.addLast(now)
            attempts[key] = times
            if (attempts.size > maxKeys) attempts.remove(attempts.keys.first())
        }

        fun remove(key: String, time: Instant) {
            val times = attempts[key] ?: return
            times.remove(time)
            if (times.isEmpty()) attempts.remove(key)
        }

        fun removeAll(key: String) {
            attempts.remove(key)
        }

        private fun removeExpired(now: Instant) {
            val keys = attempts.values.iterator()
            while (keys.hasNext() && keys.next().let { it.isEmpty() || it.last().isExpired(now) }) keys.remove()
        }

        private fun Instant.isExpired(now: Instant) = this <= now - limit.window
    }

    private companion object {
        const val INSTANCE = ""
    }
}
