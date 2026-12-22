package io.github.mr3zee.artlibrary.api.books

import kotlinx.serialization.Serializable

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
