package io.github.mr3zee.artlibrary.api.books

import kotlinx.serialization.Serializable

/** The response of the lookup, the import, and the changes of a manual edition. */
@Serializable
data class BookResponse(val edition: BookEdition)

/** An edition of a book. A property is `null` when the value isn't known. */
@Serializable
data class BookEdition(
    val id: String,
    val title: String,
    val subtitle: String? = null,
    /** In the order of the title page. Can be empty. */
    val authors: List<String> = emptyList(),
    val publisher: String? = null,
    /** `2015`, `2015-03`, or `2015-03-14`. */
    val publishDate: String? = null,
    val pageCount: Int? = null,
    /** ISO 639 code in lowercase, for example `en`. */
    val language: String? = null,
    val heightMm: Int? = null,
    val widthMm: Int? = null,
    val thicknessMm: Int? = null,
    /** 10 characters without separators. */
    val isbn10: String? = null,
    /** 13 digits without separators. */
    val isbn13: String? = null,
    val cover: BookCover? = null,
    /** The user can change only an edition with the source [BookSource.MANUAL]. */
    val source: BookSource = BookSource.UNKNOWN,
    /** With [source], the same key as in [BookCandidate]. */
    val sourceKey: String,
)

@Serializable
data class BookCover(
    /** The value for [ManualBookRequest.coverKey]. */
    val key: String,
    /** The address of the image: an absolute URL, or a path on the origin of the gateway. */
    val coverUrl: String,
    /** The size of the image in pixels. */
    val width: Int,
    val height: Int,
    /** 1 to 5 colors as `#rrggbb`, most dominant first. */
    val dominantColors: List<String>,
)

@Serializable
enum class BookSource {
    /** The server never sends this source. A client uses it for a source that a newer server added. */
    UNKNOWN,
    OPEN_LIBRARY,
    GOOGLE_BOOKS,
    MANUAL,
}

/** The response of `GET /api/v1/books/search`. The best match is first. */
@Serializable
data class BookSearchResponse(val candidates: List<BookCandidate>)

/** A search result. Import it with [ImportBookRequest] to get an edition. */
@Serializable
data class BookCandidate(
    val source: BookSource = BookSource.UNKNOWN,
    val sourceKey: String,
    val title: String,
    val authors: List<String> = emptyList(),
    val publishYear: Int? = null,
    val isbn13: String? = null,
    val publisher: String? = null,
)

/** The body of `POST /api/v1/books/import`. */
@Serializable
data class ImportBookRequest(val source: BookSource, val sourceKey: String)

/**
 * The body of `POST /api/v1/books/manual` and `PUT /api/v1/books/manual/{editionId}`. The limits are in
 * `ManualEditionLimits`. A change replaces all values, so a `null` or a blank text
 * deletes the old value.
 */
@Serializable
data class ManualBookRequest(
    val title: String,
    val subtitle: String? = null,
    val authors: List<String> = emptyList(),
    val publisher: String? = null,
    /** `2015`, `2015-03`, or `2015-03-14`. */
    val publishDate: String? = null,
    val pageCount: Int? = null,
    /** ISO 639 code in lowercase, for example `en`. */
    val language: String? = null,
    val heightMm: Int? = null,
    val widthMm: Int? = null,
    val thicknessMm: Int? = null,
    /** [BookCover.key] of an uploaded cover. */
    val coverKey: String? = null,
    /** An ISBN-10 or an ISBN-13, with or without separators. The edition has both forms without separators. */
    val isbn13: String? = null,
)
