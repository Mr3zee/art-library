package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.friends.VisitResponse

/** The rooms of the friends. It has no function that changes something. */
interface VisitApi {
    /**
     * Gets the room of a friend. With [knownVersion], it also confirms an open room: the answer has no library when the
     * room is the same. [VisitRefresh] has the rules for the time of the requests.
     *
     * Fails with [ApiErrorCode.NOT_FRIENDS], [ApiErrorCode.FRIEND_PAUSED], [ApiErrorCode.FRIEND_OFFLINE],
     * [ApiErrorCode.FRIEND_INCOMPATIBLE], or [ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE]. After [ApiErrorCode.NOT_FRIENDS] and
     * [ApiErrorCode.FRIEND_PAUSED], load the friends again, because the condition of the friend can be new.
     */
    suspend fun visit(friendId: String, knownVersion: String? = null): VisitResponse
}
