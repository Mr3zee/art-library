package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookCover
import io.github.mr3zee.artlibrary.api.friends.VisitPage
import io.github.mr3zee.artlibrary.api.friends.VisitResponse
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.domain.VisitLimits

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
     * Gets the first page of the room of a friend. With [knownVersion], it also confirms an open room: the page has no room when
     * the room is the same. [VisitRefresh] has the rules for the time of the requests.
     */
    suspend fun firstPage(friendId: String, knownVersion: String? = null): VisitPage

    /**
     * Gets a later page.
     *
     * @param page the [VisitPage.nextPage] of the page before
     */
    suspend fun nextPage(friendId: String, page: String): VisitPage

    /**
     * Copies the cover of a visible book of a friend to the own instance, and returns the copy. [WishlistCopy] uses it for a manual edition.
     * The own instance gets the image with the checks of a visit, and then checks and builds it again as an uploaded image.
     *
     * Fails with [ApiErrorCode.NOT_FOUND] without a friendship, a visible book, or a cover, and with [ApiErrorCode.FRIEND_PAUSED],
     * [ApiErrorCode.FRIEND_OFFLINE], [ApiErrorCode.INVALID_COVER], or [ApiErrorCode.TOO_MANY_REQUESTS].
     */
    suspend fun copyCover(friendId: String, itemId: String): BookCover

    /**
     * Gets all pages, one after the other. When the library changes between two pages, it starts again, at most [MAX_STARTS] times
     * in all. Then it fails with [ApiErrorCode.FRIEND_LIBRARY_CHANGED]. Above the limits of [VisitLimits], it fails at once with
     * [ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE].
     *
     * @param onPage runs after each page. A page with [VisitPage.firstItem] 0 is the start of a visit, also after a change. Each
     *   page confirms the friendship, so a large library can take longer than an open room may stay without a confirmation.
     */
    suspend fun visit(friendId: String, knownVersion: String? = null, onPage: (VisitPage) -> Unit = {}): VisitResponse {
        var starts = 0
        while (true) {
            starts++
            try {
                readAllPages(friendId, knownVersion, onPage)?.let { return it }
                if (starts == MAX_STARTS) throw GatewayException("The pages of this visit don't belong together.")
            } catch (e: GatewayException) {
                if (e.error?.code != ApiErrorCode.FRIEND_LIBRARY_CHANGED || starts == MAX_STARTS) throw e
            }
        }
    }
}

/** Returns `null` when the pages don't belong to one visit. */
private suspend fun VisitApi.readAllPages(friendId: String, knownVersion: String?, onPage: (VisitPage) -> Unit): VisitResponse? {
    val first = firstPage(friendId, knownVersion)
    onPage(first)
    val visit = VisitBuilder(first)
    if (first.room == null) return VisitResponse(first.version)
    var next = first.nextPage
    while (next != null) {
        if (!visit.allowsNextPage) tooLarge()
        val page = nextPage(friendId, next)
        if (!visit.add(page)) return null
        if (visit.isTooLarge) tooLarge()
        onPage(page)
        next = page.nextPage
    }
    return visit.build()
}

private fun tooLarge(): Nothing {
    val message = "This library is too large for a visit."
    throw GatewayException(message, 409, ApiError(ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE, message))
}
