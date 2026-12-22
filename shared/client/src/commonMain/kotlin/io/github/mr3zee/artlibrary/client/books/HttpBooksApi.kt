package io.github.mr3zee.artlibrary.client.books

import io.github.mr3zee.artlibrary.api.books.BookCandidate
import io.github.mr3zee.artlibrary.api.books.BookCover
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookResponse
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.client.GatewayHttp
import io.github.mr3zee.artlibrary.client.notImplementedInWpc
import io.ktor.client.request.parameter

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
