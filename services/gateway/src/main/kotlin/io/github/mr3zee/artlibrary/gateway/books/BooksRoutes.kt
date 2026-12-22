package io.github.mr3zee.artlibrary.gateway.books

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookCover
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookResponse
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.Cover
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.EditionSource
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnRequest
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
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
            call.respond(BookResponse(response.edition.toApi()))
        }
    }
}

// The generated property of an `optional` field is never null: only `presence` shows a missing value.
private fun Edition.toApi() = BookEdition(
    id = id,
    title = title,
    subtitle = subtitle.takeIf { presence.hasSubtitle },
    authors = authors,
    publisher = publisher.takeIf { presence.hasPublisher },
    publishDate = publishDate.takeIf { presence.hasPublishDate },
    pageCount = pageCount.takeIf { presence.hasPageCount },
    language = language.takeIf { presence.hasLanguage },
    heightMm = heightMm.takeIf { presence.hasHeightMm },
    widthMm = widthMm.takeIf { presence.hasWidthMm },
    thicknessMm = thicknessMm.takeIf { presence.hasThicknessMm },
    isbn10 = isbn10.takeIf { presence.hasIsbn10 },
    isbn13 = isbn13.takeIf { presence.hasIsbn13 },
    cover = if (presence.hasCover) cover.toApi() else null,
    source = source.toApi(),
    sourceKey = sourceKey,
)

private fun Cover.toApi() = BookCover(
    key = key,
    coverUrl = "/api/v1/covers/$key",
    width = width,
    height = height,
    dominantColors = dominantColors,
)

private fun EditionSource.toApi(): BookSource = when (this) {
    EditionSource.OPEN_LIBRARY -> BookSource.OPEN_LIBRARY
    EditionSource.GOOGLE_BOOKS -> BookSource.GOOGLE_BOOKS
    EditionSource.MANUAL -> BookSource.MANUAL
    EditionSource.UNSPECIFIED, is EditionSource.UNRECOGNIZED -> error("The catalog returned the source $this.")
}
