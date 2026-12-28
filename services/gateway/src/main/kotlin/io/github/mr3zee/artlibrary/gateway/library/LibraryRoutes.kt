package io.github.mr3zee.artlibrary.gateway.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.library.AddItemRequest
import io.github.mr3zee.artlibrary.api.library.AddItemResponse
import io.github.mr3zee.artlibrary.api.library.CreateCustomStatusResponse
import io.github.mr3zee.artlibrary.api.library.CreateShelfRequest
import io.github.mr3zee.artlibrary.api.library.CreateShelfResponse
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.CutStatusRequest
import io.github.mr3zee.artlibrary.api.library.DeleteCustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.DeleteOldShelfRequest
import io.github.mr3zee.artlibrary.api.library.DeleteShelfRequest
import io.github.mr3zee.artlibrary.api.library.EmptyCrateRequest
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.MoveItemRequest
import io.github.mr3zee.artlibrary.api.library.MoveShelfRequest
import io.github.mr3zee.artlibrary.api.library.PutInCrateRequest
import io.github.mr3zee.artlibrary.api.library.RenameShelfRequest
import io.github.mr3zee.artlibrary.api.library.ReorderShelfRequest
import io.github.mr3zee.artlibrary.api.library.ReorderWingsRequest
import io.github.mr3zee.artlibrary.api.library.RestoreShelfRequest
import io.github.mr3zee.artlibrary.api.library.SetFormatRequest
import io.github.mr3zee.artlibrary.api.library.SetStatusRequest
import io.github.mr3zee.artlibrary.api.library.UpdateReadRequest
import io.github.mr3zee.artlibrary.api.records.toDomain
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.Record
import io.github.mr3zee.artlibrary.catalog.v1.RecordService
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.RgbColor
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.validateCustomStatusName
import io.github.mr3zee.artlibrary.domain.validateShelfName
import io.github.mr3zee.artlibrary.domain.wingOf
import io.github.mr3zee.artlibrary.gateway.AnswerLimits
import io.github.mr3zee.artlibrary.gateway.ApiException
import io.github.mr3zee.artlibrary.gateway.auth.accountId
import io.github.mr3zee.artlibrary.gateway.badRequest
import io.github.mr3zee.artlibrary.gateway.books.toApi
import io.github.mr3zee.artlibrary.gateway.defaultMessage
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.github.mr3zee.artlibrary.gateway.notFound
import io.github.mr3zee.artlibrary.gateway.orBadRequest
import io.github.mr3zee.artlibrary.gateway.receiveJson
import io.github.mr3zee.artlibrary.gateway.records.toApi
import io.github.mr3zee.artlibrary.gateway.respondLibrary
import io.github.mr3zee.artlibrary.library.v1.CreateCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.CrossOutExperienceRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteCutStatusRequest
import io.github.mr3zee.artlibrary.library.v1.ListWingsRequest
import io.github.mr3zee.artlibrary.library.v1.OpenWingRequest
import io.github.mr3zee.artlibrary.library.v1.ReorderWingsRequest as ProtoReorderWingsRequest
import io.github.mr3zee.artlibrary.library.v1.RestoreLineRequest
import io.github.mr3zee.artlibrary.library.v1.RubOutLineRequest
import io.github.mr3zee.artlibrary.library.v1.GetLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.RemoveItemRequest
import io.github.mr3zee.artlibrary.library.v1.RestoreCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.RestoreShelfOrderRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.ApplicationCall
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.RoutingContext
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import io.ktor.server.util.getOrFail
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.rpc.grpc.GrpcStatusCode
import org.slf4j.LoggerFactory
import io.github.mr3zee.artlibrary.library.v1.AddItemRequest as ProtoAddItemRequest
import io.github.mr3zee.artlibrary.library.v1.CreateShelfRequest as ProtoCreateShelfRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteCustomStatusRequest as ProtoDeleteCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteOldShelfRequest as ProtoDeleteOldShelfRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteShelfRequest as ProtoDeleteShelfRequest
import io.github.mr3zee.artlibrary.library.v1.EmptyCrateRequest as ProtoEmptyCrateRequest
import io.github.mr3zee.artlibrary.library.v1.LibraryChange as ProtoLibraryChange
import io.github.mr3zee.artlibrary.library.v1.MoveItemRequest as ProtoMoveItemRequest
import io.github.mr3zee.artlibrary.library.v1.MoveShelfRequest as ProtoMoveShelfRequest
import io.github.mr3zee.artlibrary.library.v1.PutInCrateRequest as ProtoPutInCrateRequest
import io.github.mr3zee.artlibrary.library.v1.RenameShelfRequest as ProtoRenameShelfRequest
import io.github.mr3zee.artlibrary.library.v1.ReorderShelfRequest as ProtoReorderShelfRequest
import io.github.mr3zee.artlibrary.library.v1.RestoreShelfRequest as ProtoRestoreShelfRequest
import io.github.mr3zee.artlibrary.library.v1.SetFormatRequest as ProtoSetFormatRequest
import io.github.mr3zee.artlibrary.library.v1.SetStatusRequest as ProtoSetStatusRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateExperienceRequest
import io.github.mr3zee.artlibrary.library.v1.presence

private val log = LoggerFactory.getLogger("io.github.mr3zee.artlibrary.gateway.library")

/** The maximum number of IDs in one call of `GetEditions` or `GetRecords`. */
private const val MAX_RECORDS = 500

internal fun Route.libraryRoutes(library: LibraryService, catalog: CatalogService, records: RecordService, answers: AnswerLimits) {
    route("/library") {
        get {
            val wing = call.wing()
            call.respondLibrary(answers, tagged = true) { readOwnLibrary(library, catalog, records, call.accountId, wing).library }
        }
        wingRoutes(library)
        itemRoutes(library, catalog, records)
        crateRoutes(library)
        deliveryRoutes(library, catalog, records)
        readRoutes(library)
        crossedOutRoutes(library)
        shelfRoutes(library)
        oldShelfRoutes(library)
        statusRoutes(library)
        cutStatusRoutes(library)
    }
}

/**
 * The wing of a call that has no ID of an entity. An unknown name gives the same answer as a wing that the instance doesn't have and as one that the
 * account didn't open: 404 with the default text.
 */
internal fun ApplicationCall.wing(): Wing {
    val name = request.queryParameters["wing"]
    return Wing.entries.find { it.name == name } ?: notFound()
}

private fun Route.wingRoutes(library: LibraryService) = route("/wings") {
    get {
        val response = grpcCall { library.listWings(ListWingsRequest { accountId = call.accountId }) }
        call.respond(wings(response.wings, response.openableWings))
    }
    put {
        val order = call.receiveJson<ReorderWingsRequest>().wings.map { it.toProto() }
        val response = grpcCall(mapOf(GrpcStatusCode.FAILED_PRECONDITION to ApiErrorCode.WINGS_CHANGED)) {
            library.reorderWings(
                ProtoReorderWingsRequest {
                    accountId = call.accountId
                    wings = order
                },
            )
        }
        call.respond(wings(response.wings, response.openableWings))
    }
    put("/{wing}") {
        val opened = Wing.entries.find { it.name == id("wing") } ?: notFound()
        val response = grpcCall {
            library.openWing(
                OpenWingRequest {
                    accountId = call.accountId
                    wing = opened.toProto()
                },
            )
        }
        call.respond(wings(response.wings, response.openableWings))
    }
}

/**
 * @property recordIds the records of all items and of the deliveries, also the ones that the catalog doesn't have
 * @property records the records of the films, the series, and the games as the catalog has them
 */
internal class OwnLibrary(val library: Library, val recordIds: List<String>, val records: List<Record>)

/** @param account the account of the session */
internal suspend fun readOwnLibrary(
    library: LibraryService, catalog: CatalogService, records: RecordService, account: String, room: Wing,
): OwnLibrary {
    val response = grpcCall {
        library.getLibrary(
            GetLibraryRequest {
                accountId = account
                wing = room.toProto()
            },
        )
    }
    val waitingIds = response.deliveries.flatMap { it.lines }.filter { it.presence.hasRecordId }.map { it.recordId }
    val recordIds = ((response.items + response.crate.items.map { it.item }).map { it.recordId } + waitingIds).distinct()
    val editions = if (room == Wing.BOOKS) catalog.editions(recordIds) else emptyList()
    val media = if (room == Wing.BOOKS) emptyList() else records.records(recordIds)
    val missing = recordIds - editions.mapTo(mutableSetOf()) { it.id } - media.mapTo(mutableSetOf()) { it.id }
    if (missing.isNotEmpty()) {
        log.error("The catalog doesn't have {} records of a library", missing.size)
        log.debug("The catalog doesn't have the records {}", missing)
    }
    // The services return the items and the records in no specific order. The same library must give the same JSON, and so the same tag.
    val own = Library(
        wing = room,
        shelves = response.shelves.map { it.toApi() },
        cart = response.cart.itemIds,
        cartTrays = response.cart.trays,
        items = response.items.sortedBy { it.id }.map { it.toApi() },
        customStatuses = response.customStatuses.statuses.map { it.toApi() },
        editions = editions.sortedBy { it.id },
        revision = response.revision,
        // Empty in the response of an older library service.
        accountId = response.accountId.ifEmpty { null },
        crate = response.crate.toApi(),
        oldShelves = response.oldShelves.toApi(),
        cutStatuses = response.cutStatuses.toApi(),
        records = media.map { it.toApi() }.sortedBy { it.id },
        deliveries = response.deliveries.map { it.toApi() },
    )
    return OwnLibrary(own, recordIds, media)
}

/** The lying item that the pose names isn't beside the target any more. */
private val stackChanged = mapOf(GrpcStatusCode.ABORTED to ApiErrorCode.SHELF_CHANGED)

private fun Route.itemRoutes(library: LibraryService, catalog: CatalogService, records: RecordService) {
    post("/items") {
        val wing = call.wing()
        val request = call.receiveJson<AddItemRequest>()
        val validTarget = request.target.toProto()
        val validEdition = request.edition?.toProto()
        // The library can't check the record.
        val edition = if (wing != Wing.BOOKS) null else catalog.editions(listOf(request.recordId)).singleOrNull() ?: throw ApiException(
            HttpStatusCode.NotFound,
            ApiErrorCode.EDITION_NOT_FOUND,
            defaultMessage(ApiErrorCode.EDITION_NOT_FOUND),
        )
        val record = if (wing == Wing.BOOKS) null else records.records(listOf(request.recordId)).singleOrNull()?.toApi() ?: notFound()
        val itemKind = record?.details?.toDomain()?.kind ?: ItemKind.BOOK
        if (wingOf(itemKind) != wing) notFound()
        val response = grpcCall(mapOf(GrpcStatusCode.ALREADY_EXISTS to ApiErrorCode.ALREADY_IN_LIBRARY) + stackChanged) {
            library.addItem(
                ProtoAddItemRequest {
                    accountId = call.accountId
                    kind = itemKind.toLibraryProto()
                    recordId = request.recordId
                    target = validTarget
                    validEdition?.let { this.edition = it }
                },
            )
        }
        val change = response.change.toApi().copy(editions = listOfNotNull(edition), records = listOfNotNull(record))
        call.respond(HttpStatusCode.Created, AddItemResponse(response.itemId, change))
    }
    route("/items/{itemId}") {
        delete {
            respondChange(mapOf(GrpcStatusCode.FAILED_PRECONDITION to ApiErrorCode.ITEM_NOT_NEW)) {
                library.removeItem(
                    RemoveItemRequest {
                        accountId = call.accountId
                        itemId = id("itemId")
                    },
                ).change
            }
        }
        put("/place") {
            val request = call.receiveJson<MoveItemRequest>()
            val validTarget = request.target.toProto()
            respondChange(mapOf(GrpcStatusCode.FAILED_PRECONDITION to ApiErrorCode.ITEM_HAS_READS) + stackChanged) {
                library.moveItem(
                    ProtoMoveItemRequest {
                        accountId = call.accountId
                        itemId = id("itemId")
                        target = validTarget
                    },
                ).change
            }
        }
        put("/status") {
            val newStatus = call.receiveJson<SetStatusRequest>().status.toProto()
            respondChange(notInLibrary) {
                library.setStatus(
                    ProtoSetStatusRequest {
                        accountId = call.accountId
                        itemId = id("itemId")
                        status = newStatus
                    },
                ).change
            }
        }
        put("/format") {
            val newFormat = call.receiveJson<SetFormatRequest>().format?.toProto()
            respondChange(notInLibrary) {
                library.setFormat(
                    ProtoSetFormatRequest {
                        accountId = call.accountId
                        itemId = id("itemId")
                        newFormat?.let { format = it }
                    },
                ).change
            }
        }
        cardRoutes(library)
    }
}

private fun Route.crateRoutes(library: LibraryService) = route("/crate") {
    val changed = mapOf(GrpcStatusCode.FAILED_PRECONDITION to ApiErrorCode.CRATE_CHANGED)
    post("/items") {
        val request = call.receiveJson<PutInCrateRequest>()
        respondChange(changed + (GrpcStatusCode.RESOURCE_EXHAUSTED to ApiErrorCode.CRATE_FULL)) {
            library.putInCrate(
                ProtoPutInCrateRequest {
                    accountId = call.accountId
                    itemId = request.itemId
                    expectedCrateIds = request.expectedCrateIds
                },
            ).change
        }
    }
    post("/empty") {
        val fallenIds = call.receiveJson<EmptyCrateRequest>().itemIds
        if (fallenIds.isEmpty()) badRequest("Select the books that leave the crate.")
        respondChange(changed) {
            library.emptyCrate(
                ProtoEmptyCrateRequest {
                    accountId = call.accountId
                    itemIds = fallenIds
                },
            ).change
        }
    }
}

/** For an item on the cart or in the crate. */
internal val notInLibrary = mapOf(GrpcStatusCode.FAILED_PRECONDITION to ApiErrorCode.ITEM_NOT_IN_LIBRARY)

/** For a call that needs one more crossed-out line. */
internal val noSpaceOnCard = mapOf(GrpcStatusCode.RESOURCE_EXHAUSTED to ApiErrorCode.CROSSED_OUT_LIMIT)

private fun Route.readRoutes(library: LibraryService) = route("/reads/{readId}") {
    put {
        val request = call.receiveJson<UpdateReadRequest>()
        val validContent = request.content.toProto()
        respondChange(notInLibrary + noSpaceOnCard) {
            library.updateExperience(
                UpdateExperienceRequest {
                    accountId = call.accountId
                    experienceId = id("readId")
                    content = validContent
                    shown = request.shown.toUncheckedProto()
                },
            ).change
        }
    }
    post("/cross-out") {
        respondChange(notInLibrary + noSpaceOnCard) {
            library.crossOutExperience(
                CrossOutExperienceRequest {
                    accountId = call.accountId
                    experienceId = id("readId")
                },
            ).change
        }
    }
}

private fun Route.crossedOutRoutes(library: LibraryService) = route("/crossed-out/{lineId}") {
    post("/restore") {
        respondChange(notInLibrary) {
            library.restoreLine(
                RestoreLineRequest {
                    accountId = call.accountId
                    lineId = id("lineId")
                },
            ).change
        }
    }
    delete {
        respondChange(notInLibrary) {
            library.rubOutLine(
                RubOutLineRequest {
                    accountId = call.accountId
                    lineId = id("lineId")
                },
            ).change
        }
    }
}

private fun Route.shelfRoutes(library: LibraryService) = route("/shelves") {
    post {
        val ownWing = call.wing()
        val request = call.receiveJson<CreateShelfRequest>()
        val validIndex = validPosition(request.index)
        val validName = validateShelfName(request.name).orBadRequest()
        val response = grpcCall {
            library.createShelf(
                ProtoCreateShelfRequest {
                    accountId = call.accountId
                    wing = ownWing.toProto()
                    name = validName
                    index = validIndex
                },
            )
        }
        call.respond(HttpStatusCode.Created, CreateShelfResponse(response.shelfId, response.change.toApi()))
    }
    route("/{shelfId}") {
        put("/name") {
            val validName = validateShelfName(call.receiveJson<RenameShelfRequest>().name).orBadRequest()
            respondChange {
                library.renameShelf(
                    ProtoRenameShelfRequest {
                        accountId = call.accountId
                        shelfId = id("shelfId")
                        name = validName
                    },
                ).change
            }
        }
        put("/index") {
            val validIndex = validPosition(call.receiveJson<MoveShelfRequest>().index)
            respondChange {
                library.moveShelf(
                    ProtoMoveShelfRequest {
                        accountId = call.accountId
                        shelfId = id("shelfId")
                        index = validIndex
                    },
                ).change
            }
        }
        put("/items") {
            val newOrder = call.receiveJson<ReorderShelfRequest>().itemIds
            respondChange(mapOf(GrpcStatusCode.FAILED_PRECONDITION to ApiErrorCode.SHELF_CHANGED)) {
                library.reorderShelf(
                    ProtoReorderShelfRequest {
                        accountId = call.accountId
                        shelfId = id("shelfId")
                        itemIds = newOrder
                    },
                ).change
            }
        }
        post("/restore-order") {
            respondChange(mapOf(GrpcStatusCode.FAILED_PRECONDITION to ApiErrorCode.SHELF_CHANGED)) {
                library.restoreShelfOrder(
                    RestoreShelfOrderRequest {
                        accountId = call.accountId
                        shelfId = id("shelfId")
                    },
                ).change
            }
        }
        post("/remove") {
            val request = call.receiveJson<DeleteShelfRequest>()
            val moveTo = optionalText(request.moveItemsTo)
            val codes = oldShelvesChanged + mapOf(
                GrpcStatusCode.FAILED_PRECONDITION to ApiErrorCode.SHELF_NOT_DELETABLE,
                GrpcStatusCode.RESOURCE_EXHAUSTED to ApiErrorCode.OLD_SHELF_LIMIT,
            )
            respondChange(codes) {
                library.deleteShelf(
                    ProtoDeleteShelfRequest {
                        accountId = call.accountId
                        shelfId = id("shelfId")
                        moveTo?.let { moveItemsToShelfId = it }
                        expectedOldShelfIds = request.expectedOldShelfIds
                    },
                ).change
            }
        }
    }
}

private val oldShelvesChanged = mapOf(GrpcStatusCode.ABORTED to ApiErrorCode.OLD_SHELVES_CHANGED)

private fun Route.oldShelfRoutes(library: LibraryService) = route("/old-shelves/{oldShelfId}") {
    post("/restore") {
        val request = call.receiveJson<RestoreShelfRequest>()
        val validIndex = request.index?.let(::validPosition)
        respondChange(oldShelvesChanged) {
            library.restoreShelf(
                ProtoRestoreShelfRequest {
                    accountId = call.accountId
                    oldShelfId = id("oldShelfId")
                    validIndex?.let { index = it }
                    expectedOldShelfIds = request.expectedOldShelfIds
                },
            ).change
        }
    }
    post("/discard") {
        val seen = call.receiveJson<DeleteOldShelfRequest>().expectedOldShelfIds
        respondChange(oldShelvesChanged) {
            library.deleteOldShelf(
                ProtoDeleteOldShelfRequest {
                    accountId = call.accountId
                    oldShelfId = id("oldShelfId")
                    expectedOldShelfIds = seen
                },
            ).change
        }
    }
}

private fun Route.statusRoutes(library: LibraryService) = route("/statuses") {
    post {
        val ownWing = call.wing()
        val (validName, validColor) = call.receiveJson<CustomStatusRequest>().valid()
        val response = grpcCall(mapOf(GrpcStatusCode.RESOURCE_EXHAUSTED to ApiErrorCode.CUSTOM_STATUS_LIMIT)) {
            library.createCustomStatus(
                CreateCustomStatusRequest {
                    accountId = call.accountId
                    wing = ownWing.toProto()
                    name = validName
                    color = validColor
                },
            )
        }
        call.respond(HttpStatusCode.Created, CreateCustomStatusResponse(response.statusId, response.change.toApi()))
    }
    route("/{statusId}") {
        put {
            val (validName, validColor) = call.receiveJson<CustomStatusRequest>().valid()
            respondChange {
                library.updateCustomStatus(
                    UpdateCustomStatusRequest {
                        accountId = call.accountId
                        statusId = id("statusId")
                        name = validName
                        color = validColor
                    },
                ).change
            }
        }
        post("/cut") {
            val request = call.receiveJson<DeleteCustomStatusRequest>()
            respondChange(cutStatusesChanged + (GrpcStatusCode.RESOURCE_EXHAUSTED to ApiErrorCode.CUT_STATUS_LIMIT)) {
                library.deleteCustomStatus(
                    ProtoDeleteCustomStatusRequest {
                        accountId = call.accountId
                        statusId = id("statusId")
                        replacement = request.replacement.toProto()
                        expectedCutStatusIds = request.expectedCutStatusIds
                    },
                ).change
            }
        }
    }
}

private val cutStatusesChanged = mapOf(GrpcStatusCode.ABORTED to ApiErrorCode.CUT_STATUSES_CHANGED)

private fun Route.cutStatusRoutes(library: LibraryService) = route("/cut-statuses/{cutStatusId}") {
    post("/restore") {
        val seen = call.receiveJson<CutStatusRequest>().expectedCutStatusIds
        respondChange(cutStatusesChanged + (GrpcStatusCode.RESOURCE_EXHAUSTED to ApiErrorCode.CUSTOM_STATUS_LIMIT)) {
            library.restoreCustomStatus(
                RestoreCustomStatusRequest {
                    accountId = call.accountId
                    cutStatusId = id("cutStatusId")
                    expectedCutStatusIds = seen
                },
            ).change
        }
    }
    post("/discard") {
        val seen = call.receiveJson<CutStatusRequest>().expectedCutStatusIds
        respondChange(cutStatusesChanged) {
            library.deleteCutStatus(
                DeleteCutStatusRequest {
                    accountId = call.accountId
                    cutStatusId = id("cutStatusId")
                    expectedCutStatusIds = seen
                },
            ).change
        }
    }
}

internal fun RoutingContext.id(name: String): String = call.parameters.getOrFail(name)

internal suspend fun RoutingContext.respondChange(
    codes: Map<GrpcStatusCode, ApiErrorCode> = emptyMap(),
    change: suspend () -> ProtoLibraryChange,
) = call.respond(grpcCall(codes) { change() }.toApi())

private fun CustomStatusRequest.valid() = CustomStatusRequest(
    name = validateCustomStatusName(name).orBadRequest(),
    color = RgbColor.parse(color).orBadRequest().toString(),
)

/** Returns the editions that the catalog has. */
internal suspend fun CatalogService.editions(editionIds: List<String>): List<BookEdition> = coroutineScope {
    val responses = editionIds.chunked(MAX_RECORDS)
        .map { chunk -> async { grpcCall { getEditions(GetEditionsRequest { ids = chunk }) } } }
        .awaitAll()
    responses.flatMap { response -> response.editions.map { it.toApi() } }
}

/** Returns the records that the catalog has. */
internal suspend fun RecordService.records(recordIds: List<String>): List<Record> = coroutineScope {
    val responses = recordIds.chunked(MAX_RECORDS)
        .map { chunk -> async { grpcCall { getRecords(GetRecordsRequest { ids = chunk }) } } }
        .awaitAll()
    responses.flatMap { response -> response.records }
}
