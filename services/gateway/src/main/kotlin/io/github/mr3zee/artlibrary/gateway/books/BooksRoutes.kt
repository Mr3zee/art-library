package io.github.mr3zee.artlibrary.gateway.books

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookBatchesResponse
import io.github.mr3zee.artlibrary.api.books.BookResponse
import io.github.mr3zee.artlibrary.api.books.BookSearchResponse
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.ImportBookRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.books.StartBookBatchRequest
import io.github.mr3zee.artlibrary.catalog.v1.CancelIsbnBatchRequest
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.EditionSource
import io.github.mr3zee.artlibrary.catalog.v1.GetIsbnBatchRequest
import io.github.mr3zee.artlibrary.catalog.v1.ImportEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListIsbnBatchesRequest
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnRequest
import io.github.mr3zee.artlibrary.catalog.v1.SearchEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.StartIsbnBatchRequest
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.domain.BookLimits
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnError
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import io.github.mr3zee.artlibrary.domain.messageFor
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.validateBatchKey
import io.github.mr3zee.artlibrary.domain.validateBatchSize
import io.github.mr3zee.artlibrary.domain.validateGoogleBooksKey
import io.github.mr3zee.artlibrary.domain.validateOpenLibraryKey
import io.github.mr3zee.artlibrary.domain.validateSearchLimit
import io.github.mr3zee.artlibrary.domain.validateSearchQuery
import io.github.mr3zee.artlibrary.gateway.ApiException
import io.github.mr3zee.artlibrary.gateway.allowCompression
import io.github.mr3zee.artlibrary.gateway.AccountRequestLimits
import io.github.mr3zee.artlibrary.gateway.auth.accountId
import io.github.mr3zee.artlibrary.gateway.badRequest
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.github.mr3zee.artlibrary.gateway.orBadRequest
import io.github.mr3zee.artlibrary.gateway.receiveJson
import io.ktor.http.HttpStatusCode
import io.ktor.http.Parameters
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import io.ktor.server.util.getOrFail
import kotlinx.rpc.grpc.GrpcStatusCode

private val editionCodes = mapOf(
    GrpcStatusCode.NOT_FOUND to ApiErrorCode.EDITION_NOT_FOUND,
    GrpcStatusCode.FAILED_PRECONDITION to ApiErrorCode.COVER_NOT_FOUND,
)

private val importCodes = mapOf(
    GrpcStatusCode.NOT_FOUND to ApiErrorCode.EDITION_NOT_FOUND,
    GrpcStatusCode.FAILED_PRECONDITION to ApiErrorCode.SOURCE_NOT_CONFIGURED,
)

/** @param limits the entries by hand of each account, together with the ones of the films, series, and games */
internal fun Route.booksRoutes(catalog: CatalogService, limits: AccountRequestLimits) {
    route("/books") {
        get("/lookup") {
            val parsed = parseIsbn(call.request.queryParameters["isbn"].orEmpty())
            val response = grpcCall(editionCodes) {
                catalog.lookupByIsbn(LookupByIsbnRequest { isbn = parsed.value })
            }
            call.respond(BookResponse(response.edition.toApi()))
        }
        get("/search") {
            val message = searchRequest(call.request.queryParameters)
            val response = grpcCall { catalog.searchEditions(message) }
            call.allowCompression()
            call.respond(BookSearchResponse(response.candidates.map { it.toApi() }))
        }
        post("/import") {
            val message = call.receiveJson<ImportBookRequest>().toProto()
            val response = grpcCall(importCodes) { catalog.importEdition(message) }
            call.respond(BookResponse(response.edition.toApi()))
        }
        post("/manual") {
            limits.acquire(call.accountId)
            val values = call.receiveJson<ManualBookRequest>().toProto()
            val response = grpcCall(editionCodes) {
                catalog.createManualEdition(
                    CreateManualEditionRequest {
                        createdByAccountId = call.accountId
                        edition = values
                    },
                )
            }
            call.respond(HttpStatusCode.Created, BookResponse(response.edition.toApi()))
        }
        put("/manual/{editionId}") {
            limits.acquire(call.accountId)
            val values = call.receiveJson<ManualBookRequest>().toProto()
            val response = grpcCall(editionCodes) {
                catalog.updateManualEdition(
                    UpdateManualEditionRequest {
                        editionId = call.parameters.getOrFail("editionId")
                        accountId = call.accountId
                        edition = values
                    },
                )
            }
            call.respond(BookResponse(response.edition.toApi()))
        }
        post("/batch") {
            val request = call.receiveJson<StartBookBatchRequest>()
            validateBatchSize(request.isbns.size).orBadRequest()
            val clientKey = optionalText(request.key)?.let { validateBatchKey(it).orBadRequest() }
            val parsed = request.isbns.map { text -> parseIsbn(text) { it.messageFor(text) }.value }
            val response = grpcCall {
                catalog.startIsbnBatch(
                    StartIsbnBatchRequest {
                        accountId = call.accountId
                        isbns = parsed
                        clientKey?.let { key = it }
                    },
                )
            }
            call.respond(HttpStatusCode.Created, response.batch.toApi())
        }
        get("/batch") {
            val response = grpcCall { catalog.listIsbnBatches(ListIsbnBatchesRequest { accountId = call.accountId }) }
            call.respond(BookBatchesResponse(response.batches.map { it.toApi() }))
        }
        get("/batch/{batchId}") {
            val id = call.parameters.getOrFail("batchId")
            val known = call.request.queryParameters["cursor"]
            val response = grpcCall {
                catalog.getIsbnBatch(
                    GetIsbnBatchRequest {
                        batchId = id
                        accountId = call.accountId
                        known?.let { cursor = it }
                    },
                )
            }
            call.allowCompression()
            call.respond(response.batch.toApi())
        }
        post("/batch/{batchId}/cancel") {
            val id = call.parameters.getOrFail("batchId")
            val response = grpcCall {
                catalog.cancelIsbnBatch(CancelIsbnBatchRequest { batchId = id; accountId = call.accountId })
            }
            call.respond(response.batch.toApi())
        }
    }
}

private fun parseIsbn(text: String, message: (IsbnError) -> String = { it.message }): Isbn13 =
    when (val result = Isbn13.parse(text)) {
        is IsbnParseResult.Valid -> result.isbn
        is IsbnParseResult.Invalid ->
            throw ApiException(HttpStatusCode.BadRequest, ApiErrorCode.INVALID_ISBN, message(result.error))
    }

private fun searchRequest(parameters: Parameters): SearchEditionsRequest {
    val words = validateSearchQuery(parameters["query"].orEmpty()).orBadRequest()
    val size = when (val text = parameters["limit"]) {
        null -> BookLimits.SEARCH_DEFAULT_RESULTS
        else -> validateSearchLimit(text.toIntOrNull() ?: badRequest("The number of results isn't a number."))
            .orBadRequest()
    }
    return SearchEditionsRequest {
        query = words
        limit = size
    }
}

private fun ImportBookRequest.toProto(): ImportEditionRequest {
    val (protoSource, key) = when (source) {
        BookSource.OPEN_LIBRARY -> EditionSource.OPEN_LIBRARY to validateOpenLibraryKey(sourceKey).orBadRequest()
        BookSource.GOOGLE_BOOKS -> EditionSource.GOOGLE_BOOKS to validateGoogleBooksKey(sourceKey).orBadRequest()
        BookSource.MANUAL, BookSource.UNKNOWN -> badRequest("The source $source has no import.")
    }
    return ImportEditionRequest {
        source = protoSource
        sourceKey = key
    }
}
