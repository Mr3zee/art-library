package io.github.mr3zee.artlibrary.client.books

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookLookupResponse
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.GatewayHttp
import io.ktor.client.request.parameter

interface BooksApi {
    /** @throws GatewayException when the lookup fails */
    suspend fun lookup(isbn: String): BookEdition
}

internal class HttpBooksApi(private val http: GatewayHttp) : BooksApi {
    override suspend fun lookup(isbn: String): BookEdition =
        http.get<BookLookupResponse>("books/lookup") { parameter("isbn", isbn) }.edition
}
