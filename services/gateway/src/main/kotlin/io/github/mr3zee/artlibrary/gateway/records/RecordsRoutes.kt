package io.github.mr3zee.artlibrary.gateway.records

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.records.ManualRecordRequest
import io.github.mr3zee.artlibrary.api.records.OwnPlatformsResponse
import io.github.mr3zee.artlibrary.api.records.RecordResponse
import io.github.mr3zee.artlibrary.api.records.RecordSearchResponse
import io.github.mr3zee.artlibrary.api.records.toDomain
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualRecordRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListOwnPlatformsRequest
import io.github.mr3zee.artlibrary.catalog.v1.RecordService
import io.github.mr3zee.artlibrary.catalog.v1.SearchRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualRecordRequest
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.domain.BookLimits
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.validateRecordYear
import io.github.mr3zee.artlibrary.domain.validateSearchLimit
import io.github.mr3zee.artlibrary.domain.validateSearchQuery
import io.github.mr3zee.artlibrary.domain.wingOf
import io.github.mr3zee.artlibrary.gateway.AccountRequestLimits
import io.github.mr3zee.artlibrary.gateway.allowCompression
import io.github.mr3zee.artlibrary.gateway.auth.accountId
import io.github.mr3zee.artlibrary.gateway.badRequest
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.github.mr3zee.artlibrary.gateway.library.toProto
import io.github.mr3zee.artlibrary.gateway.notFound
import io.github.mr3zee.artlibrary.gateway.orBadRequest
import io.github.mr3zee.artlibrary.gateway.receiveJson
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.install
import io.ktor.server.plugins.bodylimit.RequestBodyLimit
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import io.ktor.server.util.getOrFail
import kotlinx.rpc.grpc.GrpcStatusCode

/** A record with the maximum of each value fits. */
private const val MAX_RECORD_BYTES = 512L * 1024

private val manualCodes = mapOf(
    GrpcStatusCode.ALREADY_EXISTS to ApiErrorCode.PLATFORM_CODE_USED,
    GrpcStatusCode.FAILED_PRECONDITION to ApiErrorCode.COVER_NOT_FOUND,
)

/**
 * The films, the series, and the games of the catalog.
 *
 * Each request counts for [limits]. A kind whose wing the instance doesn't have doesn't exist for a client: the answer is 404. The library has the
 * setting, and [accounts] tells it.
 */
internal fun Route.recordsRoutes(records: RecordService, accounts: AccountService, limits: AccountRequestLimits) {
    suspend fun requireOpen(kind: ItemKind) {
        val wings = grpcCall { accounts.getInstanceInfo(GetInstanceInfoRequest {}) }.wings
        if (wingOf(kind).toProto() !in wings) notFound()
    }

    suspend fun ApplicationCall.receiveRecord(): ManualRecordRequest =
        receiveJson<ManualRecordRequest>().also { requireOpen(it.details.toDomain().kind) }

    route("/records") {
        install(RequestBodyLimit) { bodyLimit { MAX_RECORD_BYTES } }

        get("/search") {
            limits.acquire(call.accountId)
            val parameters = call.request.queryParameters
            val searched = ItemKind.entries.find { it.name == parameters["kind"] && it != ItemKind.BOOK } ?: badRequest("The kind isn't known.")
            requireOpen(searched)
            val words = validateSearchQuery(parameters["query"].orEmpty()).orBadRequest()
            val released = parameters["year"]?.let { validateRecordYear(it.toIntOrNull() ?: badRequest("The year isn't a number.")).orBadRequest() }
            val size = parameters["limit"]?.let {
                validateSearchLimit(it.toIntOrNull() ?: badRequest("The number of results isn't a number.")).orBadRequest()
            }
            val response = grpcCall {
                records.searchRecords(
                    SearchRecordsRequest {
                        accountId = call.accountId
                        kind = searched.toProto()
                        query = words
                        released?.let { year = it }
                        limit = size ?: BookLimits.SEARCH_DEFAULT_RESULTS
                    },
                )
            }
            call.allowCompression()
            call.respond(RecordSearchResponse(response.records.map { it.toApi() }, response.hasSource))
        }
        get("/platforms") {
            limits.acquire(call.accountId)
            requireOpen(ItemKind.GAME)
            val response = grpcCall { records.listOwnPlatforms(ListOwnPlatformsRequest { accountId = call.accountId }) }
            call.respond(OwnPlatformsResponse(response.platforms.map { it.toApi() }))
        }
        get("/{recordId}") {
            limits.acquire(call.accountId)
            val response = grpcCall { records.getRecords(GetRecordsRequest { ids = listOf(call.parameters.getOrFail("recordId")) }) }
            val record = response.records.singleOrNull()?.toApi() ?: notFound()
            requireOpen(record.details.toDomain().kind)
            call.allowCompression()
            call.respond(RecordResponse(record))
        }
        post("/manual") {
            limits.acquire(call.accountId)
            val values = call.receiveRecord().toProto()
            val response = grpcCall(manualCodes) {
                records.createManualRecord(
                    CreateManualRecordRequest {
                        accountId = call.accountId
                        record = values
                    },
                )
            }
            call.respond(HttpStatusCode.Created, RecordResponse(response.record.toApi()))
        }
        put("/manual/{recordId}") {
            limits.acquire(call.accountId)
            val values = call.receiveRecord().toProto()
            val response = grpcCall(manualCodes) {
                records.updateManualRecord(
                    UpdateManualRecordRequest {
                        recordId = call.parameters.getOrFail("recordId")
                        accountId = call.accountId
                        record = values
                    },
                )
            }
            call.respond(RecordResponse(response.record.toApi()))
        }
    }
}
