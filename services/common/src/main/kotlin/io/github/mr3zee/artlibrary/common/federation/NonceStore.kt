package io.github.mr3zee.artlibrary.common.federation

import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

/**
 * Remembers the nonce of each request with a valid signature, so a request works only one time.
 *
 * A full store accepts no new nonce. It never forgets a nonce too early, because then a second use is possible.
 *
 * @param strangers the limit for all domains without a friendship together. The rest is only for the other domains.
 */
internal class NonceStore(
    private val clock: FederationClock,
    private val total: Int = 100_000,
    private val strangers: Int = total / 2,
    private val perDomain: Int = 10_000,
) {
    enum class Result { NEW, REPEATED, FULL }

    private data class Entry(val domain: FederationDomain, val nonce: String)
    private class Origin(val time: Long, val isKnown: Boolean)

    /** In the order of the time. */
    private val entries = LinkedHashMap<Entry, Origin>()
    private val countOfDomain = HashMap<FederationDomain, Int>()
    private var strangerCount = 0

    @Synchronized
    fun add(domain: FederationDomain, nonce: String, isKnown: Boolean): Result {
        val now = clock.nanoTime()
        removeOld(now)
        val entry = Entry(domain, nonce)
        if (entry in entries) return Result.REPEATED
        val count = countOfDomain[domain] ?: 0
        if (entries.size >= total || count >= perDomain || !isKnown && strangerCount >= strangers) return Result.FULL
        entries[entry] = Origin(now, isKnown)
        countOfDomain[domain] = count + 1
        if (!isKnown) strangerCount++
        return Result.NEW
    }

    private fun removeOld(now: Long) {
        val oldest = entries.iterator()
        while (oldest.hasNext()) {
            val (entry, origin) = oldest.next()
            if (now - origin.time <= KEEP_TIME.inWholeNanoseconds) return
            oldest.remove()
            countOfDomain.computeIfPresent(entry.domain) { _, count -> if (count == 1) null else count - 1 }
            if (!origin.isKnown) strangerCount--
        }
    }

    companion object {
        /**
         * A request can be valid for two times [RequestVerifier.MAX_CLOCK_SKEW], when the clock of the caller is ahead. The
         * other 10 seconds are for a small correction of the own clock.
         */
        val KEEP_TIME: Duration = 10.minutes + 10.seconds
    }
}
