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
    UNSUPPORTED_MEDIA_TYPE,
    TOO_MANY_REQUESTS,
    INTERNAL,
    SERVICE_UNAVAILABLE,

    INVALID_ISBN,
    EDITION_NOT_FOUND,
}
