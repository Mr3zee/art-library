package io.github.mr3zee.artlibrary.common

import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.ValidationError
import io.github.mr3zee.artlibrary.domain.ValueName
import kotlinx.rpc.grpc.GrpcMetadata
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.append
import kotlinx.rpc.grpc.asException
import kotlinx.rpc.grpc.get
import kotlinx.rpc.grpc.trailers

/**
 * What a service of this instance tells the app about a refusal, beside the status. The gateway sends it on, and the app makes the sentence.
 *
 * No property is a text. So no service can put a sentence, a name, or a secret into it.
 *
 * @property reason `null` when the status and the call say enough
 * @property value the value that breaks a rule
 * @property min the lowest valid number, or the smallest length
 * @property max the highest valid number, the largest length, or the limit of a list
 */
data class Refusal(
    val reason: RefusalReason? = null,
    val value: ValueName? = null,
    val min: Int? = null,
    val max: Int? = null,
    val itemKind: ItemKind? = null,
)

/** `ApiErrorReason` in `shared/api` has the same names. A name is stable, and it says the rule. */
enum class RefusalReason {
    // The key of the instance.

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

    // A value breaks a rule. `value` has its name, and `min` and `max` have the limit.

    TOO_SHORT,
    TOO_LONG,
    WRONG_CHARACTER,
    WRONG_FORMAT,
    OUT_OF_RANGE,
    DUPLICATE,
    OTHER_INSTANCE,

    // The library.

    /** The item is in the crate. Without this reason, it is on the cart or in the bookcase. */
    ITEM_IN_CRATE,

    /** An item of this kind can't have the value. `itemKind` has the kind. */
    WRONG_KIND,

    /** The item has a line, a rating, or a review. `itemKind` has the kind. */
    ITEM_HAS_LINES,

    /** The user saw episodes of the series. */
    ITEM_HAS_EPISODES,

    /** The game has a play time. */
    ITEM_HAS_PLAY_TIME,

    LAST_SHELF,

    /** The shelf has items, and the request has no other shelf for them. */
    SHELF_HAS_ITEMS,

    /** Not each kind of item in this wing can have the status. */
    STATUS_NOT_IN_WING,

    /** Another device changed the wishlist, so the tray or the items that go to the next tray aren't the ones that the user saw. */
    WISHLIST_CHANGED,

    /** The item can't go to this tray: a shelf has no trays, or the new tray isn't the one of a moved item. */
    WRONG_TRAY,

    // The records and their covers.

    /** Another account of this instance made the edition or the record. */
    OTHER_CREATOR,

    /** `max` has the number of records that one account can write in 24 hours. */
    RECORDS_OF_THE_DAY,

    /** `max` has the number of covers that one account can add in 24 hours. */
    COVERS_OF_THE_DAY,

    /** The account sent many covers in a short time. The next one can go after some seconds. */
    COVERS_TOO_FAST,

    /** The service has too many covers of all accounts to convert. */
    COVERS_IN_WORK,

    COVER_EMPTY,

    /** The connection broke, so only a part of the file arrived. */
    COVER_INCOMPLETE,

    /** The file has another type than JPEG, PNG, and WebP. */
    COVER_WRONG_TYPE,

    /** The file is damaged, or it has another type than the request says. */
    COVER_NOT_READABLE,

    /** `max` has the limit in megabytes of 1,024 x 1,024 bytes. */
    COVER_TOO_LARGE,

    /** One side is much longer than the other one. `max` has the largest ratio. */
    COVER_TOO_NARROW,
    COVER_ANIMATED,

    /** `max` has the limit in megapixels. */
    COVER_TOO_MANY_PIXELS,

    /** The JPEG file has so many scans that the conversion takes too long. */
    COVER_TOO_MANY_SCANS,

    // The friends. Each one is a rule of the own side and says nothing about the other person.

    OWN_ADDRESS,
    OWN_DOMAIN,

    /** The letter only tells something, so the user can't accept it. */
    LETTER_IS_NO_REQUEST,

    /** `max` has the number of requests that one account can send in 24 hours. */
    REQUESTS_OF_THE_DAY,

    /** `max` has the limit for friends and sent requests together. */
    FRIENDS_FULL,
    INVITES_FULL,
    BLOCKS_FULL,

    // The administration.

    /** `max` has the limit for the two lists together. */
    RULES_FULL,
    SELF_TEST_RUNS,

    /** An administrator can't change the own account. */
    OWN_ACCOUNT,
    ACCOUNT_IS_OFF,
    ACCOUNT_IS_ACTIVE,
}

/** Not the trailer `art-library-reason`, which is for calls between instances. */
private const val REASON = "art-library-refusal"
private const val VALUE = "art-library-refusal-value"
private const val MIN = "art-library-refusal-min"
private const val MAX = "art-library-refusal-max"
private const val ITEM_KIND = "art-library-refusal-item-kind"

/**
 * @param description only for the log and for `curl`
 * @param refusal goes in trailers of the call
 */
fun GrpcStatusCode.asRefusal(description: String, refusal: Refusal): GrpcStatusException = asException(
    description,
    GrpcMetadata {
        refusal.reason?.let { append(REASON, it.name) }
        refusal.value?.let { append(VALUE, it.name) }
        refusal.min?.let { append(MIN, it.toString()) }
        refusal.max?.let { append(MAX, it.toString()) }
        refusal.itemKind?.let { append(ITEM_KIND, it.name) }
    },
)

/** A property is `null` when the service didn't send it, and also when this release doesn't know its value. */
val GrpcStatusException.refusal: Refusal
    get() = Refusal(
        reason = named(REASON, RefusalReason.entries),
        value = named(VALUE, ValueName.entries),
        min = trailers?.get(MIN)?.toIntOrNull(),
        max = trailers?.get(MAX)?.toIntOrNull(),
        itemKind = named(ITEM_KIND, ItemKind.entries),
    )

private fun <T : Enum<T>> GrpcStatusException.named(trailer: String, values: List<T>): T? =
    trailers?.get(trailer)?.let { name -> values.find { it.name == name } }

fun Validation.Invalid.toRefusal() = Refusal(
    reason = when (error) {
        ValidationError.TOO_SHORT -> RefusalReason.TOO_SHORT
        ValidationError.TOO_LONG -> RefusalReason.TOO_LONG
        ValidationError.WRONG_CHARACTER -> RefusalReason.WRONG_CHARACTER
        ValidationError.WRONG_FORMAT -> RefusalReason.WRONG_FORMAT
        ValidationError.OUT_OF_RANGE -> RefusalReason.OUT_OF_RANGE
        ValidationError.DUPLICATE -> RefusalReason.DUPLICATE
        ValidationError.OTHER_INSTANCE -> RefusalReason.OTHER_INSTANCE
    },
    value = value,
    min = min,
    max = max,
)
