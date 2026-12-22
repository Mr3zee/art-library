package io.github.mr3zee.artlibrary.client.books

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookCandidate
import io.github.mr3zee.artlibrary.api.books.BookCover
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookResponse
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.client.GatewayHttp
import io.github.mr3zee.artlibrary.client.notImplementedInWpc
import io.github.mr3zee.artlibrary.domain.BookLimits
import io.ktor.client.request.parameter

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
    suspend fun uploadCover(content: ByteArray, contentType: String): BookCover
}

internal class HttpBooksApi(private val http: GatewayHttp) : BooksApi {
    override suspend fun lookup(isbn: String): BookEdition =
        http.get<BookResponse>("books/lookup") { parameter("isbn", isbn) }.edition

    override suspend fun search(query: String, limit: Int): List<BookCandidate> = notImplementedInWpc()
    override suspend fun importBook(request: ImportBookRequest): BookEdition = notImplementedInWpc()
    override suspend fun createManual(request: ManualBookRequest): BookEdition = notImplementedInWpc()

    override suspend fun updateManual(editionId: String, request: ManualBookRequest): BookEdition =
        notImplementedInWpc()

    override suspend fun uploadCover(content: ByteArray, contentType: String): BookCover = notImplementedInWpc()
}
