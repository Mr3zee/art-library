package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.BookEdition
import io.github.mr3zee.artlibrary.api.BookLookupResponse
import io.github.mr3zee.artlibrary.api.HealthResponse
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnRequest
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.Application
import io.ktor.server.response.respond
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import kotlin.time.Duration.Companion.seconds

private val catalogTimeout = 10.seconds

internal fun Application.installRoutes(catalog: CatalogService) {
    routing {
        route("/api/v1") {
            get("/health") { call.respond(HealthResponse(status = "ok")) }
            get("/books/lookup") {
                val isbn = when (val result = Isbn13.parse(call.request.queryParameters["isbn"].orEmpty())) {
                    is IsbnParseResult.Valid -> result.isbn
                    is IsbnParseResult.Invalid ->
                        throw apiException(HttpStatusCode.BadRequest, ApiErrorCode.INVALID_ISBN, result.error.message)
                }
                call.respond(BookLookupResponse(catalog.lookup(isbn).toApi()))
            }
        }
    }
}

private suspend fun CatalogService.lookup(isbn: Isbn13): Edition {
    val response = try {
        withTimeoutOrNull(catalogTimeout) { lookupByIsbn(LookupByIsbnRequest { this.isbn = isbn.value }) }
            ?: throw catalogUnavailable()
    } catch (e: GrpcStatusException) {
        throw when (e.status.statusCode) {
            GrpcStatusCode.NOT_FOUND ->
                apiException(HttpStatusCode.NotFound, ApiErrorCode.EDITION_NOT_FOUND, "No edition has the ISBN $isbn.")

            GrpcStatusCode.UNAVAILABLE, GrpcStatusCode.DEADLINE_EXCEEDED -> catalogUnavailable()
            else -> e
        }
    }
    return response.edition
}

private fun catalogUnavailable() = apiException(
    HttpStatusCode.ServiceUnavailable,
    ApiErrorCode.CATALOG_UNAVAILABLE,
    "The catalog isn't available. Try again later.",
)

private fun Edition.toApi() = BookEdition(title = title, authors = authors, isbn13 = isbn13)
