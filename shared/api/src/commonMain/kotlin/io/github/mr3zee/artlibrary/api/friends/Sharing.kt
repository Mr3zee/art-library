package io.github.mr3zee.artlibrary.api.friends

import kotlinx.serialization.Serializable

/** What all friends see. The body of `PUT /api/v1/library/sharing`. A request needs all four values. */
@Serializable
data class SharingSwitches(
    val showRatings: Boolean,
    val showDates: Boolean,
    val showReviews: Boolean,
    val showWishlist: Boolean,
) {
    companion object {
        /** The switches of a new account (P-042, P-043). */
        val DEFAULT = SharingSwitches(showRatings = true, showDates = true, showReviews = true, showWishlist = true)
    }
}

/** The response of `GET /api/v1/library/sharing`, `DELETE /api/v1/library/sharing/letter`, and `PUT /api/v1/library/sharing`. */
@Serializable
data class SharingSettings(
    val switches: SharingSwitches,
    /**
     * The user saved the switches at least one time. When it is false, show the switches before the first friend request,
     * the first acceptance, and the first invite link.
     */
    val reviewed: Boolean,
    /** The number of reviews of the books that aren't hidden, also of books that the user didn't finish. */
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
