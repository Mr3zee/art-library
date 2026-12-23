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
 * @param perStranger the limit for one registrable domain without a friendship. Otherwise one owner with some subdomains
 *   takes the places of all strangers.
 */
internal class NonceStore(
    private val clock: FederationClock,
    private val total: Int = 100_000,
    private val strangers: Int = total / 2,
    private val perDomain: Int = 10_000,
    private val perStranger: Int = 200,
) {
    enum class Result { NEW, REPEATED, FULL }

    private data class Entry(val domain: FederationDomain, val nonce: String)
    private class Origin(val time: Long, val owner: String, val isKnown: Boolean)

    /** In the order of the time. */
    private val entries = LinkedHashMap<Entry, Origin>()
    private val countOfOwner = HashMap<String, Int>()
    private var strangerCount = 0

    /** The used part of all places, from 0 to 1. Entries that are too old count until the next request. */
    @get:Synchronized
    val usedShare: Double get() = entries.size.toDouble() / total

    @Synchronized
    fun add(domain: FederationDomain, nonce: String, isKnown: Boolean): Result {
        val now = clock.nanoTime()
        removeOld(now)
        val entry = Entry(domain, nonce)
        if (entry in entries) return Result.REPEATED
        val owner = domain.owner(isKnown)
        val count = countOfOwner[owner] ?: 0
        val isFull = entries.size >= total || count >= (if (isKnown) perDomain else perStranger) ||
            !isKnown && strangerCount >= strangers
        if (isFull) return Result.FULL
        entries[entry] = Origin(now, owner, isKnown)
        countOfOwner[owner] = count + 1
        if (!isKnown) strangerCount++
        return Result.NEW
    }

    private fun removeOld(now: Long) {
        val oldest = entries.iterator()
        while (oldest.hasNext()) {
            val origin = oldest.next().value
            if (now - origin.time <= KEEP_TIME.inWholeNanoseconds) return
            oldest.remove()
            countOfOwner.computeIfPresent(origin.owner) { _, count -> if (count == 1) null else count - 1 }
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

/** The text that the limits after a valid signature count: the domain of a friend, and the registrable domain of a stranger. */
internal fun FederationDomain.owner(isKnown: Boolean): String = if (isKnown) "friend $this" else "stranger $registrable"
