package io.github.mr3zee.artlibrary.library.account

import io.github.mr3zee.artlibrary.common.RequestSource
import io.github.mr3zee.artlibrary.domain.AccountLimits
import kotlin.time.Duration
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.TimeMark
import kotlin.time.TimeSource
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Limits the calls that check or create a password. */
interface AttemptLimiter {
    /** Counts one attempt. Returns `null`, and counts nothing, when a limit is reached. */
    suspend fun start(userName: String, source: RequestSource): Attempt?

    /** Gives [source] an own count for [userName]. Call it only when the user proved to be the owner of the account. */
    suspend fun remember(userName: String, source: RequestSource)

    /** Deletes the count and the remembered sources of [userName]. The account doesn't exist any more. */
    suspend fun forget(userName: String)
}

/** An attempt without a call of one of the functions counts as a failure and as a success. */
interface Attempt {
    /**
     * Removes this attempt from the failures of its source, and forgets all attempts for the user name in the count that
     * this attempt used. The other failures of the source stay. Otherwise a stranger with an own account could delete them
     * with a sign-in.
     */
    suspend fun succeeded()

    suspend fun failed()

    /** The service couldn't check the password, for example because the database isn't available. */
    suspend fun broke()
}

/** At most [count] attempts in each time span of the length [window]. */
data class AttemptLimit(val count: Int, val window: Duration)

/** The limits of [RequestSource.address] and of [RequestSource.site]. */
data class SourceLimit(val address: AttemptLimit, val site: AttemptLimit) {
    /** The same ratio as for the failed signatures of the federation port. */
    constructor(count: Int, window: Duration) : this(AttemptLimit(count, window), AttemptLimit(5 * count, window))
}

/**
 * @property userName the limit of one user name for all sources together, and again for each remembered source
 * @property instance protects the processor. One source can't reach it, because [requests] is lower.
 * @property requests all attempts of a source, also the successful ones. Each one costs a hash.
 * @property successes `null` for no limit
 * @property remembersSources After a success, the source gets an own count for this user name. So the wrong passwords of a
 *   stranger don't block a user at the usual places.
 */
data class AttemptLimits(
    val userName: AttemptLimit = AttemptLimit(10, 15.minutes),
    val instance: AttemptLimit = AttemptLimit(600, 1.minutes),
    val requests: SourceLimit = SourceLimit(30, 1.minutes),
    val failures: SourceLimit = SourceLimit(30, 15.minutes),
    val successes: SourceLimit? = null,
    val remembersSources: Boolean = true,
) {
    companion object {
        /** A failure is a guess of an invite code or a test of a user name. A success is a new account. */
        val REGISTRATION = AttemptLimits(
            failures = SourceLimit(20, 1.hours),
            successes = SourceLimit(AccountLimits.REGISTRATIONS_EACH_DAY, 1.days),
            remembersSources = false,
        )

        /**
         * The limits of a sign-in for the use of a password link. The key isn't a user name but the hash of the code. Otherwise a stranger could
         * block the links of all users.
         */
        val PASSWORD_LINK = AttemptLimits(remembersSources = false)
    }
}

/**
 * Counts in the memory of the process. A restart deletes the counts, and two processes don't share them.
 *
 * @param maxKeys the highest number of user names, addresses, and sites in each count, and of user names with remembered
 *   sources. Above it, the oldest one goes away. The default is above the 9,000 attempts that the instance limit allows in
 *   15 minutes.
 */
class InMemoryAttemptLimiter(
    private val limits: AttemptLimits,
    private val time: TimeSource,
    private val maxKeys: Int = 10_000,
) : AttemptLimiter {
    private val mutex = Mutex()
    private val instance = Counts(limits.instance)
    private val userNames = Counts(limits.userName)
    private val rememberedSources = Counts(limits.userName)
    private val requests = SourceCounts(limits.requests)
    private val failures = SourceCounts(limits.failures)
    private val successes = limits.successes?.let(::SourceCounts)
    private val sources = listOfNotNull(requests, failures, successes)

    /** The last addresses of each user name. In both maps, the oldest one is first. */
    private val lastSources = LinkedHashMap<String, LinkedHashMap<String, TimeMark>>()

    /** The number of keys in all counts, and of remembered sources. */
    internal val size: Int
        get() = instance.size + userNames.size + rememberedSources.size + sources.sumOf { it.size } +
            lastSources.values.sumOf { it.size }

    override suspend fun start(userName: String, source: RequestSource): Attempt? = mutex.withLock {
        // An address has no space, so two pairs never have the same key.
        val (names, key) = if (isRemembered(userName, source)) rememberedSources to "${source.address} $userName"
        else userNames to userName
        if (instance.isReached(INSTANCE) || names.isReached(key) || sources.any { it.isReached(source) }) return null
        val now = time.markNow()
        instance.add(INSTANCE, now)
        names.add(key, now)
        sources.forEach { it.add(source, now) }
        CountedAttempt(userName, source, now, names, key)
    }

    private fun isRemembered(userName: String, source: RequestSource): Boolean {
        val mark = lastSources[userName]?.get(source.address) ?: return false
        return mark.elapsedNow() < REMEMBERED_TIME
    }

    override suspend fun remember(userName: String, source: RequestSource) = mutex.withLock { addSource(userName, source) }

    override suspend fun forget(userName: String) = mutex.withLock {
        userNames.removeAll(userName)
        lastSources.remove(userName)?.keys?.forEach { rememberedSources.removeAll("$it $userName") }
        Unit
    }

    private fun addSource(userName: String, source: RequestSource) {
        // All requests without a source share this one, so it says nothing about the user.
        if (!limits.remembersSources || source == RequestSource.UNKNOWN) return
        val addresses = lastSources.remove(userName) ?: LinkedHashMap()
        addresses.remove(source.address)
        addresses[source.address] = time.markNow()
        if (addresses.size > REMEMBERED_SOURCES) addresses.remove(addresses.keys.first())
        lastSources[userName] = addresses
        if (lastSources.size > maxKeys) lastSources.remove(lastSources.keys.first())
        val names = lastSources.values.iterator()
        while (names.hasNext() && names.next().values.last().elapsedNow() >= REMEMBERED_TIME) names.remove()
    }

    private inner class CountedAttempt(
        private val userName: String,
        private val source: RequestSource,
        private val mark: TimeMark,
        private val names: Counts,
        private val key: String,
    ) : Attempt {
        private var isEnded = false

        override suspend fun succeeded() = end {
            names.removeAll(key)
            failures.remove(source, mark)
            addSource(userName, source)
        }

        override suspend fun failed() = end { successes?.remove(source, mark) }

        override suspend fun broke() = end {
            names.remove(key, mark)
            failures.remove(source, mark)
            successes?.remove(source, mark)
        }

        private suspend fun end(change: () -> Unit) = mutex.withLock {
            if (!isEnded) change()
            isEnded = true
        }
    }

    private inner class SourceCounts(limit: SourceLimit) {
        private val addresses = Counts(limit.address)
        private val sites = Counts(limit.site)
        val size: Int get() = addresses.size + sites.size

        fun isReached(source: RequestSource) = addresses.isReached(source.address) || sites.isReached(source.site)

        fun add(source: RequestSource, mark: TimeMark) {
            addresses.add(source.address, mark)
            sites.add(source.site, mark)
        }

        fun remove(source: RequestSource, mark: TimeMark) {
            addresses.remove(source.address, mark)
            sites.remove(source.site, mark)
        }
    }

    private inner class Counts(private val limit: AttemptLimit) {
        /** The key with the oldest last attempt is first. */
        private val attempts = LinkedHashMap<String, ArrayDeque<TimeMark>>()
        val size: Int get() = attempts.size

        fun isReached(key: String): Boolean {
            removeExpired()
            val marks = attempts[key] ?: return false
            while (marks.isNotEmpty() && marks.first().isExpired()) marks.removeFirst()
            return marks.size >= limit.count
        }

        fun add(key: String, mark: TimeMark) {
            val marks = attempts.remove(key) ?: ArrayDeque()
            marks.addLast(mark)
            attempts[key] = marks
            if (attempts.size > maxKeys) attempts.remove(attempts.keys.first())
        }

        fun remove(key: String, mark: TimeMark) {
            val marks = attempts[key] ?: return
            marks.remove(mark)
            if (marks.isEmpty()) attempts.remove(key)
        }

        fun removeAll(key: String) {
            attempts.remove(key)
        }

        private fun removeExpired() {
            val keys = attempts.values.iterator()
            while (keys.hasNext() && keys.next().let { it.isEmpty() || it.last().isExpired() }) keys.remove()
        }

        private fun TimeMark.isExpired() = elapsedNow() >= limit.window
    }

    private companion object {
        const val INSTANCE = ""
        const val REMEMBERED_SOURCES = 5
        val REMEMBERED_TIME = 30.days
    }
}
