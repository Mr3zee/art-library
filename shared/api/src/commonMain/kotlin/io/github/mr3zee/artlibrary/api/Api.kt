package io.github.mr3zee.artlibrary.api

import kotlinx.serialization.Serializable

@Serializable
data class HealthResponse(val status: String)

/** The response of `GET /api/v1/books/lookup`. */
@Serializable
data class BookLookupResponse(val edition: BookEdition)

@Serializable
data class BookEdition(
    val title: String,
    val authors: List<String>,
    /** 13 digits without separators. */
    val isbn13: String,
)

/** The body of every response with a 4xx or 5xx status. */
@Serializable
data class ApiError(val code: ApiErrorCode, val message: String)

@Serializable
enum class ApiErrorCode {
    INVALID_ISBN,
    EDITION_NOT_FOUND,
    CATALOG_UNAVAILABLE,
    NOT_FOUND,
    INTERNAL,
}
