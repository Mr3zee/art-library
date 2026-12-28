package io.github.mr3zee.artlibrary.gateway.library

import com.google.protobuf.kotlin.toInstant
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.CreateDeliveryRequest
import io.github.mr3zee.artlibrary.api.library.CreateDeliveryResponse
import io.github.mr3zee.artlibrary.api.library.Delivery
import io.github.mr3zee.artlibrary.api.library.DeliveryLine
import io.github.mr3zee.artlibrary.api.library.DeliveryLineState
import io.github.mr3zee.artlibrary.api.library.DeliverySource
import io.github.mr3zee.artlibrary.api.library.DropDeliveryLinesRequest
import io.github.mr3zee.artlibrary.api.library.LineResult
import io.github.mr3zee.artlibrary.api.library.SettleDeliveryRequest
import io.github.mr3zee.artlibrary.api.library.SettledLine
import io.github.mr3zee.artlibrary.api.library.TakeFromDeliveryRequest
import io.github.mr3zee.artlibrary.api.library.TakeFromDeliveryResponse
import io.github.mr3zee.artlibrary.api.records.toDomain
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.RecordService
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.validateBatchKey
import io.github.mr3zee.artlibrary.domain.validateDeliveryLine
import io.github.mr3zee.artlibrary.domain.validateDeliverySize
import io.github.mr3zee.artlibrary.gateway.ApiException
import io.github.mr3zee.artlibrary.gateway.auth.accountId
import io.github.mr3zee.artlibrary.gateway.badRequest
import io.github.mr3zee.artlibrary.gateway.defaultMessage
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.github.mr3zee.artlibrary.gateway.orBadRequest
import io.github.mr3zee.artlibrary.gateway.receiveJson
import io.github.mr3zee.artlibrary.gateway.records.toApi
import io.github.mr3zee.artlibrary.library.v1.BringBackDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.CreateDeliveryRequest as ProtoCreateDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.Delivery as ProtoDelivery
import io.github.mr3zee.artlibrary.library.v1.DeliveryLine as ProtoDeliveryLine
import io.github.mr3zee.artlibrary.library.v1.DeliveryLineChange
import io.github.mr3zee.artlibrary.library.v1.DeliveryLineResult
import io.github.mr3zee.artlibrary.library.v1.DeliveryLineState as ProtoDeliveryLineState
import io.github.mr3zee.artlibrary.library.v1.DeliveryNotAvailable
import io.github.mr3zee.artlibrary.library.v1.DeliveryNotFound
import io.github.mr3zee.artlibrary.library.v1.DeliveryRecord
import io.github.mr3zee.artlibrary.library.v1.DropDeliveryLinesRequest as ProtoDropDeliveryLinesRequest
import io.github.mr3zee.artlibrary.library.v1.FinishDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.PostponeDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.SettleDeliveryLinesRequest
import io.github.mr3zee.artlibrary.library.v1.StopDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.TakeFromDeliveryRequest as ProtoTakeFromDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import io.ktor.http.HttpStatusCode
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import kotlinx.rpc.grpc.GrpcStatusCode

private val deliveryChanged = mapOf(GrpcStatusCode.ABORTED to ApiErrorCode.DELIVERY_CHANGED)

/** The lists of new things that wait for a place. Each call has the account of the session, and `library` finds a delivery only for its owner. */
internal fun Route.deliveryRoutes(library: LibraryService, catalog: CatalogService, records: RecordService) = route("/deliveries") {
    post {
        val ownWing = call.wing()
        val request = call.receiveJson<CreateDeliveryRequest>()
        val validKey = validateBatchKey(request.key).orBadRequest()
        validateDeliverySize(request.lines.size).orBadRequest()
        val validLines = request.lines.map { validateDeliveryLine(it).orBadRequest() }
        val response = grpcCall(mapOf(GrpcStatusCode.RESOURCE_EXHAUSTED to ApiErrorCode.DELIVERY_FULL)) {
            library.createDelivery(
                ProtoCreateDeliveryRequest {
                    accountId = call.accountId
                    wing = ownWing.toProto()
                    key = validKey
                    lines = validLines
                },
            )
        }
        call.respond(HttpStatusCode.Created, CreateDeliveryResponse(response.deliveryId, response.change.toApi()))
    }
    route("/{deliveryId}") {
        put("/lines") {
            val lines = call.receiveJson<SettleDeliveryRequest>().lines
            validateDeliverySize(lines.size).orBadRequest()
            val recordIds = lines.mapNotNull { it.result }.filter { it.state == DeliveryLineState.FOUND }
                .map { it.recordId ?: badRequest("A line that was found needs its record.") }.distinct()
            // The library can't check the records. Each service of the catalog ignores the IDs of the other one.
            val editions = if (recordIds.isEmpty()) emptyList() else catalog.editions(recordIds)
            val otherIds = recordIds - editions.mapTo(mutableSetOf()) { it.id }
            val media = if (otherIds.isEmpty()) emptyList() else records.records(otherIds).map { it.toApi() }
            val kinds = editions.associate { it.id to ItemKind.BOOK } + media.associate { it.id to it.details.toDomain().kind }
            val protoChanges = lines.flatMap { it.toProto(kinds) }
            val response = grpcCall(deliveryChanged) {
                library.settleDeliveryLines(
                    SettleDeliveryLinesRequest {
                        accountId = call.accountId
                        deliveryId = id("deliveryId")
                        changes = protoChanges
                    },
                )
            }
            call.respond(response.change.toApi().copy(editions = editions, records = media))
        }
        post("/stop") {
            respondChange {
                library.stopDelivery(
                    StopDeliveryRequest {
                        accountId = call.accountId
                        deliveryId = id("deliveryId")
                    },
                ).change
            }
        }
        post("/later") {
            respondChange {
                library.postponeDelivery(
                    PostponeDeliveryRequest {
                        accountId = call.accountId
                        deliveryId = id("deliveryId")
                    },
                ).change
            }
        }
        post("/take") {
            val request = call.receiveJson<TakeFromDeliveryRequest>()
            if (request.lineIds.isEmpty()) badRequest("Select the lines that get a place.")
            val validTarget = request.target.toProto(canBeCrate = true)
            val codes = deliveryChanged + mapOf(
                GrpcStatusCode.FAILED_PRECONDITION to ApiErrorCode.DELIVERY_SEARCHING,
                GrpcStatusCode.RESOURCE_EXHAUSTED to ApiErrorCode.CRATE_FULL,
            )
            val response = grpcCall(codes) {
                library.takeFromDelivery(
                    ProtoTakeFromDeliveryRequest {
                        accountId = call.accountId
                        deliveryId = id("deliveryId")
                        lineIds = request.lineIds
                        target = validTarget
                        trays = request.trays
                        canComeBack = request.canComeBack
                    },
                )
            }
            call.respond(TakeFromDeliveryResponse(response.skippedLineIds, response.change.toApi()))
        }
        post("/bring-back") {
            respondChange(deliveryChanged) {
                library.bringBackDelivery(
                    BringBackDeliveryRequest {
                        accountId = call.accountId
                        deliveryId = id("deliveryId")
                    },
                ).change
            }
        }
        post("/finish") {
            respondChange {
                library.finishDelivery(
                    FinishDeliveryRequest {
                        accountId = call.accountId
                        deliveryId = id("deliveryId")
                    },
                ).change
            }
        }
        post("/drop") {
            val droppedIds = call.receiveJson<DropDeliveryLinesRequest>().lineIds
            if (droppedIds.isEmpty()) badRequest("Select the lines that go away.")
            respondChange(deliveryChanged) {
                library.dropDeliveryLines(
                    ProtoDropDeliveryLinesRequest {
                        accountId = call.accountId
                        deliveryId = id("deliveryId")
                        lineIds = droppedIds
                    },
                ).change
            }
        }
    }
}

/** @param kinds the kind of each record that the catalog has */
private fun SettledLine.toProto(kinds: Map<String, ItemKind>): List<DeliveryLineChange> {
    val changed = listOfNotNull(
        correctedText?.let { DeliveryLineChange.Kind.CorrectedText(validateDeliveryLine(it).orBadRequest()) },
        result?.let { DeliveryLineChange.Kind.Result(it.toProto(kinds)) },
    )
    if (changed.isEmpty()) badRequest("Each line needs a new text or a result.")
    val id = lineId
    return changed.map { change ->
        DeliveryLineChange {
            lineId = id
            kind = change
        }
    }
}

private fun LineResult.toProto(kinds: Map<String, ItemKind>): DeliveryLineResult {
    val searched = text
    val found = when (state) {
        DeliveryLineState.FOUND -> DeliveryLineResult.Outcome.Found(record(checkNotNull(recordId), kinds))
        DeliveryLineState.NOT_FOUND -> DeliveryLineResult.Outcome.NotFound(DeliveryNotFound {})
        DeliveryLineState.NOT_AVAILABLE -> DeliveryLineResult.Outcome.NotAvailable(DeliveryNotAvailable {})
        else -> badRequest("A search doesn't have this result.")
    }
    return DeliveryLineResult {
        text = searched
        outcome = found
    }
}

private fun record(id: String, kinds: Map<String, ItemKind>): DeliveryRecord {
    val code = ApiErrorCode.EDITION_NOT_FOUND
    val foundKind = kinds[id] ?: throw ApiException(HttpStatusCode.NotFound, code, defaultMessage(code))
    return DeliveryRecord {
        kind = foundKind.toLibraryProto()
        recordId = id
    }
}

internal fun ProtoDelivery.toApi() = Delivery(id, DeliverySource.LIST, ready, createdAt.toInstant(), lines.map { it.toApi() })

private fun ProtoDeliveryLine.toApi() = DeliveryLine(
    id = id,
    text = text,
    state = state.toApi(),
    kind = if (presence.hasKind) kind.toApi() else null,
    recordId = recordId.takeIf { presence.hasRecordId },
    itemId = itemId.takeIf { presence.hasItemId },
)

private fun ProtoDeliveryLineState.toApi(): DeliveryLineState = when (this) {
    ProtoDeliveryLineState.OPEN -> DeliveryLineState.OPEN
    ProtoDeliveryLineState.FOUND -> DeliveryLineState.FOUND
    ProtoDeliveryLineState.NOT_FOUND -> DeliveryLineState.NOT_FOUND
    ProtoDeliveryLineState.NOT_AVAILABLE -> DeliveryLineState.NOT_AVAILABLE
    ProtoDeliveryLineState.STOPPED -> DeliveryLineState.STOPPED
    ProtoDeliveryLineState.TWICE -> DeliveryLineState.TWICE
    ProtoDeliveryLineState.TAKEN -> DeliveryLineState.TAKEN
    ProtoDeliveryLineState.UNSPECIFIED, is ProtoDeliveryLineState.UNRECOGNIZED -> error("The library returned a line with the state $this.")
}
