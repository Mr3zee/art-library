package io.github.mr3zee.artlibrary.api

import kotlinx.serialization.Serializable

/** The body of every response with a 4xx or 5xx status. */
@Serializable
data class ApiError(val code: ApiErrorCode = ApiErrorCode.UNKNOWN, val message: String)

@Serializable
enum class ApiErrorCode {
    /** The server never sends this code. A client uses it for a code that a newer server added. */
    UNKNOWN,
    BAD_REQUEST,
    UNAUTHENTICATED,
    FORBIDDEN,
    NOT_FOUND,
    METHOD_NOT_ALLOWED,
    CONFLICT,
    PAYLOAD_TOO_LARGE,
    UNSUPPORTED_MEDIA_TYPE,
    TOO_MANY_REQUESTS,
    INTERNAL,
    SERVICE_UNAVAILABLE,

    /** The user name is unknown or the password is wrong at sign-in. */
    INVALID_CREDENTIALS,
    /** The current password is wrong at the change of the password. The session stays valid. */
    WRONG_PASSWORD,
    USER_NAME_TAKEN,
    REGISTRATION_CLOSED,
    /** The invite code is missing, unknown, used, or expired. */
    INVALID_INVITE,

    INVALID_ISBN,
    EDITION_NOT_FOUND,
    /** The file isn't an image of the content type in the request. */
    INVALID_COVER,
    /** A manual edition has the key of a cover that doesn't exist. */
    COVER_NOT_FOUND,

    /** The account has an item with this edition, in the library or on the cart. */
    ALREADY_IN_LIBRARY,
    /** An item with reads can't move to the cart. */
    ITEM_HAS_READS,
    /** An item on the cart can't have a status or a read. */
    ITEM_NOT_IN_LIBRARY,
    /** The new order doesn't have the current items of the shelf. Load the library again. */
    SHELF_CHANGED,
    /** The shelf is the only shelf, or it has items and the request has no other shelf for them. */
    SHELF_NOT_DELETABLE,
    CUSTOM_STATUS_LIMIT,
}
