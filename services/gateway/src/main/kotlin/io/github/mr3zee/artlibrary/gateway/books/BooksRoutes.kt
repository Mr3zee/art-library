package io.github.mr3zee.artlibrary.gateway.books

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookLookupResponse
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnRequest
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import io.github.mr3zee.artlibrary.gateway.ApiException
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.ktor.http.HttpStatusCode
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import kotlinx.rpc.grpc.GrpcStatusCode

internal fun Route.booksRoutes(catalog: CatalogService) {
    route("/books") {
        get("/lookup") {
            val parsed = when (val result = Isbn13.parse(call.request.queryParameters["isbn"].orEmpty())) {
                is IsbnParseResult.Valid -> result.isbn
                is IsbnParseResult.Invalid ->
                    throw ApiException(HttpStatusCode.BadRequest, ApiErrorCode.INVALID_ISBN, result.error.message)
            }
            val response = grpcCall(codes = mapOf(GrpcStatusCode.NOT_FOUND to ApiErrorCode.EDITION_NOT_FOUND)) {
                catalog.lookupByIsbn(LookupByIsbnRequest { isbn = parsed.value })
            }
            call.respond(BookLookupResponse(response.edition.toApi()))
        }
    }
}

private fun Edition.toApi() = BookEdition(title = title, authors = authors, isbn13 = isbn13)
