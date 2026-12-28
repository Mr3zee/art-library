package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.common.RequestSource
import io.ktor.http.HttpStatusCode
import java.security.MessageDigest
import kotlin.io.encoding.Base64
import kotlin.time.DurationUnit.SECONDS
import kotlin.time.TimeMark
import kotlin.time.TimeSource

/** The text of `library` for a limit of attempts. The user can't see which limit is reached. */
internal fun tooManyRequests(reason: ApiErrorReason? = null) =
    ApiException(HttpStatusCode.TooManyRequests, ApiErrorCode.TOO_MANY_REQUESTS, "Too many attempts. Try again later.", reason = reason)

/**
 * Limits the requests of a source without a valid session.
 *
 * @param burst the requests at once. A page with 150 covers whose session ended must not reach it.
 * @param perSecond the requests for a longer time
 * @param maxKeys the highest number of addresses, of sites, and of sessions in the memory
 */
internal class PublicRequestLimits(
    private val burst: Int = 300,
    private val perSecond: Int = 5,
    private val maxKeys: Int = 10_000,
    private val time: TimeSource = TimeSource.Monotonic,
) {
    private class Bucket(var tokens: Double, var updated: TimeMark)

    private val addresses = lruMap<Bucket>()
    private val sites = lruMap<Bucket>()

    /** The hashes of tokens that were valid at their last use. They only skip the limit. `library` still checks each request. */
    private val validSessions = lruMap<Unit>()

    internal val size: Int @Synchronized get() = addresses.size + sites.size + validSessions.size

    @Synchronized
    fun tryAcquire(source: RequestSource): Boolean {
        val address = addresses.bucket(source.address, factor = 1)
        // The same ratio as for the attempts.
        val site = sites.bucket(source.site, factor = 5)
        if (address.tokens < 1 || site.tokens < 1) return false
        address.tokens--
        site.tokens--
        return true
    }

    /**
     * Counts [token] before [resolve], because a request over the limit must cost nothing. A valid session gets its count back.
     * It also works when another user of the same address reached the limit.
     */
    suspend fun <T> limitUnknownSession(source: RequestSource, token: String, resolve: suspend () -> T): T {
        val isCounted = !isRemembered(token)
        if (isCounted && !tryAcquire(source)) throw tooManyRequests()
        val result = try {
            resolve()
        } catch (e: ApiException) {
            if (e.status == HttpStatusCode.Unauthorized) {
                forget(token)
                if (!isCounted) tryAcquire(source)
            } else if (isCounted) giveBack(source)
            throw e
        }
        remember(token)
        if (isCounted) giveBack(source)
        return result
    }

    @Synchronized
    fun isRemembered(token: String): Boolean = validSessions[hash(token)] != null

    /** Call it only for a token that `library` just accepted or made. */
    @Synchronized
    fun remember(token: String) {
        validSessions[hash(token)] = Unit
    }

    @Synchronized
    fun forget(token: String) {
        validSessions.remove(hash(token))
    }

    private fun hash(token: String): String =
        Base64.encode(MessageDigest.getInstance("SHA-256").digest(token.encodeToByteArray()))

    @Synchronized
    private fun giveBack(source: RequestSource) {
        addresses.bucket(source.address, factor = 1).tokens++
        sites.bucket(source.site, factor = 5).tokens++
    }

    private fun MutableMap<String, Bucket>.bucket(key: String, factor: Int): Bucket {
        val bucket = getOrPut(key) { Bucket((burst * factor).toDouble(), time.markNow()) }
        val added = bucket.updated.elapsedNow().toDouble(SECONDS) * perSecond * factor
        bucket.tokens = minOf(bucket.tokens + added, (burst * factor).toDouble())
        bucket.updated = time.markNow()
        return bucket
    }

    private fun <V> lruMap() = object : LinkedHashMap<String, V>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: Map.Entry<String, V>) = size > maxKeys
    }
}
