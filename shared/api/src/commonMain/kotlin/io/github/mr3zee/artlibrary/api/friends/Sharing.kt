package io.github.mr3zee.artlibrary.api.friends

import io.github.mr3zee.artlibrary.domain.Wing
import kotlinx.serialization.Serializable

/**
 * What all friends see, in all shared rooms. The body of `PUT /api/v1/library/sharing`. A request needs all five values.
 *
 * @property showProgress the hours of a game, "story" or "everything" of a play, and the episodes, the rating, and the review of an unfinished season
 */
@Serializable
data class SharingSwitches(
    val showRatings: Boolean,
    val showDates: Boolean,
    val showReviews: Boolean,
    val showWishlist: Boolean,
    val showProgress: Boolean,
) {
    companion object {
        /** The switches of a new account (P-042, P-043). */
        val DEFAULT = SharingSwitches(showRatings = true, showDates = true, showReviews = true, showWishlist = true, showProgress = true)
    }
}

/** @property isShared friends see the room. A new room is open to them at once (P-163), after [SharingSettings.reviewed]. */
@Serializable
data class WingSharing(val wing: Wing, val isShared: Boolean)

/** The body of `PUT /api/v1/library/sharing/wings/{wing}`. The answer is the new [SharingSettings]. */
@Serializable
data class SetWingSharedRequest(val shared: Boolean)

/** The response of `GET /api/v1/library/sharing` and of each change of it. */
@Serializable
data class SharingSettings(
    val switches: SharingSwitches,
    /**
     * The user saved the switches at least one time. When it is false, show the switches before the first friend request,
     * the first acceptance, and the first invite link. While it is false, the server shows no room to a friend.
     */
    val reviewed: Boolean,
    /** The opened rooms in their order, also the ones that friends don't see. */
    val wings: List<WingSharing>,
    /**
     * The number of reviews of the items that aren't hidden, in all shared rooms. An item that the user didn't finish counts too, and so does a season.
     * It doesn't depend on [reviewed], because the user reads it before the first confirmation.
     */
    val reviewCount: Int,
    /**
     * The account is older than the friends of this app. Show one letter: friends exist now, what they see, and where the switches are. Call
     * `DELETE /api/v1/library/sharing/letter` when the user puts the letter away.
     */
    val friendsLetter: Boolean = false,
)

/** The body of `PUT /api/v1/library/items/{itemId}/hidden`. */
@Serializable
data class SetHiddenRequest(val hidden: Boolean)
