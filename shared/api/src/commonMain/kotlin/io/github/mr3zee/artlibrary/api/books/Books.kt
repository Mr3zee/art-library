package io.github.mr3zee.artlibrary.api.books

import kotlinx.serialization.Serializable
import kotlin.time.Instant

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
    val cover: RecordCover? = null,
    /** The user can change only an edition with the source [BookSource.MANUAL]. */
    val source: BookSource = BookSource.UNKNOWN,
    /** With [source], the same key as in [BookCandidate]. */
    val sourceKey: String,
)

/**
 * An image in three sizes. The addresses are absolute URLs, or paths on the origin of the gateway. A client doesn't
 * change them. Without [smallUrl] or [mediumUrl] in the JSON, the image has only the size of [coverUrl].
 */
@Serializable
data class RecordCover(
    /** The value for [ManualBookRequest.coverKey]. */
    val key: String,
    /** The address of the largest image. */
    val coverUrl: String,
    /** The size of the largest image in pixels. All sizes have the same side ratio, except for the rounding. */
    val width: Int,
    val height: Int,
    /** 1 to 5 colors as `#rrggbb`, most dominant first. */
    val dominantColors: List<String>,
    /** The address of the image with a longest side of at most 256 pixels, for a list or a book on a shelf. */
    val smallUrl: String = coverUrl,
    /** The address of the image with a longest side of at most 768 pixels, for one book in front of the user. */
    val mediumUrl: String = coverUrl,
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
    /** [RecordCover.key] of an uploaded cover. */
    val coverKey: String? = null,
    /** An ISBN-10 or an ISBN-13, with or without separators. The edition has both forms without separators. */
    val isbn13: String? = null,
)

/** The body of `POST /api/v1/books/batch`: 1 to `BookLimits.BATCH_MAX_ISBNS` ISBNs. */
@Serializable
data class StartBookBatchRequest(
    val isbns: List<String>,
    /** A random value for this job. A second request with the same key returns the same job. See `validateBatchKey`. */
    val key: String? = null,
)

/** A job that finds the editions of many ISBNs. The server deletes it 24 hours after its start. */
@Serializable
data class BookBatch(
    val id: String,
    val state: BookBatchState = BookBatchState.UNKNOWN,
    /**
     * One result for each different ISBN, in the order of the request. The answer to a request with a cursor has only the
     * results that changed after it.
     */
    val results: List<BookBatchResult>,
    /** The value for the next request. It has no meaning for a client. */
    val cursor: String? = null,
    /** The batch isn't [BookBatchState.RUNNING] and waits for no cover, so a client can stop asking for it. */
    val coversSettled: Boolean = false,
)

/** The response of `GET /api/v1/books/batch`: the batches of the account, newest first. */
@Serializable
data class BookBatchesResponse(val batches: List<BookBatchSummary>)

/** A batch without its results. */
@Serializable
data class BookBatchSummary(
    val id: String,
    val state: BookBatchState = BookBatchState.UNKNOWN,
    val startedAt: Instant,
    val resultCount: Int,
    /** The number of results that are [BookBatchResultState.PENDING]. */
    val pendingCount: Int,
    /** The same as [BookBatch.coversSettled]. */
    val coversSettled: Boolean = false,
)

@Serializable
enum class BookBatchState {
    /** The server never sends this state. A client uses it for a state that a newer server added. */
    UNKNOWN,
    /** At least one result is [BookBatchResultState.PENDING]. */
    RUNNING,
    FINISHED,
    CANCELED,
}

@Serializable
data class BookBatchResult(
    /** 13 digits without separators. */
    val isbn13: String,
    val state: BookBatchResultState = BookBatchResultState.UNKNOWN,
    /** Only for [BookBatchResultState.FOUND]. Its cover can come later. */
    val edition: BookEdition? = null,
)

@Serializable
enum class BookBatchResultState {
    /** The server never sends this state. A client uses it for a state that a newer server added. */
    UNKNOWN,
    PENDING,
    FOUND,
    NOT_FOUND,
    /** A source didn't answer. A later batch can find the edition. */
    UNAVAILABLE,
    /** The user canceled the batch before the server finished this ISBN. */
    CANCELED,
}
