package io.github.mr3zee.artlibrary.common

import kotlinx.rpc.grpc.GrpcMetadata
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.append
import kotlinx.rpc.grpc.asException
import kotlinx.rpc.grpc.get
import kotlinx.rpc.grpc.trailers

/**
 * Why a service of this instance refuses a change, when the status alone doesn't tell the user what to do. The gateway sends it on as
 * `ApiErrorReason`, and the app makes the text. The description of the status is only for the log and for `curl`.
 */
enum class RefusalReason {
    /** The instance has no domain, so it has no key. */
    NO_DOMAIN,

    /** In the mode "off", the instance has no public document. */
    MODE_OFF,

    /** The key in the call isn't the one that the instance has now. */
    KEY_CHANGED,

    /** The instance can't load its own published document. */
    DOCUMENT_NOT_LOADED,

    /** The published document has another key than the instance. */
    DOCUMENT_HAS_OTHER_KEY,

    /** The key file doesn't have the current key. */
    KEY_FILE_WRONG,

    /** No new key waits, so there is no rotation to finish. */
    NO_ROTATION,
}

/** Not the trailer `art-library-reason`, which is for calls between instances. */
private const val TRAILER = "art-library-refusal"

/** @param reason goes in a trailer of the call */
fun GrpcStatusCode.asRefusal(description: String, reason: RefusalReason): GrpcStatusException =
    asException(description, GrpcMetadata { append(TRAILER, reason.name) })

/** Returns `null` without a reason, and for a reason of a newer service. */
val GrpcStatusException.refusalReason: RefusalReason?
    get() = trailers?.get(TRAILER)?.let { name -> RefusalReason.entries.find { it.name == name } }
