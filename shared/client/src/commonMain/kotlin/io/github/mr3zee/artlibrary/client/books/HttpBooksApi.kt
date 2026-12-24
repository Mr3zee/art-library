package io.github.mr3zee.artlibrary.client.books

import io.github.mr3zee.artlibrary.api.books.BookBatch
import io.github.mr3zee.artlibrary.api.books.BookBatchSummary
import io.github.mr3zee.artlibrary.api.books.BookBatchesResponse
import io.github.mr3zee.artlibrary.api.books.BookCandidate
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookResponse
import io.github.mr3zee.artlibrary.api.books.BookSearchResponse
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.books.StartBookBatchRequest
import io.github.mr3zee.artlibrary.client.GatewayHttp
import io.github.mr3zee.artlibrary.client.jsonBody
import io.github.mr3zee.artlibrary.client.pathPart
import io.ktor.client.request.parameter
import io.ktor.http.BadContentTypeFormatException
import io.ktor.http.ContentType
import io.ktor.http.content.ByteArrayContent

internal class HttpBooksApi(private val http: GatewayHttp) : BooksApi {
    override suspend fun lookup(isbn: String): BookEdition =
        http.get<BookResponse>("books/lookup") { parameter("isbn", isbn) }.edition

    override suspend fun search(query: String, limit: Int): List<BookCandidate> =
        http.get<BookSearchResponse>("books/search") {
            parameter("query", query)
            parameter("limit", limit)
        }.candidates

    override suspend fun importBook(request: ImportBookRequest): BookEdition =
        http.post<BookResponse>("books/import") { jsonBody(request) }.edition

    override suspend fun createManual(request: ManualBookRequest): BookEdition =
        http.post<BookResponse>("books/manual") { jsonBody(request) }.edition

    override suspend fun updateManual(editionId: String, request: ManualBookRequest): BookEdition =
        http.put<BookResponse>("books/manual/${pathPart(editionId)}") { jsonBody(request) }.edition

    override suspend fun uploadCover(content: ByteArray, contentType: String): RecordCover =
        http.upload("covers", ByteArrayContent(content, parseContentType(contentType)))

    override suspend fun startBatch(isbns: List<String>, key: String?): BookBatch =
        http.post("books/batch") { jsonBody(StartBookBatchRequest(isbns, key)) }

    override suspend fun getBatch(batchId: String, cursor: String?): BookBatch =
        http.get("books/batch/${pathPart(batchId)}") { parameter("cursor", cursor) }

    override suspend fun listBatches(): List<BookBatchSummary> = http.get<BookBatchesResponse>("books/batch").batches

    override suspend fun cancelBatch(batchId: String): BookBatch = http.post("books/batch/${pathPart(batchId)}/cancel")
}

/** A browser gives a file of an unknown type the type "". The gateway rejects the type that this function returns for it. */
private fun parseContentType(text: String): ContentType {
    val type = try {
        ContentType.parse(text)
    } catch (_: BadContentTypeFormatException) {
        null
    }
    // `parse` returns `Any` for an empty text.
    return type?.takeIf { it != ContentType.Any } ?: ContentType.Application.OctetStream
}
