package io.github.mr3zee.artlibrary.gateway.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.library.AddItemRequest
import io.github.mr3zee.artlibrary.api.library.AddItemResponse
import io.github.mr3zee.artlibrary.api.library.AddReadResponse
import io.github.mr3zee.artlibrary.api.library.CreateCustomStatusResponse
import io.github.mr3zee.artlibrary.api.library.CreateShelfRequest
import io.github.mr3zee.artlibrary.api.library.CreateShelfResponse
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.EmptyCrateRequest
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.MoveItemRequest
import io.github.mr3zee.artlibrary.api.library.MoveShelfRequest
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.PutInCrateRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.RenameShelfRequest
import io.github.mr3zee.artlibrary.api.library.ReorderShelfRequest
import io.github.mr3zee.artlibrary.api.library.SetFormatRequest
import io.github.mr3zee.artlibrary.api.library.SetStatusRequest
import io.github.mr3zee.artlibrary.api.library.UpdateReadRequest
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.RgbColor
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.validateCustomStatusName
import io.github.mr3zee.artlibrary.domain.validateShelfName
import io.github.mr3zee.artlibrary.gateway.AnswerLimits
import io.github.mr3zee.artlibrary.gateway.ApiException
import io.github.mr3zee.artlibrary.gateway.auth.accountId
import io.github.mr3zee.artlibrary.gateway.badRequest
import io.github.mr3zee.artlibrary.gateway.books.toApi
import io.github.mr3zee.artlibrary.gateway.defaultMessage
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.github.mr3zee.artlibrary.gateway.orBadRequest
import io.github.mr3zee.artlibrary.gateway.receiveJson
import io.github.mr3zee.artlibrary.gateway.respondLibrary
import io.github.mr3zee.artlibrary.library.v1.AddReadRequest
import io.github.mr3zee.artlibrary.library.v1.CreateCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.CrossOutReadRequest
import io.github.mr3zee.artlibrary.library.v1.RestoreLineRequest
import io.github.mr3zee.artlibrary.library.v1.RubOutLineRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteShelfRequest
import io.github.mr3zee.artlibrary.library.v1.GetLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.RemoveItemRequest
import io.github.mr3zee.artlibrary.library.v1.SetOpinionRequest
import io.github.mr3zee.artlibrary.library.v1.SetPrivateNotesRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.http.HttpStatusCode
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
import io.github.mr3zee.artlibrary.library.v1.EmptyCrateRequest as ProtoEmptyCrateRequest
import io.github.mr3zee.artlibrary.library.v1.LibraryChange as ProtoLibraryChange
import io.github.mr3zee.artlibrary.library.v1.MoveItemRequest as ProtoMoveItemRequest
import io.github.mr3zee.artlibrary.library.v1.MoveShelfRequest as ProtoMoveShelfRequest
import io.github.mr3zee.artlibrary.library.v1.PutInCrateRequest as ProtoPutInCrateRequest
import io.github.mr3zee.artlibrary.library.v1.RenameShelfRequest as ProtoRenameShelfRequest
import io.github.mr3zee.artlibrary.library.v1.ReorderShelfRequest as ProtoReorderShelfRequest
import io.github.mr3zee.artlibrary.library.v1.SetFormatRequest as ProtoSetFormatRequest
import io.github.mr3zee.artlibrary.library.v1.SetStatusRequest as ProtoSetStatusRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateReadRequest as ProtoUpdateReadRequest

private val log = LoggerFactory.getLogger("io.github.mr3zee.artlibrary.gateway.library")

/** The maximum number of IDs in one call of `GetEditions`. */
private const val MAX_EDITIONS = 500

internal fun Route.libraryRoutes(library: LibraryService, catalog: CatalogService, answers: AnswerLimits) {
    route("/library") {
        get {
            call.respondLibrary(answers, tagged = true) { readLibrary(library, catalog, call.accountId) }
        }
        itemRoutes(library, catalog)
        crateRoutes(library)
        readRoutes(library)
        crossedOutRoutes(library)
        shelfRoutes(library)
        statusRoutes(library)
    }
}

private suspend fun readLibrary(library: LibraryService, catalog: CatalogService, account: String): Library {
    val response = grpcCall { library.getLibrary(GetLibraryRequest { accountId = account }) }
    val editionIds = (response.items + response.crate.items.map { it.item }).map { it.editionId }.distinct()
    val editions = catalog.editions(editionIds)
    if (editions.size < editionIds.size) {
        log.error("The catalog doesn't have {} editions of a library", editionIds.size - editions.size)
        log.debug("The catalog doesn't have the editions {}", editionIds - editions.map { it.id }.toSet())
    }
    // The services return the items and the editions in no specific order. The same library must give the same JSON, and so the same tag.
    return Library(
        shelves = response.shelves.map { it.toApi() },
        cart = response.cart.itemIds,
        items = response.items.sortedBy { it.id }.map { it.toApi() },
        customStatuses = response.customStatuses.statuses.map { it.toApi() },
        editions = editions.sortedBy { it.id },
        revision = response.revision,
        // Empty in the response of an older library service.
        accountId = response.accountId.ifEmpty { null },
        crate = response.crate.toApi(),
    )
}

private fun Route.itemRoutes(library: LibraryService, catalog: CatalogService) {
    post("/items") {
        val request = call.receiveJson<AddItemRequest>()
        val validTarget = request.target.toProto()
        // The library can't check the edition.
        val edition = catalog.editions(listOf(request.editionId)).singleOrNull() ?: throw ApiException(
            HttpStatusCode.NotFound,
            ApiErrorCode.EDITION_NOT_FOUND,
            defaultMessage(ApiErrorCode.EDITION_NOT_FOUND),
        )
        val response = grpcCall(mapOf(GrpcStatusCode.ALREADY_EXISTS to ApiErrorCode.ALREADY_IN_LIBRARY)) {
            library.addItem(
                ProtoAddItemRequest {
                    accountId = call.accountId
                    editionId = edition.id
                    target = validTarget
                },
            )
        }
        val change = response.change.toApi().copy(editions = listOf(edition))
        call.respond(HttpStatusCode.Created, AddItemResponse(response.itemId, change))
    }
    route("/items/{itemId}") {
        delete {
            respondChange(notInLibrary) {
                library.removeItem(
                    RemoveItemRequest {
                        accountId = call.accountId
                        itemId = id("itemId")
                    },
                ).change
            }
        }
        put("/place") {
            val validTarget = call.receiveJson<MoveItemRequest>().target.toProto()
            respondChange(mapOf(GrpcStatusCode.FAILED_PRECONDITION to ApiErrorCode.ITEM_HAS_READS)) {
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
        put("/opinion") {
            val request = call.receiveJson<OpinionRequest>()
            val validOpinion = request.toProto()
            respondChange(notInLibrary + noSpaceOnCard) {
                library.setOpinion(
                    SetOpinionRequest {
                        accountId = call.accountId
                        itemId = id("itemId")
                        opinion = validOpinion
                        request.shown?.let { shown = it.toProto() }
                    },
                ).change
            }
        }
        put("/private-notes") {
            val request = call.receiveJson<PrivateNotesRequest>()
            val validText = request.toProto()
            respondChange(notInLibrary + noSpaceOnCard) {
                library.setPrivateNotes(
                    SetPrivateNotesRequest {
                        accountId = call.accountId
                        itemId = id("itemId")
                        validText?.let { privateNotes = it }
                        request.shown?.let { shown = it }
                    },
                ).change
            }
        }
        post("/reads") {
            val validContent = call.receiveJson<ReadRequest>().toProto()
            val response = grpcCall(notInLibrary) {
                library.addRead(
                    AddReadRequest {
                        accountId = call.accountId
                        itemId = id("itemId")
                        content = validContent
                    },
                )
            }
            call.respond(HttpStatusCode.Created, AddReadResponse(response.readId, response.change.toApi()))
        }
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
private val noSpaceOnCard = mapOf(GrpcStatusCode.RESOURCE_EXHAUSTED to ApiErrorCode.CROSSED_OUT_LIMIT)

private fun Route.readRoutes(library: LibraryService) = route("/reads/{readId}") {
    put {
        val request = call.receiveJson<UpdateReadRequest>()
        val validContent = request.content.toProto()
        respondChange(notInLibrary + noSpaceOnCard) {
            library.updateRead(
                ProtoUpdateReadRequest {
                    accountId = call.accountId
                    readId = id("readId")
                    content = validContent
                    shown = request.shown.toUncheckedProto()
                },
            ).change
        }
    }
    post("/cross-out") {
        respondChange(notInLibrary + noSpaceOnCard) {
            library.crossOutRead(
                CrossOutReadRequest {
                    accountId = call.accountId
                    readId = id("readId")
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
        val request = call.receiveJson<CreateShelfRequest>()
        val validIndex = validPosition(request.index)
        val validName = validateShelfName(request.name).orBadRequest()
        val response = grpcCall {
            library.createShelf(
                ProtoCreateShelfRequest {
                    accountId = call.accountId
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
        delete {
            val moveTo = optionalText(call.request.queryParameters["moveItemsTo"])
            respondChange(mapOf(GrpcStatusCode.FAILED_PRECONDITION to ApiErrorCode.SHELF_NOT_DELETABLE)) {
                library.deleteShelf(
                    DeleteShelfRequest {
                        accountId = call.accountId
                        shelfId = id("shelfId")
                        moveTo?.let { moveItemsToShelfId = it }
                    },
                ).change
            }
        }
    }
}

private fun Route.statusRoutes(library: LibraryService) = route("/statuses") {
    post {
        val (validName, validColor) = call.receiveJson<CustomStatusRequest>().valid()
        val response = grpcCall(mapOf(GrpcStatusCode.RESOURCE_EXHAUSTED to ApiErrorCode.CUSTOM_STATUS_LIMIT)) {
            library.createCustomStatus(
                CreateCustomStatusRequest {
                    accountId = call.accountId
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
        delete {
            val text = call.request.queryParameters["replacement"]
            val newStatus = BuiltInStatus.entries.find { it.name == text }
                ?: badRequest("Select a status that replaces the deleted one.")
            respondChange {
                library.deleteCustomStatus(
                    DeleteCustomStatusRequest {
                        accountId = call.accountId
                        statusId = id("statusId")
                        replacement = newStatus.toProto()
                    },
                ).change
            }
        }
    }
}

private fun RoutingContext.id(name: String): String = call.parameters.getOrFail(name)

private suspend fun RoutingContext.respondChange(
    codes: Map<GrpcStatusCode, ApiErrorCode> = emptyMap(),
    change: suspend () -> ProtoLibraryChange,
) = call.respond(grpcCall(codes) { change() }.toApi())

private fun CustomStatusRequest.valid() = CustomStatusRequest(
    name = validateCustomStatusName(name).orBadRequest(),
    color = RgbColor.parse(color).orBadRequest().toString(),
)

/** Returns the editions that the catalog has. */
private suspend fun CatalogService.editions(editionIds: List<String>): List<BookEdition> = coroutineScope {
    val responses = editionIds.chunked(MAX_EDITIONS)
        .map { chunk -> async { grpcCall { getEditions(GetEditionsRequest { ids = chunk }) } } }
        .awaitAll()
    responses.flatMap { response -> response.editions.map { it.toApi() } }
}
