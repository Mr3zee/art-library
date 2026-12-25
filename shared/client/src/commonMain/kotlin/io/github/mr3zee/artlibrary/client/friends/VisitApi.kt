package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.friends.VisitPage
import io.github.mr3zee.artlibrary.api.friends.VisitResponse
import io.github.mr3zee.artlibrary.api.friends.VisitedRoom
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.domain.VisitLimits
import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlin.time.Clock
import kotlin.time.Instant

/** The number of times that [VisitApi.visit] starts with the first page. */
private const val MAX_STARTS = 3

/**
 * The rooms of the friends. No function changes the library of the friend or the own one. A library of any size comes in pages.
 *
 * Each function except [copyCover] fails with [ApiErrorCode.NOT_FRIENDS], [ApiErrorCode.FRIEND_PAUSED], [ApiErrorCode.FRIEND_OFFLINE],
 * [ApiErrorCode.FRIEND_LOCK_CHECK], [ApiErrorCode.FRIEND_INCOMPATIBLE], [ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE], or
 * [ApiErrorCode.FRIEND_LIBRARY_CHANGED]. After [ApiErrorCode.NOT_FRIENDS] and [ApiErrorCode.FRIEND_PAUSED], load the friends
 * again, because the condition of the friend can be new.
 */
interface VisitApi {
    /**
     * Gets the first page of a room of a friend. A room that the friend doesn't show, or that one of the two instances doesn't have, is empty, and its wing
     * isn't in [VisitedRoom.wings]. Nothing tells why.
     * With [knownVersion], it also confirms an open room: the page has no room when
     * the room is the same. [VisitRefresh] has the rules for the time of the requests.
     */
    suspend fun firstPage(friendId: String, wing: Wing, knownVersion: String? = null): VisitPage

    /**
     * Gets a later page.
     *
     * @param wing the same as for the first page
     * @param page the [VisitPage.nextPage] of the page before
     */
    suspend fun nextPage(friendId: String, wing: Wing, page: String): VisitPage

    /**
     * Copies the cover of a visible item of a friend to the own instance, and returns the copy. [WishlistCopy] uses it for a manual edition.
     * The own instance gets the image with the checks of a visit, and then checks and builds it again as an uploaded image.
     *
     * Fails with [ApiErrorCode.NOT_FOUND] without a friendship, a visible item, or a cover, and with [ApiErrorCode.FRIEND_PAUSED],
     * [ApiErrorCode.FRIEND_OFFLINE], [ApiErrorCode.INVALID_COVER], or [ApiErrorCode.TOO_MANY_REQUESTS].
     */
    suspend fun copyCover(friendId: String, itemId: String): RecordCover

    /**
     * Gets all pages of one room, one after the other. When the library changes between two pages, it starts again, at most [MAX_STARTS] times
     * in all. Then it fails with [ApiErrorCode.FRIEND_LIBRARY_CHANGED]. Above the limits of [VisitLimits], it fails at once with
     * [ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE].
     *
     * @param clock gives [VisitStep.sentAt]
     * @param onPage runs after each page. Each page confirms the friendship, so a large library can take longer than an open room may stay
     *   without a confirmation.
     */
    suspend fun visit(
        friendId: String,
        knownVersion: String? = null,
        wing: Wing = Wing.BOOKS,
        clock: Clock = Clock.System,
        onPage: (VisitStep) -> Unit = {},
    ): VisitResponse {
        var starts = 0
        while (true) {
            starts++
            try {
                readAllPages(friendId, wing, knownVersion, clock, starts, onPage)?.let { return it }
                if (starts == MAX_STARTS) throw GatewayException("The pages of this visit don't belong together.")
            } catch (e: GatewayException) {
                if (e.error?.code != ApiErrorCode.FRIEND_LIBRARY_CHANGED || starts == MAX_STARTS) throw e
            }
        }
    }
}

/** Returns `null` when the pages don't belong to one visit. */
private suspend fun VisitApi.readAllPages(
    friendId: String,
    wing: Wing,
    knownVersion: String?,
    clock: Clock,
    start: Int,
    onPage: (VisitStep) -> Unit,
): VisitResponse? {
    var sentAt = clock.now()
    val first = firstPage(friendId, wing, knownVersion)
    // Nobody may see an answer to a visit that ended.
    currentCoroutineContext().ensureActive()
    val visit = VisitBuilder(first, wing)
    if (!visit.isValid) return null
    onPage(VisitStep(first, sentAt, start, visit))
    if (first.room == null) return VisitResponse(first.version)
    var next = first.nextPage
    while (next != null) {
        if (!visit.allowsNextPage) tooLarge()
        sentAt = clock.now()
        val page = nextPage(friendId, wing, next)
        currentCoroutineContext().ensureActive()
        if (!visit.add(page)) return null
        if (visit.isTooLarge) tooLarge()
        onPage(VisitStep(page, sentAt, start, visit))
        next = page.nextPage
    }
    return visit.build()
}

/**
 * One page of a visit that arrived.
 *
 * @property sentAt the time when the app sent the request for this page. [VisitRefresh.confirmed] needs it.
 * @property start 1 for the first try, and one more after each change of the library during the load. The pages then begin again.
 */
class VisitStep internal constructor(
    val page: VisitPage,
    val sentAt: Instant,
    val start: Int,
    private val visit: VisitBuilder,
) {
    /** The number of the pages of this start so far. */
    val pages: Int = visit.pages

    /** The number of the books so far, and of all books. Both are 0 without a room. */
    val books: Int = visit.itemCount
    val bookCount: Int = visit.bookCount

    /** The room so far, or `null` when the page has no room. Call it only in the function that gets this step. */
    fun part(): VisitPart? = visit.part()
}

private fun tooLarge(): Nothing {
    val message = "This library is too large for a visit."
    throw GatewayException(message, 409, ApiError(ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE, message))
}
