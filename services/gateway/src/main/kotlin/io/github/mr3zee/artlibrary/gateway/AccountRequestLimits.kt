package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorReason
import kotlin.time.DurationUnit.SECONDS
import kotlin.time.TimeMark
import kotlin.time.TimeSource

/** The limit for the books, films, series, and games by hand together. */
internal fun recordLimits(config: GatewayConfig, time: TimeSource = TimeSource.Monotonic) =
    AccountRequestLimits(perSecond = config.recordRequestsPerSecond, time = time)

/**
 * Limits the requests of each account.
 *
 * @param burst the requests at once
 * @param perSecond the requests for a longer time
 * @param maxAccounts the highest number of accounts in the memory. The one without a request for the longest time goes first.
 */
internal class AccountRequestLimits(
    private val burst: Int = 60,
    private val perSecond: Int = 2,
    private val maxAccounts: Int = 10_000,
    private val time: TimeSource = TimeSource.Monotonic,
) {
    private class Bucket(var tokens: Double, var updated: TimeMark)

    private val buckets = object : LinkedHashMap<String, Bucket>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: Map.Entry<String, Bucket>) = size > maxAccounts
    }

    /** Throws the HTTP status 429 with [reason] when the account has no request left. */
    fun acquire(accountId: String, reason: ApiErrorReason? = null) {
        if (!tryAcquire(accountId)) throw tooManyRequests(reason)
    }

    @Synchronized
    private fun tryAcquire(accountId: String): Boolean {
        val bucket = buckets.getOrPut(accountId) { Bucket(burst.toDouble(), time.markNow()) }
        val added = bucket.updated.elapsedNow().toDouble(SECONDS) * perSecond
        bucket.tokens = minOf(bucket.tokens + added, burst.toDouble())
        bucket.updated = time.markNow()
        if (bucket.tokens < 1) return false
        bucket.tokens--
        return true
    }
}
