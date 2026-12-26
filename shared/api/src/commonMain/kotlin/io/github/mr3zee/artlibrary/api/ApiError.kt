package io.github.mr3zee.artlibrary.api

import kotlinx.serialization.EncodeDefault
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable

/**
 * The body of every response with a 4xx or 5xx status.
 *
 * @property message an English text for `curl`. With a [reason], the app shows its own text.
 * @property reason more exact than [code], for the errors that need different actions of the user. The JSON has it only then. Also `null` for a
 * reason that a newer server added.
 */
@Serializable
data class ApiError(
    val code: ApiErrorCode = ApiErrorCode.UNKNOWN,
    val message: String,
    @OptIn(ExperimentalSerializationApi::class) @EncodeDefault(EncodeDefault.Mode.NEVER) val reason: ApiErrorReason? = null,
)

/** Why the server refused a change of the instance key, with [ApiErrorCode.CONFLICT]. Nothing changed. */
@Serializable
enum class ApiErrorReason {
    /** The instance has no domain, so it has no key. The self-test and the change of the mode fail with it too. */
    NO_DOMAIN,

    /** In the mode "off", the instance has no public document, and no friend could check the new key. */
    MODE_OFF,

    /** The key in the call isn't the one that the instance has now, for example because a rotation ended. Load the settings again. */
    KEY_CHANGED,

    /** The instance can't load its own published document. It must reach its own public address. */
    DOCUMENT_NOT_LOADED,

    /** The published document has another key than the instance. The administrator must publish the current document first. */
    DOCUMENT_HAS_OTHER_KEY,

    /** The key file doesn't have the current key. The administrator must check the file and its directory. */
    KEY_FILE_WRONG,

    /** No new key waits, so there is no rotation to finish. */
    NO_ROTATION,
}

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
    /** The password link is unknown, used, replaced, canceled, or expired, or its account can't use it. The code never tells which. */
    INVALID_PASSWORD_LINK,

    INVALID_ISBN,
    EDITION_NOT_FOUND,
    /** The file isn't an image of the content type in the request. */
    INVALID_COVER,
    /** A manual edition or a record by hand has the key of a cover that doesn't exist. */
    COVER_NOT_FOUND,
    /** Another own platform of the user has the code of the platform. The message has its name. */
    PLATFORM_CODE_USED,
    /** The own instance doesn't use the source of the book. A retry doesn't help. */
    SOURCE_NOT_CONFIGURED,

    /** The pictures that the user uploaded are too large for one export. A retry doesn't help. */
    EXPORT_TOO_LARGE,

    /** The new order doesn't have each opened wing exactly once. Load the wings again. */
    WINGS_CHANGED,
    /** The account has an item with this record, in the library, on the cart, or in the crate. */
    ALREADY_IN_LIBRARY,
    /** An item with reads, an opinion, episodes that the user saw, or an own total of the hours can't move to the cart. */
    ITEM_HAS_READS,
    /** An item on the cart can't have a status, a read, or an opinion. An item in the crate can't change at all. Also for a value that another kind of item has. */
    ITEM_NOT_IN_LIBRARY,
    /** Only an item on the cart without a read, an opinion, private notes, a crossed-out line, and progress can go away at once. The others go into the crate. */
    ITEM_NOT_NEW,
    /** Another device changed the episodes, the hours, or the copies. Nothing changed. Load the library again. */
    ITEM_CHANGED,
    /** The new order doesn't have the current items of the shelf. Load the library again. */
    SHELF_CHANGED,
    /** The shelf is the only shelf, or it has items and the request has no other shelf for them. */
    SHELF_NOT_DELETABLE,
    CUSTOM_STATUS_LIMIT,
    /** The crate doesn't have the items that the client knows. Nothing changed. Load the library again, and let the user look at the crate. */
    CRATE_CHANGED,
    /** The crate has the maximum number of items of the server. The room refuses a book much earlier. */
    CRATE_FULL,
    /** The ring doesn't have the labels that the client knows. Nothing changed. Load the library again, and let the user look at the ring. */
    OLD_SHELVES_CHANGED,
    /** The ring has the maximum number of labels, so a shelf with books can't go. */
    OLD_SHELF_LIMIT,
    /** The account doesn't have the cut statuses that the client knows. Nothing changed. */
    CUT_STATUSES_CHANGED,
    /** The account has the maximum number of cut statuses, so a status can't go. */
    CUT_STATUS_LIMIT,

    /** The card of the book has the maximum number of crossed-out lines. The call changed nothing. */
    CROSSED_OUT_LIMIT,

    /** The address of a friend isn't valid, or it is the own address. The code never tells if a user exists. */
    INVALID_ADDRESS,
    /** The two users are friends. */
    ALREADY_FRIENDS,
    /** The account blocks the address or its domain. */
    ADDRESS_BLOCKED,
    /** An administrator of the own instance doesn't allow the contact with the other instance. */
    FEDERATION_NOT_ALLOWED,
    /** The key ID in the confirmation isn't the one that the other instance has now. Load the friends again. */
    LOCK_CHANGED,
    /** A person used the invite link before, so the account can't revoke it. The friendship stays. */
    INVITE_USED,

    /** The visit isn't possible: no active friendship. The same for an unknown friend and an ended friendship. */
    NOT_FRIENDS,
    /** The friendship continues later, or after the confirmation of a new lock. */
    FRIEND_PAUSED,
    /** The instance of the friend gave no valid answer. */
    FRIEND_OFFLINE,
    /** The instance of the friend needs an update, or the own one. */
    FRIEND_INCOMPATIBLE,
    /** The library of the friend is too large for a visit: more than 200,000 books, or far more text than a real library has. A retry doesn't help. */
    FRIEND_LIBRARY_TOO_LARGE,
    /** The library changed between two pages of a visit. Start again with the first page. */
    FRIEND_LIBRARY_CHANGED,
    /** The instance of the friend has a new lock, and the own instance checks it for some hours. Then the visit works, or the friend has a new lock. */
    FRIEND_LOCK_CHECK,
}
