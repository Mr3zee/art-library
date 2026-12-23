package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.domain.VisitRules
import kotlin.time.Instant

/**
 * The time rules of an open room. The room closes when the app can't confirm the friendship. "Takes effect at once" in
 * `docs/federation.md` has the reasons. The value is immutable: use the result of each function.
 *
 * @property nextRequestAt the time of the next [VisitApi.visit]. When the window gets the focus, ask at once.
 * @property closesAt the room closes at this time without a confirmation, also while a request runs
 */
class VisitRefresh private constructor(
    val nextRequestAt: Instant,
    val closesAt: Instant,
    private val failures: Int,
) {
    /**
     * The visit failed at [now].
     *
     * @return `null` when the room closes now
     */
    fun afterFailure(error: GatewayException, now: Instant): VisitRefresh? {
        if (error.isFinal || failures + 1 >= VisitRules.MAX_FAILURES || now >= closesAt) return null
        return VisitRefresh(nextRequestAt = now + VisitRules.RETRY_DELAY, closesAt, failures + 1)
    }

    companion object {
        /**
         * The friend's instance confirmed the friendship.
         *
         * @param sentAt the time when the app sent the request for the last page that arrived, because the friendship can end while the answer is on its way. Use
         *   this function after each page
         */
        fun confirmed(sentAt: Instant) = VisitRefresh(
            nextRequestAt = sentAt + VisitRules.REFRESH_INTERVAL,
            closesAt = sentAt + VisitRules.MAX_UNCONFIRMED,
            failures = 0,
        )
    }
}

/** A second try gives the same answer, so the room closes at once. */
private val GatewayException.isFinal: Boolean
    get() = when (error?.code) {
        ApiErrorCode.NOT_FRIENDS, ApiErrorCode.FRIEND_PAUSED, ApiErrorCode.FRIEND_INCOMPATIBLE,
        ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE, ApiErrorCode.UNAUTHENTICATED,
        -> true

        else -> false
    }
