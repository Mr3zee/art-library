package io.github.mr3zee.artlibrary.client.books

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookBatch
import io.github.mr3zee.artlibrary.api.books.BookBatchState
import io.github.mr3zee.artlibrary.api.books.BookBatchSummary
import io.github.mr3zee.artlibrary.api.books.BookCandidate
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.domain.BookLimits

/** Finds and creates editions. No function adds an edition to the library. */
interface BooksApi {
    /**
     * Finds an edition by its ISBN. Fails with [ApiErrorCode.INVALID_ISBN] or
     * [ApiErrorCode.EDITION_NOT_FOUND].
     */
    suspend fun lookup(isbn: String): BookEdition

    /**
     * Searches by title and author. No match is an empty list.
     *
     * @param limit 1 to [BookLimits.SEARCH_MAX_RESULTS]
     */
    suspend fun search(query: String, limit: Int = BookLimits.SEARCH_DEFAULT_RESULTS): List<BookCandidate>

    /** Stores the edition of a search result. A second import returns the same edition. */
    suspend fun importBook(request: ImportBookRequest): BookEdition

    suspend fun createManual(request: ManualBookRequest): BookEdition

    /**
     * Replaces all values of a manual edition. Only the account that created the edition can change it.
     * The call doesn't change the revision of the library. Replace the edition in `Library.editions`.
     */
    suspend fun updateManual(editionId: String, request: ManualBookRequest): BookEdition

    /**
     * Stores a cover for a manual edition.
     *
     * @param content at most [BookLimits.COVER_MAX_BYTES] bytes
     * @param contentType one of [BookLimits.COVER_CONTENT_TYPES]
     */
    suspend fun uploadCover(content: ByteArray, contentType: String): RecordCover

    /**
     * Starts a job that finds the editions of many ISBNs, and returns the results that the server has at once. Call
     * [getBatch] every 2 seconds while the state is [BookBatchState.RUNNING]. After that, covers can arrive until
     * [BookBatch.coversSettled]. They come slowly, so a call every 10 seconds is enough.
     *
     * Fails with [ApiErrorCode.INVALID_ISBN] when one ISBN isn't valid, and with [ApiErrorCode.TOO_MANY_REQUESTS] when
     * too many jobs run.
     *
     * @param isbns 1 to [BookLimits.BATCH_MAX_ISBNS]
     * @param key a random value for this job, for example a UUID. When the result of a call is unknown, send the same request
     * again: the server returns the same job.
     */
    suspend fun startBatch(isbns: List<String>, key: String? = null): BookBatch

    /**
     * Fails with [ApiErrorCode.NOT_FOUND] 24 hours after the start of the job.
     *
     * @param cursor [BookBatch.cursor] of the last answer. Then the answer has only the results that changed after it.
     */
    suspend fun getBatch(batchId: String, cursor: String? = null): BookBatch

    /** Returns the jobs of the last 24 hours, newest first. */
    suspend fun listBatches(): List<BookBatchSummary>

    /** Stops a job and keeps its results. A job that ended doesn't change. */
    suspend fun cancelBatch(batchId: String): BookBatch
}
