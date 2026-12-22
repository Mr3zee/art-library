package io.github.mr3zee.artlibrary.library.account

import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Instant
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Limits the calls that check or create a password. */
interface AttemptLimiter {
    /** Counts one attempt. Returns false, and counts nothing, when a limit is reached. */
    suspend fun tryAcquire(userName: String): Boolean

    /** Forgets the attempts for [userName]. The attempts for the instance stay. */
    suspend fun reset(userName: String)
}

/** At most [count] attempts in each time span of the length [window]. */
data class AttemptLimit(val count: Int, val window: Duration)

data class AttemptLimits(
    val userName: AttemptLimit = AttemptLimit(10, 15.minutes),
    val instance: AttemptLimit = AttemptLimit(100, 1.minutes),
)

/**
 * Counts in the memory of the process. A restart deletes the counts, and two processes don't share them.
 * The instance limit also limits the number of user names in the memory.
 */
class InMemoryAttemptLimiter(private val limits: AttemptLimits, private val clock: Clock) : AttemptLimiter {
    private val mutex = Mutex()
    private val instance = ArrayDeque<Instant>()
    private val userNames = mutableMapOf<String, ArrayDeque<Instant>>()

    override suspend fun tryAcquire(userName: String): Boolean = mutex.withLock {
        val now = clock.now()
        instance.removeExpired(limits.instance, now)
        userNames.values.removeIf { attempts ->
            attempts.removeExpired(limits.userName, now)
            attempts.isEmpty()
        }

        if (instance.size >= limits.instance.count) return false
        val attempts = userNames[userName]
        if (attempts != null && attempts.size >= limits.userName.count) return false
        instance.addLast(now)
        userNames.getOrPut(userName) { ArrayDeque() }.addLast(now)
        true
    }

    override suspend fun reset(userName: String): Unit = mutex.withLock { userNames.remove(userName) }

    private fun ArrayDeque<Instant>.removeExpired(limit: AttemptLimit, now: Instant) {
        while (isNotEmpty() && first() <= now - limit.window) removeFirst()
    }
}
