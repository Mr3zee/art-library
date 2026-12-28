package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.AddItemRequest
import io.github.mr3zee.artlibrary.api.library.AddItemResponse
import io.github.mr3zee.artlibrary.api.library.AddReadResponse
import io.github.mr3zee.artlibrary.api.library.CreateCustomStatusResponse
import io.github.mr3zee.artlibrary.api.library.CreateDeliveryRequest
import io.github.mr3zee.artlibrary.api.library.CreateDeliveryResponse
import io.github.mr3zee.artlibrary.api.library.CreateShelfRequest
import io.github.mr3zee.artlibrary.api.library.CreateShelfResponse
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.CutStatusRequest
import io.github.mr3zee.artlibrary.api.library.DeleteCustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.DeleteOldShelfRequest
import io.github.mr3zee.artlibrary.api.library.DeleteShelfRequest
import io.github.mr3zee.artlibrary.api.library.DropDeliveryLinesRequest
import io.github.mr3zee.artlibrary.api.library.EmptyCrateRequest
import io.github.mr3zee.artlibrary.api.library.FinishOpinionRequest
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.MoveItemRequest
import io.github.mr3zee.artlibrary.api.library.MoveShelfRequest
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.PutInCrateRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.RenameShelfRequest
import io.github.mr3zee.artlibrary.api.library.ReorderShelfRequest
import io.github.mr3zee.artlibrary.api.library.RestoreShelfRequest
import io.github.mr3zee.artlibrary.api.library.SetCopiesRequest
import io.github.mr3zee.artlibrary.api.library.SetCoverCropsRequest
import io.github.mr3zee.artlibrary.api.library.SetEpisodesRequest
import io.github.mr3zee.artlibrary.api.library.SetFormatRequest
import io.github.mr3zee.artlibrary.api.library.SetStatusRequest
import io.github.mr3zee.artlibrary.api.library.SetTotalMinutesRequest
import io.github.mr3zee.artlibrary.api.library.SettleDeliveryRequest
import io.github.mr3zee.artlibrary.api.library.SettledLine
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.TakeFromDeliveryRequest
import io.github.mr3zee.artlibrary.api.library.TakeFromDeliveryResponse
import io.github.mr3zee.artlibrary.api.library.UpdateReadRequest
import io.github.mr3zee.artlibrary.client.GatewayHttp
import io.github.mr3zee.artlibrary.client.jsonBody
import io.github.mr3zee.artlibrary.client.pathPart
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.Wing

internal class HttpLibraryApi(private val http: GatewayHttp, private val wing: Wing) : LibraryApi {
    override suspend fun loadLibrary(known: String?): TaggedLibrary? =
        http.getUnlessKnown<Library, _>("library?wing=$wing", known, ::TaggedLibrary)

    override suspend fun addItem(recordId: String, target: ItemTarget, edition: GameCopy?): AddItemResponse =
        http.post("library/items?wing=$wing") { jsonBody(AddItemRequest(recordId, target, edition)) }

    override suspend fun moveItem(itemId: String, target: ItemTarget): LibraryChange =
        http.put("${item(itemId)}/place") { jsonBody(MoveItemRequest(target)) }

    override suspend fun putInCrate(itemId: String, expectedCrateIds: List<String>): LibraryChange =
        http.post("library/crate/items") { jsonBody(PutInCrateRequest(itemId, expectedCrateIds)) }

    override suspend fun emptyCrate(itemIds: List<String>): LibraryChange =
        http.post("library/crate/empty") { jsonBody(EmptyCrateRequest(itemIds)) }

    override suspend fun removeItem(itemId: String): LibraryChange = http.delete(item(itemId))

    override suspend fun setStatus(itemId: String, status: StatusRef): LibraryChange =
        http.put("${item(itemId)}/status") { jsonBody(SetStatusRequest(status)) }

    override suspend fun setFormat(itemId: String, format: BookFormat?): LibraryChange =
        http.put("${item(itemId)}/format") { jsonBody(SetFormatRequest(format)) }

    override suspend fun setOpinion(itemId: String, request: OpinionRequest, season: Int?): LibraryChange =
        http.put("${card(itemId, season)}/opinion") { jsonBody(request) }

    override suspend fun setPrivateNotes(itemId: String, request: PrivateNotesRequest, season: Int?): LibraryChange =
        http.put("${card(itemId, season)}/private-notes") { jsonBody(request) }

    override suspend fun addRead(itemId: String, request: ReadRequest, season: Int?): AddReadResponse =
        http.post("${card(itemId, season)}/reads") { jsonBody(request) }

    override suspend fun finishOpinion(itemId: String, request: FinishOpinionRequest, season: Int?): AddReadResponse =
        http.post("${card(itemId, season)}/opinion/finish") { jsonBody(request) }

    override suspend fun updateRead(readId: String, request: UpdateReadRequest): LibraryChange =
        http.put(read(readId)) { jsonBody(request) }

    override suspend fun crossOutRead(readId: String): LibraryChange = http.post("${read(readId)}/cross-out")

    override suspend fun restoreLine(lineId: String): LibraryChange = http.post("${line(lineId)}/restore")

    override suspend fun rubOutLine(lineId: String): LibraryChange = http.delete(line(lineId))

    override suspend fun setEpisodesSeen(itemId: String, season: Int, request: SetEpisodesRequest): LibraryChange =
        http.put("${card(itemId, season)}/episodes") { jsonBody(request) }

    override suspend fun setTotalMinutes(itemId: String, request: SetTotalMinutesRequest): LibraryChange =
        http.put("${item(itemId)}/total-minutes") { jsonBody(request) }

    override suspend fun setCopies(itemId: String, request: SetCopiesRequest): LibraryChange =
        http.put("${item(itemId)}/copies") { jsonBody(request) }

    override suspend fun setCoverCrops(itemId: String, request: SetCoverCropsRequest): LibraryChange =
        http.put("${item(itemId)}/cover-crops") { jsonBody(request) }

    override suspend fun createShelf(name: String, index: Int): CreateShelfResponse =
        http.post("library/shelves?wing=$wing") { jsonBody(CreateShelfRequest(name, index)) }

    override suspend fun renameShelf(shelfId: String, name: String): LibraryChange =
        http.put("${shelf(shelfId)}/name") { jsonBody(RenameShelfRequest(name)) }

    override suspend fun moveShelf(shelfId: String, index: Int): LibraryChange =
        http.put("${shelf(shelfId)}/index") { jsonBody(MoveShelfRequest(index)) }

    override suspend fun reorderShelf(shelfId: String, itemIds: List<String>): LibraryChange =
        http.put("${shelf(shelfId)}/items") { jsonBody(ReorderShelfRequest(itemIds)) }

    override suspend fun restoreShelfOrder(shelfId: String): LibraryChange = http.post("${shelf(shelfId)}/restore-order")

    override suspend fun deleteShelf(shelfId: String, moveItemsToShelfId: String?, expectedOldShelfIds: List<String>): LibraryChange =
        http.post("${shelf(shelfId)}/remove") { jsonBody(DeleteShelfRequest(moveItemsToShelfId, expectedOldShelfIds)) }

    override suspend fun restoreShelf(oldShelfId: String, index: Int?, expectedOldShelfIds: List<String>): LibraryChange =
        http.post("${oldShelf(oldShelfId)}/restore") { jsonBody(RestoreShelfRequest(index, expectedOldShelfIds)) }

    override suspend fun deleteOldShelf(oldShelfId: String, expectedOldShelfIds: List<String>): LibraryChange =
        http.post("${oldShelf(oldShelfId)}/discard") { jsonBody(DeleteOldShelfRequest(expectedOldShelfIds)) }

    override suspend fun createCustomStatus(request: CustomStatusRequest): CreateCustomStatusResponse =
        http.post("library/statuses?wing=$wing") { jsonBody(request) }

    override suspend fun updateCustomStatus(statusId: String, request: CustomStatusRequest): LibraryChange =
        http.put(status(statusId)) { jsonBody(request) }

    override suspend fun deleteCustomStatus(statusId: String, replacement: BuiltInStatus, expectedCutStatusIds: List<String>): LibraryChange =
        http.post("${status(statusId)}/cut") { jsonBody(DeleteCustomStatusRequest(replacement, expectedCutStatusIds)) }

    override suspend fun restoreCustomStatus(cutStatusId: String, expectedCutStatusIds: List<String>): LibraryChange =
        http.post("${cutStatus(cutStatusId)}/restore") { jsonBody(CutStatusRequest(expectedCutStatusIds)) }

    override suspend fun deleteCutStatus(cutStatusId: String, expectedCutStatusIds: List<String>): LibraryChange =
        http.post("${cutStatus(cutStatusId)}/discard") { jsonBody(CutStatusRequest(expectedCutStatusIds)) }

    override suspend fun createDelivery(key: String, lines: List<String>): CreateDeliveryResponse =
        http.post("library/deliveries?wing=$wing") { jsonBody(CreateDeliveryRequest(key, lines)) }

    override suspend fun settleDelivery(deliveryId: String, lines: List<SettledLine>): LibraryChange =
        http.put("${delivery(deliveryId)}/lines") { jsonBody(SettleDeliveryRequest(lines)) }

    override suspend fun stopDelivery(deliveryId: String): LibraryChange = http.post("${delivery(deliveryId)}/stop")

    override suspend fun postponeDelivery(deliveryId: String): LibraryChange = http.post("${delivery(deliveryId)}/later")

    override suspend fun takeFromDelivery(deliveryId: String, request: TakeFromDeliveryRequest): TakeFromDeliveryResponse =
        http.post("${delivery(deliveryId)}/take") { jsonBody(request) }

    override suspend fun bringBackDelivery(deliveryId: String): LibraryChange = http.post("${delivery(deliveryId)}/bring-back")

    override suspend fun finishDelivery(deliveryId: String): LibraryChange = http.post("${delivery(deliveryId)}/finish")

    override suspend fun dropDeliveryLines(deliveryId: String, lineIds: List<String>): LibraryChange =
        http.post("${delivery(deliveryId)}/drop") { jsonBody(DropDeliveryLinesRequest(lineIds)) }

    private fun delivery(id: String) = "library/deliveries/${pathPart(id)}"
    private fun item(id: String) = "library/items/${pathPart(id)}"
    private fun card(itemId: String, season: Int?) = if (season == null) item(itemId) else "${item(itemId)}/seasons/$season"
    private fun read(id: String) = "library/reads/${pathPart(id)}"
    private fun line(id: String) = "library/crossed-out/${pathPart(id)}"
    private fun shelf(id: String) = "library/shelves/${pathPart(id)}"
    private fun oldShelf(id: String) = "library/old-shelves/${pathPart(id)}"
    private fun status(id: String) = "library/statuses/${pathPart(id)}"
    private fun cutStatus(id: String) = "library/cut-statuses/${pathPart(id)}"
}
