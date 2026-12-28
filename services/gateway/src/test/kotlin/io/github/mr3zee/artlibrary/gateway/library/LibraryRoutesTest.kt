package io.github.mr3zee.artlibrary.gateway.library

import com.google.protobuf.kotlin.toTimestamp
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.library.AddItemResponse
import io.github.mr3zee.artlibrary.api.library.AddReadResponse
import io.github.mr3zee.artlibrary.api.library.CratedBook
import io.github.mr3zee.artlibrary.api.library.CreateCustomStatusResponse
import io.github.mr3zee.artlibrary.api.library.CreateShelfResponse
import io.github.mr3zee.artlibrary.api.library.CrossedOutKind as ApiCrossedOutKind
import io.github.mr3zee.artlibrary.api.library.CrossedOutLine as ApiCrossedOutLine
import io.github.mr3zee.artlibrary.api.library.CustomStatus as ApiCustomStatus
import io.github.mr3zee.artlibrary.api.library.Delivery as ApiDelivery
import io.github.mr3zee.artlibrary.api.library.DeliveryLine as ApiDeliveryLine
import io.github.mr3zee.artlibrary.api.library.DeliveryLineState as ApiDeliveryLineState
import io.github.mr3zee.artlibrary.api.library.DeliverySource
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange as ApiLibraryChange
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion as ApiOpinion
import io.github.mr3zee.artlibrary.api.library.Shelf as ApiShelf
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.TakeFromDeliveryResponse
import io.github.mr3zee.artlibrary.api.library.Wings
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.EditionSource
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsResponse
import io.github.mr3zee.artlibrary.catalog.v1.GetRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetRecordsResponse
import io.github.mr3zee.artlibrary.catalog.v1.Record
import io.github.mr3zee.artlibrary.catalog.v1.RecordService
import io.github.mr3zee.artlibrary.catalog.v1.Series
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.domain.BookFormat as ApiBookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus as ApiBuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemKind as DomainItemKind
import io.github.mr3zee.artlibrary.domain.Wing as DomainWing
import io.github.mr3zee.artlibrary.gateway.ACCOUNT_ID
import io.github.mr3zee.artlibrary.gateway.FakeSessions
import io.github.mr3zee.artlibrary.gateway.TimeLimits
import io.github.mr3zee.artlibrary.gateway.assertError
import io.github.mr3zee.artlibrary.gateway.assertErrors
import io.github.mr3zee.artlibrary.gateway.json
import io.github.mr3zee.artlibrary.gateway.read
import io.github.mr3zee.artlibrary.gateway.signedIn
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.github.mr3zee.artlibrary.gateway.unused
import io.github.mr3zee.artlibrary.library.v1.AddItemRequest
import io.github.mr3zee.artlibrary.library.v1.AddItemResponse as ProtoAddItemResponse
import io.github.mr3zee.artlibrary.library.v1.AddExperienceRequest
import io.github.mr3zee.artlibrary.library.v1.AddExperienceResponse
import io.github.mr3zee.artlibrary.library.v1.BookFormat
import io.github.mr3zee.artlibrary.library.v1.BringBackDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.BringBackDeliveryResponse
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.Cart
import io.github.mr3zee.artlibrary.library.v1.Crate
import io.github.mr3zee.artlibrary.library.v1.CratedItem
import io.github.mr3zee.artlibrary.library.v1.CreateCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.CreateCustomStatusResponse as ProtoCreateCustomStatusResponse
import io.github.mr3zee.artlibrary.library.v1.CreateDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.CreateDeliveryResponse as ProtoCreateDeliveryResponse
import io.github.mr3zee.artlibrary.library.v1.CreateShelfRequest
import io.github.mr3zee.artlibrary.library.v1.CreateShelfResponse as ProtoCreateShelfResponse
import io.github.mr3zee.artlibrary.library.v1.CrossOutExperienceRequest
import io.github.mr3zee.artlibrary.library.v1.CrossOutExperienceResponse
import io.github.mr3zee.artlibrary.library.v1.CrossedOutKind
import io.github.mr3zee.artlibrary.library.v1.CrossedOutLine
import io.github.mr3zee.artlibrary.library.v1.CustomStatus
import io.github.mr3zee.artlibrary.library.v1.CustomStatuses
import io.github.mr3zee.artlibrary.library.v1.DeleteCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteCustomStatusResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteCutStatusRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteCutStatusResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteOldShelfRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteOldShelfResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteShelfRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteShelfResponse
import io.github.mr3zee.artlibrary.library.v1.Delivery
import io.github.mr3zee.artlibrary.library.v1.DeliveryLine
import io.github.mr3zee.artlibrary.library.v1.DeliveryLineChange
import io.github.mr3zee.artlibrary.library.v1.DeliveryLineResult
import io.github.mr3zee.artlibrary.library.v1.DeliveryLineState
import io.github.mr3zee.artlibrary.library.v1.DeliveryNotAvailable
import io.github.mr3zee.artlibrary.library.v1.DeliveryNotFound
import io.github.mr3zee.artlibrary.library.v1.DeliveryOrder
import io.github.mr3zee.artlibrary.library.v1.DropDeliveryLinesRequest
import io.github.mr3zee.artlibrary.library.v1.DropDeliveryLinesResponse
import io.github.mr3zee.artlibrary.library.v1.EmptyCrateRequest
import io.github.mr3zee.artlibrary.library.v1.EmptyCrateResponse
import io.github.mr3zee.artlibrary.library.v1.GetLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.GetLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.InCrate
import io.github.mr3zee.artlibrary.library.v1.Item
import io.github.mr3zee.artlibrary.library.v1.ItemKind
import io.github.mr3zee.artlibrary.library.v1.ItemStatus
import io.github.mr3zee.artlibrary.library.v1.LibraryChange
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.ListWingsRequest
import io.github.mr3zee.artlibrary.library.v1.ListWingsResponse
import io.github.mr3zee.artlibrary.library.v1.MoveItemRequest
import io.github.mr3zee.artlibrary.library.v1.MoveItemResponse
import io.github.mr3zee.artlibrary.library.v1.MoveShelfRequest
import io.github.mr3zee.artlibrary.library.v1.MoveShelfResponse
import io.github.mr3zee.artlibrary.library.v1.OnCart
import io.github.mr3zee.artlibrary.library.v1.OpenWingRequest
import io.github.mr3zee.artlibrary.library.v1.OpenWingResponse
import io.github.mr3zee.artlibrary.library.v1.OpenedWing
import io.github.mr3zee.artlibrary.library.v1.Opinion
import io.github.mr3zee.artlibrary.library.v1.Place
import io.github.mr3zee.artlibrary.library.v1.PutInCrateRequest
import io.github.mr3zee.artlibrary.library.v1.PutInCrateResponse
import io.github.mr3zee.artlibrary.library.v1.Experience as ProtoExperience
import io.github.mr3zee.artlibrary.library.v1.ExperienceContent
import io.github.mr3zee.artlibrary.library.v1.FinishDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.FinishDeliveryResponse
import io.github.mr3zee.artlibrary.library.v1.PostponeDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.PostponeDeliveryResponse
import io.github.mr3zee.artlibrary.library.v1.RemoveItemRequest
import io.github.mr3zee.artlibrary.library.v1.RemoveItemResponse
import io.github.mr3zee.artlibrary.library.v1.RenameShelfRequest
import io.github.mr3zee.artlibrary.library.v1.RenameShelfResponse
import io.github.mr3zee.artlibrary.library.v1.ReorderShelfRequest
import io.github.mr3zee.artlibrary.library.v1.ReorderShelfResponse
import io.github.mr3zee.artlibrary.library.v1.ReorderWingsRequest
import io.github.mr3zee.artlibrary.library.v1.ReorderWingsResponse
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionRequest
import io.github.mr3zee.artlibrary.library.v1.RestoreCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.RestoreCustomStatusResponse
import io.github.mr3zee.artlibrary.library.v1.RestoreShelfOrderRequest
import io.github.mr3zee.artlibrary.library.v1.RestoreShelfOrderResponse
import io.github.mr3zee.artlibrary.library.v1.RestoreShelfRequest
import io.github.mr3zee.artlibrary.library.v1.RestoreShelfResponse
import io.github.mr3zee.artlibrary.library.v1.RestoreLineRequest
import io.github.mr3zee.artlibrary.library.v1.RestoreLineResponse
import io.github.mr3zee.artlibrary.library.v1.RubOutLineRequest
import io.github.mr3zee.artlibrary.library.v1.RubOutLineResponse
import io.github.mr3zee.artlibrary.library.v1.SetFormatRequest
import io.github.mr3zee.artlibrary.library.v1.SetFormatResponse
import io.github.mr3zee.artlibrary.library.v1.SetOpinionRequest
import io.github.mr3zee.artlibrary.library.v1.SetOpinionResponse
import io.github.mr3zee.artlibrary.library.v1.SetPrivateNotesRequest
import io.github.mr3zee.artlibrary.library.v1.SetPrivateNotesResponse
import io.github.mr3zee.artlibrary.library.v1.SetStatusRequest
import io.github.mr3zee.artlibrary.library.v1.SetStatusResponse
import io.github.mr3zee.artlibrary.library.v1.SettleDeliveryLinesRequest
import io.github.mr3zee.artlibrary.library.v1.SettleDeliveryLinesResponse
import io.github.mr3zee.artlibrary.library.v1.Shelf
import io.github.mr3zee.artlibrary.library.v1.ShelfOrder
import io.github.mr3zee.artlibrary.library.v1.StopDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.StopDeliveryResponse
import io.github.mr3zee.artlibrary.library.v1.TakeFromDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.TakeFromDeliveryResponse as ProtoTakeFromDeliveryResponse
import io.github.mr3zee.artlibrary.library.v1.Target
import io.github.mr3zee.artlibrary.library.v1.UpdateCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateCustomStatusResponse
import io.github.mr3zee.artlibrary.library.v1.UpdateExperienceRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateExperienceResponse
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.client.HttpClient
import io.ktor.client.request.put
import io.ktor.client.request.request
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.OutgoingContent
import io.ktor.utils.io.ByteWriteChannel
import io.ktor.utils.io.writeStringUtf8
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant
import kotlinx.coroutines.delay
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

private val smallChange = LibraryChange {
    wing = Wing.BOOKS
    revision = 5
}

private fun openedWing(opened: Wing) = OpenedWing { wing = opened }

/** Records each request and returns [result]. */
private class FakeLibrary(private val result: LibraryChange = smallChange) : LibraryService by unused() {
    val requests = mutableListOf<Any>()
    var failure: GrpcStatusCode? = null
    var library = GetLibraryResponse {
        cart = Cart {}
        customStatuses = CustomStatuses {}
    }

    private fun record(request: Any): LibraryChange {
        requests += request
        failure?.let { throw it.asException("text") }
        return result
    }

    override suspend fun getLibrary(message: GetLibraryRequest) = record(message).let { library }

    private val opened = listOf(openedWing(Wing.VIDEO), openedWing(Wing.BOOKS))
    private val openable = listOf(Wing.GAMES)

    override suspend fun listWings(message: ListWingsRequest) = record(message).let {
        ListWingsResponse {
            wings = opened
            openableWings = openable
        }
    }

    override suspend fun openWing(message: OpenWingRequest) = record(message).let {
        OpenWingResponse {
            wings = opened
            openableWings = openable
        }
    }

    override suspend fun reorderWings(message: ReorderWingsRequest) = record(message).let {
        ReorderWingsResponse {
            wings = opened
            openableWings = openable
        }
    }

    override suspend fun addItem(message: AddItemRequest) = record(message).let {
        ProtoAddItemResponse {
            itemId = "new"
            change = it
        }
    }

    override suspend fun addExperience(message: AddExperienceRequest) = record(message).let {
        AddExperienceResponse {
            experienceId = "new"
            change = it
        }
    }

    override suspend fun createShelf(message: CreateShelfRequest) = record(message).let {
        ProtoCreateShelfResponse {
            shelfId = "new"
            change = it
        }
    }

    override suspend fun createCustomStatus(message: CreateCustomStatusRequest) = record(message).let {
        ProtoCreateCustomStatusResponse {
            statusId = "new"
            change = it
        }
    }

    override suspend fun moveItem(message: MoveItemRequest) = record(message).let { MoveItemResponse { change = it } }
    override suspend fun putInCrate(message: PutInCrateRequest) = record(message).let { PutInCrateResponse { change = it } }
    override suspend fun emptyCrate(message: EmptyCrateRequest) = record(message).let { EmptyCrateResponse { change = it } }
    override suspend fun removeItem(message: RemoveItemRequest) = record(message).let { RemoveItemResponse { change = it } }
    override suspend fun setStatus(message: SetStatusRequest) = record(message).let { SetStatusResponse { change = it } }
    override suspend fun setFormat(message: SetFormatRequest) = record(message).let { SetFormatResponse { change = it } }
    override suspend fun setOpinion(message: SetOpinionRequest) = record(message).let { SetOpinionResponse { change = it } }
    override suspend fun setPrivateNotes(message: SetPrivateNotesRequest) = record(message).let { SetPrivateNotesResponse { change = it } }
    override suspend fun updateExperience(message: UpdateExperienceRequest) = record(message).let { UpdateExperienceResponse { change = it } }
    override suspend fun crossOutExperience(message: CrossOutExperienceRequest) = record(message).let { CrossOutExperienceResponse { change = it } }
    override suspend fun restoreLine(message: RestoreLineRequest) = record(message).let { RestoreLineResponse { change = it } }
    override suspend fun rubOutLine(message: RubOutLineRequest) = record(message).let { RubOutLineResponse { change = it } }
    override suspend fun renameShelf(message: RenameShelfRequest) = record(message).let { RenameShelfResponse { change = it } }
    override suspend fun moveShelf(message: MoveShelfRequest) = record(message).let { MoveShelfResponse { change = it } }
    override suspend fun reorderShelf(message: ReorderShelfRequest) =
        record(message).let { ReorderShelfResponse { change = it } }

    override suspend fun deleteShelf(message: DeleteShelfRequest) = record(message).let { DeleteShelfResponse { change = it } }
    override suspend fun updateCustomStatus(message: UpdateCustomStatusRequest) =
        record(message).let { UpdateCustomStatusResponse { change = it } }

    override suspend fun deleteCustomStatus(message: DeleteCustomStatusRequest) =
        record(message).let { DeleteCustomStatusResponse { change = it } }

    override suspend fun restoreShelfOrder(message: RestoreShelfOrderRequest) =
        record(message).let { RestoreShelfOrderResponse { change = it } }

    override suspend fun restoreShelf(message: RestoreShelfRequest) = record(message).let { RestoreShelfResponse { change = it } }
    override suspend fun deleteOldShelf(message: DeleteOldShelfRequest) = record(message).let { DeleteOldShelfResponse { change = it } }
    override suspend fun restoreCustomStatus(message: RestoreCustomStatusRequest) =
        record(message).let { RestoreCustomStatusResponse { change = it } }

    override suspend fun deleteCutStatus(message: DeleteCutStatusRequest) = record(message).let { DeleteCutStatusResponse { change = it } }

    override suspend fun createDelivery(message: CreateDeliveryRequest) = record(message).let {
        ProtoCreateDeliveryResponse {
            deliveryId = "new"
            change = it
        }
    }

    override suspend fun takeFromDelivery(message: TakeFromDeliveryRequest) = record(message).let {
        ProtoTakeFromDeliveryResponse {
            skippedLineIds = listOf("m")
            change = it
        }
    }

    override suspend fun settleDeliveryLines(message: SettleDeliveryLinesRequest) = record(message).let { SettleDeliveryLinesResponse { change = it } }
    override suspend fun stopDelivery(message: StopDeliveryRequest) = record(message).let { StopDeliveryResponse { change = it } }
    override suspend fun postponeDelivery(message: PostponeDeliveryRequest) = record(message).let { PostponeDeliveryResponse { change = it } }
    override suspend fun bringBackDelivery(message: BringBackDeliveryRequest) = record(message).let { BringBackDeliveryResponse { change = it } }
    override suspend fun finishDelivery(message: FinishDeliveryRequest) = record(message).let { FinishDeliveryResponse { change = it } }
    override suspend fun dropDeliveryLines(message: DropDeliveryLinesRequest) = record(message).let { DropDeliveryLinesResponse { change = it } }
}

/** Has each edition whose ID doesn't start with `missing`. */
private class FakeCatalog : CatalogService by unused() {
    val requests = CopyOnWriteArrayList<List<String>>()
    var failure: GrpcStatusCode? = null

    override suspend fun getEditions(message: GetEditionsRequest): GetEditionsResponse {
        requests += message.ids
        failure?.let { throw it.asException() }
        val (missing, found) = message.ids.partition { it.startsWith("missing") }
        return GetEditionsResponse {
            editions = found.map { protoEdition(it) }
            missingIds = missing
        }
    }
}

private fun protoEdition(editionId: String) = Edition {
    id = editionId
    title = "T"
    source = EditionSource.MANUAL
    sourceKey = editionId
}

private fun edition(id: String) = BookEdition(id, "T", source = BookSource.MANUAL, sourceKey = id)

private val listDay = Instant.parse("2026-12-28T10:00:00Z")

private val protoDelivery = Delivery {
    id = "d"
    ready = true
    createdAt = listDay.toTimestamp()
    lines = listOf(
        DeliveryLine {
            id = "l"
            text = "1"
            state = DeliveryLineState.NOT_FOUND
        },
        DeliveryLine {
            id = "m"
            text = "2"
            state = DeliveryLineState.TAKEN
            kind = ItemKind.BOOK
            recordId = "waiting"
            itemId = "i"
        },
    )
}

private val apiDelivery = ApiDelivery(
    "d", DeliverySource.LIST, ready = true, listDay,
    listOf(
        ApiDeliveryLine("l", "1", ApiDeliveryLineState.NOT_FOUND),
        ApiDeliveryLine("m", "2", ApiDeliveryLineState.TAKEN, DomainItemKind.BOOK, recordId = "waiting", itemId = "i"),
    ),
)

/** @property request `METHOD path`, with the path after `/api/v1/library` */
private class Change(
    val request: String,
    val body: String?,
    val expected: Any,
    val errors: Map<GrpcStatusCode, Pair<Int, ApiErrorCode>>,
    val created: Boolean = false,
)

private const val GET_BOOKS = "GET ?wing=BOOKS"
private const val ADD_TO_BOOKS = "POST /items?wing=BOOKS"
private const val ADD_ITEM = """{"recordId":"e","target":{"place":{"type":"SHELF","shelfId":"s"},"index":2}}"""

private val notFound = GrpcStatusCode.NOT_FOUND to (404 to ApiErrorCode.NOT_FOUND)
private val fullCard = GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.CROSSED_OUT_LIMIT)

private val deliveryChanged = GrpcStatusCode.ABORTED to (409 to ApiErrorCode.DELIVERY_CHANGED)
private const val TAKE = """{"lineIds":["l"],"target":{"place":{"type":"CART"},"index":0}}"""

private fun conflict(code: ApiErrorCode) = GrpcStatusCode.FAILED_PRECONDITION to (409 to code)

class LibraryRoutesTest {
    private val library = FakeLibrary()
    private val catalog = FakeCatalog()

    private suspend fun HttpClient.send(request: String, body: String? = null): HttpResponse {
        val (method, path) = request.split(' ')
        return request("/api/v1/library$path") {
            this.method = HttpMethod(method)
            signedIn()
            body?.let { json(it) }
        }
    }

    private val changes = listOf(
        Change(
            "POST /items?wing=BOOKS",
            ADD_ITEM,
            AddItemRequest {
                accountId = ACCOUNT_ID
                kind = ItemKind.BOOK
                recordId = "e"
                target = Target {
                    place = Place { kind = Place.Kind.ShelfId("s") }
                    index = 2
                }
            },
            mapOf(notFound, GrpcStatusCode.ALREADY_EXISTS to (409 to ApiErrorCode.ALREADY_IN_LIBRARY)),
            created = true,
        ),
        Change(
            "PUT /items/i%2F1/place",
            """{"target":{"place":{"type":"CART"},"index":0}}""",
            MoveItemRequest {
                accountId = ACCOUNT_ID
                itemId = "i/1"
                target = Target {
                    place = Place { kind = Place.Kind.Cart(OnCart {}) }
                    index = 0
                }
            },
            mapOf(notFound, conflict(ApiErrorCode.ITEM_HAS_READS)),
        ),
        Change(
            "DELETE /items/i",
            null,
            RemoveItemRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
            },
            mapOf(notFound, conflict(ApiErrorCode.ITEM_NOT_NEW)),
        ),
        Change(
            "POST /crate/items",
            """{"itemId":"i","expectedCrateIds":["a","b"]}""",
            PutInCrateRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                expectedCrateIds = listOf("a", "b")
            },
            mapOf(
                notFound,
                conflict(ApiErrorCode.CRATE_CHANGED),
                GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.CRATE_FULL),
            ),
        ),
        Change(
            "POST /crate/empty",
            """{"itemIds":["a","b"]}""",
            EmptyCrateRequest {
                accountId = ACCOUNT_ID
                itemIds = listOf("a", "b")
            },
            mapOf(conflict(ApiErrorCode.CRATE_CHANGED)),
        ),
        Change(
            "PUT /items/i/status",
            """{"status":{"type":"BUILT_IN","status":"POSTPONED"}}""",
            SetStatusRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                status = ItemStatus { kind = ItemStatus.Kind.BuiltIn(BuiltInStatus.POSTPONED) }
            },
            mapOf(notFound, conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY)),
        ),
        Change(
            "PUT /items/i/status",
            """{"status":{"type":"CUSTOM","statusId":"c"}}""",
            SetStatusRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                status = ItemStatus { kind = ItemStatus.Kind.CustomStatusId("c") }
            },
            emptyMap(),
        ),
        Change(
            "PUT /items/i/format",
            """{"format":"EBOOK"}""",
            SetFormatRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                format = BookFormat.EBOOK
            },
            mapOf(notFound, conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY)),
        ),
        Change(
            "PUT /items/i/format",
            """{"format":null}""",
            SetFormatRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
            },
            emptyMap(),
        ),
        Change(
            "PUT /items/i/opinion",
            """{"ratingQuarters":17,"review":" Slow.\n","shown":{"review":"Too slow."}}""",
            SetOpinionRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                opinion = Opinion {
                    ratingQuarters = 17
                    review = "Slow."
                }
                shown = Opinion { review = "Too slow." }
            },
            mapOf(notFound, conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY), fullCard),
        ),
        Change(
            "PUT /items/i/opinion",
            """{"review":" "}""",
            SetOpinionRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                opinion = Opinion {}
            },
            emptyMap(),
        ),
        Change(
            "PUT /items/i/private-notes",
            """{"text":" Lent.\n","shown":"Old"}""",
            SetPrivateNotesRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                privateNotes = "Lent."
                shown = "Old"
            },
            mapOf(notFound, conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY), fullCard),
        ),
        Change(
            "PUT /items/i/private-notes",
            """{"text":null}""",
            SetPrivateNotesRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
            },
            emptyMap(),
        ),
        Change(
            "POST /items/i/reads",
            """{"date":"2015-03","ratingQuarters":35,"review":" Good.\n"}""",
            AddExperienceRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                content = ExperienceContent {
                    date = "2015-03"
                    ratingQuarters = 35
                    review = "Good."
                }
            },
            mapOf(notFound, conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY)),
            created = true,
        ),
        Change(
            "PUT /reads/r",
            """{"content":{"date":"2015","review":" "},"shown":{"date":"2014","ratingQuarters":8,"review":"Old"}}""",
            UpdateExperienceRequest {
                accountId = ACCOUNT_ID
                experienceId = "r"
                content = ExperienceContent { date = "2015" }
                shown = ExperienceContent {
                    date = "2014"
                    ratingQuarters = 8
                    review = "Old"
                }
            },
            mapOf(notFound, conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY), fullCard),
        ),
        Change(
            "PUT /reads/r",
            """{"content":{"date":null,"ratingQuarters":4},"shown":{}}""",
            UpdateExperienceRequest {
                accountId = ACCOUNT_ID
                experienceId = "r"
                content = ExperienceContent { ratingQuarters = 4 }
                shown = ExperienceContent {}
            },
            mapOf(notFound),
        ),
        Change(
            "POST /items/i/reads",
            "{}",
            AddExperienceRequest {
                accountId = ACCOUNT_ID
                itemId = "i"
                content = ExperienceContent {}
            },
            mapOf(notFound, conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY)),
            created = true,
        ),
        Change(
            "POST /reads/r/cross-out",
            null,
            CrossOutExperienceRequest {
                accountId = ACCOUNT_ID
                experienceId = "r"
            },
            mapOf(notFound, conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY), fullCard),
        ),
        Change(
            "POST /crossed-out/l/restore",
            null,
            RestoreLineRequest {
                accountId = ACCOUNT_ID
                lineId = "l"
            },
            mapOf(notFound, conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY)),
        ),
        Change(
            "DELETE /crossed-out/l",
            null,
            RubOutLineRequest {
                accountId = ACCOUNT_ID
                lineId = "l"
            },
            mapOf(notFound, conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY)),
        ),
        Change(
            "POST /shelves?wing=BOOKS",
            """{"name":" Poems ","index":1}""",
            CreateShelfRequest {
                accountId = ACCOUNT_ID
                wing = Wing.BOOKS
                name = "Poems"
                index = 1
            },
            emptyMap(),
            created = true,
        ),
        Change(
            "PUT /shelves/s/name",
            """{"name":" Poems "}""",
            RenameShelfRequest {
                accountId = ACCOUNT_ID
                shelfId = "s"
                name = "Poems"
            },
            mapOf(notFound),
        ),
        Change(
            "PUT /shelves/s/index",
            """{"index":2147483647}""",
            MoveShelfRequest {
                accountId = ACCOUNT_ID
                shelfId = "s"
                index = Int.MAX_VALUE
            },
            mapOf(notFound),
        ),
        Change(
            "PUT /shelves/s/items",
            """{"itemIds":["b","a"]}""",
            ReorderShelfRequest {
                accountId = ACCOUNT_ID
                shelfId = "s"
                itemIds = listOf("b", "a")
            },
            mapOf(notFound, conflict(ApiErrorCode.SHELF_CHANGED)),
        ),
        Change(
            "POST /shelves/s/remove",
            """{"moveItemsTo":"t","expectedOldShelfIds":["a","b"]}""",
            DeleteShelfRequest {
                accountId = ACCOUNT_ID
                shelfId = "s"
                moveItemsToShelfId = "t"
                expectedOldShelfIds = listOf("a", "b")
            },
            mapOf(
                notFound,
                conflict(ApiErrorCode.SHELF_NOT_DELETABLE),
                GrpcStatusCode.ABORTED to (409 to ApiErrorCode.OLD_SHELVES_CHANGED),
                GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.OLD_SHELF_LIMIT),
            ),
        ),
        Change(
            "POST /shelves/s/remove",
            """{"moveItemsTo":" ","expectedOldShelfIds":[]}""",
            DeleteShelfRequest {
                accountId = ACCOUNT_ID
                shelfId = "s"
            },
            emptyMap(),
        ),
        Change(
            "POST /shelves/s/restore-order",
            null,
            RestoreShelfOrderRequest {
                accountId = ACCOUNT_ID
                shelfId = "s"
            },
            mapOf(notFound, conflict(ApiErrorCode.SHELF_CHANGED)),
        ),
        Change(
            "POST /old-shelves/o/restore",
            """{"index":3,"expectedOldShelfIds":["o"]}""",
            RestoreShelfRequest {
                accountId = ACCOUNT_ID
                oldShelfId = "o"
                index = 3
                expectedOldShelfIds = listOf("o")
            },
            mapOf(GrpcStatusCode.ABORTED to (409 to ApiErrorCode.OLD_SHELVES_CHANGED)),
        ),
        Change(
            "POST /old-shelves/o/restore",
            """{"expectedOldShelfIds":["o"]}""",
            RestoreShelfRequest {
                accountId = ACCOUNT_ID
                oldShelfId = "o"
                expectedOldShelfIds = listOf("o")
            },
            emptyMap(),
        ),
        Change(
            "POST /old-shelves/o/discard",
            """{"expectedOldShelfIds":["o"]}""",
            DeleteOldShelfRequest {
                accountId = ACCOUNT_ID
                oldShelfId = "o"
                expectedOldShelfIds = listOf("o")
            },
            mapOf(GrpcStatusCode.ABORTED to (409 to ApiErrorCode.OLD_SHELVES_CHANGED)),
        ),
        Change(
            "POST /statuses?wing=BOOKS",
            """{"name":" Lent ","color":"#AABBCC"}""",
            CreateCustomStatusRequest {
                accountId = ACCOUNT_ID
                wing = Wing.BOOKS
                name = "Lent"
                color = "#aabbcc"
            },
            mapOf(GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.CUSTOM_STATUS_LIMIT)),
            created = true,
        ),
        Change(
            "PUT /statuses/c",
            """{"name":"Lent","color":"#aabbcc"}""",
            UpdateCustomStatusRequest {
                accountId = ACCOUNT_ID
                statusId = "c"
                name = "Lent"
                color = "#aabbcc"
            },
            mapOf(notFound),
        ),
        Change(
            "POST /statuses/c/cut",
            """{"replacement":"DROPPED","expectedCutStatusIds":["a"]}""",
            DeleteCustomStatusRequest {
                accountId = ACCOUNT_ID
                statusId = "c"
                replacement = BuiltInStatus.DROPPED
                expectedCutStatusIds = listOf("a")
            },
            mapOf(
                notFound,
                GrpcStatusCode.ABORTED to (409 to ApiErrorCode.CUT_STATUSES_CHANGED),
                GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.CUT_STATUS_LIMIT),
            ),
        ),
        Change(
            "POST /cut-statuses/c/restore",
            """{"expectedCutStatusIds":["c"]}""",
            RestoreCustomStatusRequest {
                accountId = ACCOUNT_ID
                cutStatusId = "c"
                expectedCutStatusIds = listOf("c")
            },
            mapOf(
                GrpcStatusCode.ABORTED to (409 to ApiErrorCode.CUT_STATUSES_CHANGED),
                GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.CUSTOM_STATUS_LIMIT),
            ),
        ),
        Change(
            "POST /cut-statuses/c/discard",
            """{"expectedCutStatusIds":["c"]}""",
            DeleteCutStatusRequest {
                accountId = ACCOUNT_ID
                cutStatusId = "c"
                expectedCutStatusIds = listOf("c")
            },
            mapOf(GrpcStatusCode.ABORTED to (409 to ApiErrorCode.CUT_STATUSES_CHANGED)),
        ),
        Change(
            "POST /deliveries?wing=BOOKS",
            """{"key":"k","lines":[" 1 ","2"]}""",
            CreateDeliveryRequest {
                accountId = ACCOUNT_ID
                wing = Wing.BOOKS
                key = "k"
                lines = listOf("1", "2")
            },
            mapOf(GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.DELIVERY_FULL)),
            created = true,
        ),
        Change(
            "PUT /deliveries/d/lines",
            """{"lines":[{"lineId":"l","correctedText":" 3 ","result":{"text":"3","state":"NOT_FOUND"}},{"lineId":"m","result":{"text":"2","state":"NOT_AVAILABLE"}}]}""",
            SettleDeliveryLinesRequest {
                accountId = ACCOUNT_ID
                deliveryId = "d"
                changes = listOf(
                    "l" to DeliveryLineChange.Kind.CorrectedText("3"),
                    "l" to result("3", DeliveryLineResult.Outcome.NotFound(DeliveryNotFound {})),
                    "m" to result("2", DeliveryLineResult.Outcome.NotAvailable(DeliveryNotAvailable {})),
                ).map { (line, change) ->
                    DeliveryLineChange {
                        lineId = line
                        kind = change
                    }
                }
            },
            mapOf(notFound, deliveryChanged),
        ),
        Change(
            "POST /deliveries/d/stop",
            null,
            StopDeliveryRequest {
                accountId = ACCOUNT_ID
                deliveryId = "d"
            },
            mapOf(notFound),
        ),
        Change(
            "POST /deliveries/d/later",
            null,
            PostponeDeliveryRequest {
                accountId = ACCOUNT_ID
                deliveryId = "d"
            },
            mapOf(notFound),
        ),
        Change(
            "POST /deliveries/d/bring-back",
            null,
            BringBackDeliveryRequest {
                accountId = ACCOUNT_ID
                deliveryId = "d"
            },
            mapOf(notFound, deliveryChanged),
        ),
        Change(
            "POST /deliveries/d/finish",
            null,
            FinishDeliveryRequest {
                accountId = ACCOUNT_ID
                deliveryId = "d"
            },
            mapOf(notFound),
        ),
        Change(
            "POST /deliveries/d/drop",
            """{"lineIds":["l"]}""",
            DropDeliveryLinesRequest {
                accountId = ACCOUNT_ID
                deliveryId = "d"
                lineIds = listOf("l")
            },
            mapOf(notFound, deliveryChanged),
        ),
    )

    private fun result(searched: String, found: DeliveryLineResult.Outcome) = DeliveryLineChange.Kind.Result(DeliveryLineResult {
        text = searched
        outcome = found
    })

    @Test
    fun takesLinesFromADelivery() = testGateway(catalog, library) {
        val targets = mapOf(
            """{"type":"CART"},"index":3""" to Place.Kind.Cart(OnCart {}),
            """{"type":"SHELF","shelfId":"s"},"index":3""" to Place.Kind.ShelfId("s"),
            """{"type":"CRATE"},"index":3""" to Place.Kind.Crate(InCrate {}),
        )
        for ((json, placeKind) in targets) {
            library.requests.clear()
            val body = """{"lineIds":["l","m"],"target":{"place":$json},"trays":[4,5],"canComeBack":true}"""
            val answer = client.send("POST /deliveries/d/take", body).read<TakeFromDeliveryResponse>()
            assertEquals(TakeFromDeliveryResponse(listOf("m"), ApiLibraryChange(DomainWing.BOOKS, revision = 5)), answer)
            val expected = TakeFromDeliveryRequest {
                accountId = ACCOUNT_ID
                deliveryId = "d"
                lineIds = listOf("l", "m")
                target = Target {
                    place = Place { kind = placeKind }
                    index = 3
                }
                trays = listOf(4, 5)
                canComeBack = true
            }
            assertEquals(listOf<Any>(expected), library.requests)
        }
        val errors = mapOf(
            notFound,
            deliveryChanged,
            conflict(ApiErrorCode.DELIVERY_SEARCHING),
            GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.CRATE_FULL),
        )
        assertErrors(errors, { library.failure = it }) { client.send("POST /deliveries/d/take", TAKE) }
    }

    /** `library` can't look into the catalog. */
    @Test
    fun checksTheRecordsOfADelivery() = testGateway(catalog, library, records = noRecords) {
        fun body(record: String) = """{"lines":[{"lineId":"l","result":{"text":"1","state":"FOUND","recordId":"$record"}}]}"""
        client.send("PUT /deliveries/d/lines", body("missing")).assertError(HttpStatusCode.NotFound, ApiErrorCode.EDITION_NOT_FOUND)
        assertEquals(emptyList(), library.requests)
        // The change has the edition, so that the app can show the book.
        assertEquals(listOf(edition("e")), client.send("PUT /deliveries/d/lines", body("e")).read<ApiLibraryChange>().editions)
        val sent = (library.requests.single() as SettleDeliveryLinesRequest).changes.single().kind as DeliveryLineChange.Kind.Result
        val found = (sent.value.outcome as DeliveryLineResult.Outcome.Found).value
        assertEquals(ItemKind.BOOK to "e", found.kind to found.recordId)
    }

    private val noRecords = object : RecordService by unused() {
        override suspend fun getRecords(message: GetRecordsRequest) = GetRecordsResponse {}
    }

    @Test
    fun sendsChangesToLibrary() = testGateway(catalog, library) {
        for (change in changes) {
            library.requests.clear()
            val response = client.send(change.request, change.body)
            assertEquals(if (change.created) HttpStatusCode.Created else HttpStatusCode.OK, response.status, change.request)
            assertEquals(listOf(change.expected), library.requests, change.request)
            if (!change.created) assertEquals(ApiLibraryChange(DomainWing.BOOKS, revision = 5), response.read(), change.request)
        }
        // Only the new item needs the catalog.
        assertEquals(listOf(listOf("e")), catalog.requests)
    }

    @Test
    fun returnsIdsOfNewEntities() = testGateway(catalog, library) {
        val change = ApiLibraryChange(DomainWing.BOOKS, revision = 5)
        suspend fun post(path: String) = changes.first { it.request.substringBefore('?') == "POST $path" }.let { client.send(it.request, it.body) }

        assertEquals(AddItemResponse("new", change.copy(editions = listOf(edition("e")))), post("/items").read())
        assertEquals(AddReadResponse("new", change), post("/items/i/reads").read())
        assertEquals(CreateShelfResponse("new", change), post("/shelves").read())
        assertEquals(CreateCustomStatusResponse("new", change), post("/statuses").read())
    }

    @Test
    fun reportsErrorsOfChanges() = testGateway(catalog, library) {
        for (change in changes) {
            assertErrors(change.errors, { library.failure = it }) { client.send(change.request, change.body) }
        }
    }

    @Test
    fun checksValues() = testGateway {
        val requests = listOf(
            ADD_TO_BOOKS to ADD_ITEM.replace("2}", "-1}"),
            ADD_TO_BOOKS to """{"recordId":"e"}""",
            ADD_TO_BOOKS to ADD_ITEM.replace("SHELF", "BOX"),
            "PUT /items/i/place" to """{"target":{"place":{"type":"CART"},"index":-1}}""",
            "PUT /items/i/place" to """{"target":{"place":{"type":"CART"},"index":0,"tray":{"number":-1}}}""",
            "PUT /items/i/place" to """{"target":{"place":{"type":"SHELF","shelfId":"s"},"index":0,"tray":{"number":0}}}""",
            "PUT /items/i/status" to """{"status":{"type":"BUILT_IN","status":"NEW"}}""",
            "PUT /items/i/status" to """{"status":null}""",
            "PUT /items/i/format" to "{}",
            "PUT /items/i/format" to """{"format":"SCROLL"}""",
            "PUT /items/i/opinion" to """{"ratingQuarters":3}""",
            "PUT /items/i/opinion" to """{"ratingQuarters":41}""",
            "PUT /items/i/opinion" to """{"ratingQuarters":8.75}""",
            "PUT /items/i/opinion" to """{"review":"${"a".repeat(10_001)}"}""",
            "PUT /items/i/private-notes" to "{}",
            "PUT /items/i/private-notes" to """{"text":"${"a".repeat(10_001)}"}""",
            "PUT /items/i/private-notes" to """{"text":"a\u0000"}""",
            "POST /items/i/reads" to """{"date":"2015-13"}""",
            "POST /items/i/reads" to """{"date":""}""",
            "POST /items/i/reads" to """{"date":"2015","ratingQuarters":3}""",
            "POST /items/i/reads" to """{"date":"2015","ratingQuarters":41}""",
            "POST /items/i/reads" to """{"date":"2015","ratingQuarters":8.75}""",
            "PUT /reads/r" to """{"date":"2015","ratingQuarters":-4}""",
            "PUT /reads/r" to """{"date":"2015","review":"${"a".repeat(10_001)}"}""",
            ADD_TO_BOOKS to ADD_ITEM.replace("SHELF", "CRATE"),
            "PUT /items/i/place" to """{"target":{"place":{"type":"CRATE"},"index":0}}""",
            "POST /crate/items" to """{"itemId":"i"}""",
            "POST /crate/empty" to """{"itemIds":[]}""",
            "POST /shelves?wing=BOOKS" to """{"name":" ","index":0}""",
            "POST /shelves?wing=BOOKS" to """{"name":"a","index":-1}""",
            "PUT /shelves/s/name" to """{"name":"${"a".repeat(61)}"}""",
            "PUT /shelves/s/index" to """{"index":-1}""",
            "PUT /shelves/s/items" to """{"itemIds":[null]}""",
            "POST /statuses?wing=BOOKS" to """{"name":"a","color":"red"}""",
            "PUT /statuses/c" to """{"name":"","color":"#aabbcc"}""",
            "POST /statuses/c/cut" to """{"expectedCutStatusIds":[]}""",
            "POST /statuses/c/cut" to """{"replacement":"read","expectedCutStatusIds":[]}""",
            "POST /statuses/c/cut" to """{"replacement":"FINISHED"}""",
            "POST /shelves/s/remove" to """{"moveItemsTo":"t"}""",
            "POST /old-shelves/o/restore" to """{"index":-1,"expectedOldShelfIds":[]}""",
            "POST /old-shelves/o/discard" to "{}",
            "POST /cut-statuses/c/restore" to "{}",
            "POST /cut-statuses/c/discard" to "{}",
            "POST /deliveries?wing=BOOKS" to """{"lines":["1"]}""",
            "POST /deliveries?wing=BOOKS" to """{"key":"a b","lines":["1"]}""",
            "POST /deliveries?wing=BOOKS" to """{"key":"k","lines":[]}""",
            "POST /deliveries?wing=BOOKS" to """{"key":"k","lines":[" "]}""",
            "POST /deliveries?wing=BOOKS" to """{"key":"k","lines":["${"1".repeat(41)}"]}""",
            "PUT /deliveries/d/lines" to """{"lines":[]}""",
            "PUT /deliveries/d/lines" to """{"lines":[{"lineId":"l"}]}""",
            "PUT /deliveries/d/lines" to """{"lines":[{"lineId":"l","correctedText":""}]}""",
            "PUT /deliveries/d/lines" to """{"lines":[{"lineId":"l","result":{"text":"1","state":"FOUND"}}]}""",
            "PUT /deliveries/d/lines" to """{"lines":[{"lineId":"l","result":{"text":"1","state":"TAKEN"}}]}""",
            "POST /deliveries/d/take" to TAKE.replace("\"l\"", ""),
            "POST /deliveries/d/take" to TAKE.replace("0}", "-1}"),
            "POST /deliveries/d/drop" to """{"lineIds":[]}""",
        )
        for ((request, body) in requests) {
            client.send(request, body).assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        }
    }

    @Test
    fun checksEditionBeforeLibrary() = testGateway(catalog) {
        client.send(ADD_TO_BOOKS, ADD_ITEM.replace("\"e\"", "\"missing\""))
            .assertError(HttpStatusCode.NotFound, ApiErrorCode.EDITION_NOT_FOUND)

        catalog.failure = GrpcStatusCode.UNAVAILABLE
        client.send(ADD_TO_BOOKS, ADD_ITEM)
            .assertError(HttpStatusCode.ServiceUnavailable, ApiErrorCode.SERVICE_UNAVAILABLE)
    }

    // The browser stops waiting after 15 seconds and loads the library. After that, nothing may change.
    @Test
    fun addsNoItemAfterTheLimitOfTheRequest() {
        val limits = TimeLimits(request = 300.milliseconds)
        val slowSessions = object : FakeSessions() {
            override suspend fun resolveSession(message: ResolveSessionRequest) =
                delay(1.seconds).let { super.resolveSession(message) }
        }
        testGateway(catalog, library, slowSessions, limits = limits) {
            client.send(ADD_TO_BOOKS, ADD_ITEM)
                .assertError(HttpStatusCode.GatewayTimeout, ApiErrorCode.SERVICE_UNAVAILABLE)
        }
        assertEquals(emptyList(), catalog.requests)

        // Each call is shorter than the limit, but the sum isn't.
        val sessions = object : FakeSessions() {
            override suspend fun resolveSession(message: ResolveSessionRequest) =
                delay(200.milliseconds).let { super.resolveSession(message) }
        }
        val slowCatalog = object : CatalogService by catalog {
            override suspend fun getEditions(message: GetEditionsRequest) =
                delay(200.milliseconds).let { catalog.getEditions(message) }
        }
        testGateway(slowCatalog, library, sessions, limits = limits) {
            client.send(ADD_TO_BOOKS, ADD_ITEM)
                .assertError(HttpStatusCode.GatewayTimeout, ApiErrorCode.SERVICE_UNAVAILABLE)
        }
        assertEquals(emptyList(), library.requests)
    }

    @Test
    fun convertsAllPartsOfChange() {
        val full = LibraryChange {
            wing = Wing.BOOKS
            revision = 9
            items = listOf(fullItem, cartItem)
            removedItemIds = listOf("old")
            shelves = listOf(
                Shelf {
                    id = "s"
                    name = "S"
                    itemIds = listOf("i")
                },
            )
            shelfOrder = ShelfOrder { shelfIds = listOf("s") }
            cart = Cart { itemIds = listOf("j"); trays = listOf(4) }
            customStatuses = CustomStatuses { statuses = listOf(customStatus) }
            crate = protoCrate
            deliveries = listOf(protoDelivery)
            deliveryOrder = DeliveryOrder { deliveryIds = listOf("x", "d") }
        }
        testGateway(library = FakeLibrary(full)) {
            assertEquals(
                ApiLibraryChange(
                    DomainWing.BOOKS,
                    revision = 9,
                    items = listOf(apiFullItem, apiCartItem),
                    removedItemIds = listOf("old"),
                    shelves = listOf(ApiShelf("s", "S", listOf("i"))),
                    shelfOrder = listOf("s"),
                    cart = listOf("j"),
                    cartTrays = listOf(4),
                    customStatuses = listOf(ApiCustomStatus("c", "Lent", "#aabbcc")),
                    crate = apiCrate,
                    deliveries = listOf(apiDelivery),
                    deliveryOrder = listOf("x", "d"),
                ),
                client.send("DELETE /items/old").read(),
            )
        }
        // An empty cart and an empty crate are a change, and an absent one is not.
        testGateway(library = FakeLibrary(LibraryChange {
            wing = Wing.BOOKS
            cart = Cart {}
            crate = Crate {}
        })) {
            assertEquals(ApiLibraryChange(DomainWing.BOOKS, revision = 0, cart = emptyList(), cartTrays = emptyList(), crate = emptyList()), client.send("DELETE /items/old").read())
        }
    }

    @Test
    fun returnsLibraryWithEditions() = testGateway(catalog, library) {
        library.library = GetLibraryResponse {
            shelves = listOf(
                Shelf {
                    id = "s"
                    name = "S"
                    itemIds = listOf("i")
                },
            )
            cart = Cart { itemIds = listOf("j"); trays = listOf(4) }
            items = listOf(fullItem, cartItem)
            customStatuses = CustomStatuses { statuses = listOf(customStatus) }
            revision = 4
            accountId = "owner"
            crate = protoCrate
            deliveries = listOf(protoDelivery)
        }
        assertEquals(
            Library(
                wing = DomainWing.BOOKS,
                shelves = listOf(ApiShelf("s", "S", listOf("i"))),
                cart = listOf("j"),
                cartTrays = listOf(4),
                items = listOf(apiFullItem, apiCartItem),
                customStatuses = listOf(ApiCustomStatus("c", "Lent", "#aabbcc")),
                // The catalog doesn't have the edition of the item on the cart.
                editions = listOf(edition("crated"), edition("e"), edition("waiting")),
                revision = 4,
                accountId = "owner",
                crate = apiCrate,
                deliveries = listOf(apiDelivery),
            ),
            client.send(GET_BOOKS).read<Library>().run { copy(editions = editions.sortedBy { it.id }) },
        )
        val request = library.requests.single() as GetLibraryRequest
        assertEquals(ACCOUNT_ID to Wing.BOOKS, request.accountId to request.wing)
    }

    // Wings.

    @Test
    fun sendsTheWingsToTheLibrary() = testGateway(library = library) {
        val requests = listOf(
            Triple("GET /wings", null, ListWingsRequest { accountId = ACCOUNT_ID }),
            Triple(
                "PUT /wings/GAMES",
                null,
                OpenWingRequest {
                    accountId = ACCOUNT_ID
                    wing = Wing.GAMES
                },
            ),
            Triple(
                "PUT /wings",
                """{"wings":["VIDEO","BOOKS"]}""",
                ReorderWingsRequest {
                    accountId = ACCOUNT_ID
                    wings = listOf(Wing.VIDEO, Wing.BOOKS)
                },
            ),
        )
        for ((request, body, expected) in requests) {
            library.requests.clear()
            val answer = client.send(request, body)
            assertEquals(Wings(listOf(DomainWing.VIDEO, DomainWing.BOOKS), listOf(DomainWing.GAMES)), answer.read(), request)
            assertEquals(listOf<Any>(expected), library.requests, request)
        }
        assertErrors(mapOf(conflict(ApiErrorCode.WINGS_CHANGED)), { library.failure = it }) { client.send("PUT /wings", """{"wings":[]}""") }
    }

    @Test
    fun readsTheNamesOfTheNewOrder() = testGateway {
        for (body in listOf("{}", """{"wings":["books"]}""", """{"wings":[null]}""", """{"wings":"BOOKS"}""")) {
            client.send("PUT /wings", body).assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        }
    }

    /** `WingsApiSuite` checks that the library has the same text for a wing that isn't open. */
    @Test
    fun anUnknownWingIsAsOneThatIsNotOpen() = testGateway {
        val body = """{"code":"NOT_FOUND","message":"This doesn't exist."}"""
        val answers = listOf("", "?wing=", "?wing=books", "?wing=MUSIC", "?wing=UNSPECIFIED", "?room=BOOKS").flatMap { wing ->
            listOf(
                client.send("GET $wing"),
                client.send("POST /items$wing", ADD_ITEM),
                client.send("POST /shelves$wing", """{"name":"S","index":0}"""),
                client.send("POST /statuses$wing", """{"name":"a","color":"#aabbcc"}"""),
                client.send("POST /deliveries$wing", """{"key":"k","lines":["1"]}"""),
            )
        } + client.send("PUT /wings/books") + client.send("PUT /wings/MUSIC")
        assertEquals(setOf(HttpStatusCode.NotFound to body), answers.map { it.status to it.bodyAsText() }.toSet())
    }

    @Test
    fun usesTheWingOfTheRequest() {
        val records = object : RecordService by unused() {
            override suspend fun getRecords(message: GetRecordsRequest) = GetRecordsResponse {
                records = message.ids.filter { it != "missing" }.map { recordId ->
                    Record {
                        id = recordId
                        title = "T"
                        details = Record.Details.Series(Series {})
                    }
                }
            }
        }
        testGateway(library = library, records = records) {
            library.library = GetLibraryResponse {
                cart = Cart { itemIds = listOf("a", "b") }
                customStatuses = CustomStatuses {}
                items = listOf("a" to "e", "b" to "missing").map { (item, record) ->
                    Item {
                        id = item
                        kind = ItemKind.SERIES
                        recordId = record
                        place = Place { kind = Place.Kind.Cart(OnCart {}) }
                        addedAt = this@LibraryRoutesTest.addedAt.toTimestamp()
                    }
                }
            }
            val answer = client.send("GET ?wing=VIDEO").read<Library>()
            assertEquals(listOf(DomainItemKind.SERIES, DomainItemKind.SERIES), answer.items.map { it.kind })
            // The catalog doesn't have the record of the second item.
            assertEquals(listOf("e") to emptyList(), answer.records.map { it.id } to answer.editions)

            client.send("POST /items?wing=VIDEO", ADD_ITEM)
            client.send("POST /shelves?wing=VIDEO", """{"name":"S","index":0}""")
            client.send("POST /statuses?wing=GAMES", """{"name":"a","color":"#aabbcc"}""")
            // A record of another wing, and one that doesn't exist.
            for (request in listOf("POST /items?wing=GAMES" to ADD_ITEM, "POST /items?wing=VIDEO" to ADD_ITEM.replace("\"e\"", "\"missing\""))) {
                client.send(request.first, request.second).assertError(HttpStatusCode.NotFound, ApiErrorCode.NOT_FOUND)
            }
        }
        val sent = library.requests.map {
            when (it) {
                is GetLibraryRequest -> it.wing
                is AddItemRequest -> it.kind
                is CreateShelfRequest -> it.wing
                is CreateCustomStatusRequest -> it.wing
                else -> it
            }
        }
        assertEquals(listOf(Wing.VIDEO, ItemKind.SERIES, Wing.VIDEO, Wing.GAMES), sent)
    }

    @Test
    fun getsEditionsInChunks() = testGateway(catalog, library) {
        library.library = GetLibraryResponse {
            cart = Cart {}
            customStatuses = CustomStatuses {}
            items = List(1_101) { number ->
                Item {
                    id = "$number"
                    kind = ItemKind.BOOK
                    // Two items have the same edition.
                    recordId = "${number % 1_100}"
                    place = Place { kind = Place.Kind.Cart(OnCart {}) }
                    addedAt = Instant.fromEpochSeconds(0).toTimestamp()
                }
            }
        }
        val editions = client.send(GET_BOOKS).read<Library>().editions
        assertEquals(List(1_100) { "$it" }.sorted(), editions.map { it.id })
        assertEquals(listOf(100, 500, 500), catalog.requests.map { it.size }.sorted())
    }

    @Test
    fun reportsErrorsOfLibrary() = testGateway(catalog, library) {
        assertErrors(emptyMap(), { library.failure = it }) { client.send(GET_BOOKS) }

        library.failure = null
        library.library = GetLibraryResponse {
            cart = Cart {}
            customStatuses = CustomStatuses {}
            items = listOf(cartItem)
        }
        catalog.failure = GrpcStatusCode.UNAVAILABLE
        client.send(GET_BOOKS).assertError(HttpStatusCode.ServiceUnavailable, ApiErrorCode.SERVICE_UNAVAILABLE)
    }

    @Test
    fun getsNoEditionsForEmptyLibrary() = testGateway(library = library) {
        assertEquals(HttpStatusCode.OK, client.send(GET_BOOKS).status)
    }

    @Test
    fun limitsSizeOfBody() = testGateway(library = library) {
        fun body(size: Int) = """{"itemIds":["${"a".repeat(size)}"]}"""
        client.send("PUT /shelves/s/items", body(1024 * 1024))
            .assertError(HttpStatusCode.PayloadTooLarge, ApiErrorCode.PAYLOAD_TOO_LARGE)
        assertEquals(HttpStatusCode.OK, client.send("PUT /shelves/s/items", body(1024 * 1024 - 100)).status)

        val withoutLength = object : OutgoingContent.WriteChannelContent() {
            override val contentType = ContentType.Application.Json
            override suspend fun writeTo(channel: ByteWriteChannel) = channel.writeStringUtf8(body(1024 * 1024))
        }
        client.put("/api/v1/library/shelves/s/items") {
            signedIn()
            setBody(withoutLength)
        }.assertError(HttpStatusCode.PayloadTooLarge, ApiErrorCode.PAYLOAD_TOO_LARGE)
    }

    private val addedAt = Instant.parse("2026-12-22T10:00:00.123456Z")

    /** One item from a shelf, one from the cart, and one whose shelf is gone. */
    private val protoCrate = Crate {
        fun crated(place: Place.Kind?) = CratedItem {
            item = Item {
                id = "k"
                kind = ItemKind.BOOK
                recordId = "crated"
                this.place = Place { kind = Place.Kind.Crate(InCrate {}) }
                privateNotes = "Mine"
                addedAt = this@LibraryRoutesTest.addedAt.toTimestamp()
            }
            place?.let {
                from = Target {
                    this.place = Place { kind = it }
                    index = 3
                }
            }
        }
        items = listOf(crated(Place.Kind.ShelfId("s")), crated(Place.Kind.Cart(OnCart {})), crated(null))
    }
    private val apiCrate = listOf(ItemTarget(ItemPlace.OnShelf("s"), 3), ItemTarget(ItemPlace.Cart, 3), null).map {
        CratedBook(LibraryItem("k", DomainItemKind.BOOK, "crated", ItemPlace.Crate, addedAt = addedAt, privateNotes = "Mine"), it)
    }

    private val fullItem = Item {
        id = "i"
        kind = ItemKind.BOOK
        recordId = "e"
        place = Place { kind = Place.Kind.ShelfId("s") }
        status = ItemStatus { kind = ItemStatus.Kind.CustomStatusId("c") }
        format = BookFormat.AUDIOBOOK
        experiences = listOf(
            ProtoExperience {
                id = "r2"
                content = ExperienceContent {
                    date = "2016"
                    ratingQuarters = 40
                    review = "Good."
                }
            },
            ProtoExperience {
                id = "r1"
                content = ExperienceContent { date = "2015-03-14" }
            },
            ProtoExperience {
                id = "r0"
                content = ExperienceContent { review = "Long ago." }
            },
        )
        addedAt = this@LibraryRoutesTest.addedAt.toTimestamp()
        opinion = Opinion {
            ratingQuarters = 17
            review = "Slow."
        }
        crossedOut = listOf(
            CrossedOutLine {
                id = "l1"
                kind = CrossedOutKind.EXPERIENCE
                date = "2014"
                ratingQuarters = 8
                text = "Bad."
                experiencesAbove = 2
            },
            CrossedOutLine {
                id = "l2"
                kind = CrossedOutKind.NOTES
                text = "Lent."
            },
        )
    }
    private val apiFullItem = LibraryItem(
        id = "i",
        kind = DomainItemKind.BOOK,
        recordId = "e",
        place = ItemPlace.OnShelf("s"),
        status = StatusRef.Custom("c"),
        format = ApiBookFormat.AUDIOBOOK,
        reads = listOf(Experience("r2", "2016", 40, "Good."), Experience("r1", "2015-03-14"), Experience("r0", review = "Long ago.")),
        addedAt = addedAt,
        opinion = ApiOpinion(17, "Slow."),
        crossedOut = listOf(
            ApiCrossedOutLine("l1", ApiCrossedOutKind.READ, "2014", 8, "Bad.", readsAbove = 2),
            ApiCrossedOutLine("l2", ApiCrossedOutKind.NOTES, text = "Lent."),
        ),
    )
    private val cartItem = Item {
        id = "j"
        kind = ItemKind.BOOK
        recordId = "missing"
        place = Place { kind = Place.Kind.Cart(OnCart {}) }
        addedAt = this@LibraryRoutesTest.addedAt.toTimestamp()
    }
    private val apiCartItem = LibraryItem("j", DomainItemKind.BOOK, "missing", ItemPlace.Cart, addedAt = addedAt)
    private val customStatus = CustomStatus {
        id = "c"
        name = "Lent"
        color = "#aabbcc"
    }

    @Test
    fun convertsEachStatus() {
        for (status in ApiBuiltInStatus.entries) {
            testGateway(library = library) {
                library.requests.clear()
                client.send("POST /statuses/c/cut", """{"replacement":"$status","expectedCutStatusIds":[]}""")
                assertEquals("$status", (library.requests.single() as DeleteCustomStatusRequest).replacement.toString())
            }
        }
    }

}
