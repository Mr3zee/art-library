package io.github.mr3zee.artlibrary.library.grpc

import io.github.mr3zee.artlibrary.library.collection.Libraries
import io.github.mr3zee.artlibrary.library.collection.OpinionValues
import io.github.mr3zee.artlibrary.library.collection.opinionOf
import io.github.mr3zee.artlibrary.library.v1.AddItemRequest
import io.github.mr3zee.artlibrary.library.v1.AddItemResponse
import io.github.mr3zee.artlibrary.library.v1.AddReadRequest
import io.github.mr3zee.artlibrary.library.v1.AddReadResponse
import io.github.mr3zee.artlibrary.library.v1.CreateCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.CreateCustomStatusResponse
import io.github.mr3zee.artlibrary.library.v1.CreateShelfRequest
import io.github.mr3zee.artlibrary.library.v1.CreateShelfResponse
import io.github.mr3zee.artlibrary.library.v1.CrossOutReadRequest
import io.github.mr3zee.artlibrary.library.v1.CrossOutReadResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteCustomStatusResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteCutStatusRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteCutStatusResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteOldShelfRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteOldShelfResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteShelfRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteShelfResponse
import io.github.mr3zee.artlibrary.library.v1.EmptyCrateRequest
import io.github.mr3zee.artlibrary.library.v1.EmptyCrateResponse
import io.github.mr3zee.artlibrary.library.v1.GetLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.GetLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.ListWingsRequest
import io.github.mr3zee.artlibrary.library.v1.ListWingsResponse
import io.github.mr3zee.artlibrary.library.v1.MoveItemRequest
import io.github.mr3zee.artlibrary.library.v1.MoveItemResponse
import io.github.mr3zee.artlibrary.library.v1.MoveShelfRequest
import io.github.mr3zee.artlibrary.library.v1.MoveShelfResponse
import io.github.mr3zee.artlibrary.library.v1.OpenWingRequest
import io.github.mr3zee.artlibrary.library.v1.OpenWingResponse
import io.github.mr3zee.artlibrary.library.v1.PutInCrateRequest
import io.github.mr3zee.artlibrary.library.v1.PutInCrateResponse
import io.github.mr3zee.artlibrary.library.v1.RemoveItemRequest
import io.github.mr3zee.artlibrary.library.v1.RemoveItemResponse
import io.github.mr3zee.artlibrary.library.v1.RenameShelfRequest
import io.github.mr3zee.artlibrary.library.v1.RenameShelfResponse
import io.github.mr3zee.artlibrary.library.v1.ReorderShelfRequest
import io.github.mr3zee.artlibrary.library.v1.ReorderShelfResponse
import io.github.mr3zee.artlibrary.library.v1.ReorderWingsRequest
import io.github.mr3zee.artlibrary.library.v1.ReorderWingsResponse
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
import io.github.mr3zee.artlibrary.library.v1.UpdateCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateCustomStatusResponse
import io.github.mr3zee.artlibrary.library.v1.UpdateReadRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateReadResponse
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence

internal class LibraryServiceImpl(private val libraries: Libraries) : LibraryService {
    override suspend fun listWings(message: ListWingsRequest): ListWingsResponse = answer {
        val found = libraries.wings(message.accountId)
        ListWingsResponse {
            wings = found.opened.map { it.toProto() }
            openableWings = found.openable.map { it.toProto() }
        }
    }

    override suspend fun openWing(message: OpenWingRequest): OpenWingResponse = answer {
        val found = libraries.openWing(message.accountId, message.wing.toCore())
        OpenWingResponse {
            wings = found.opened.map { it.toProto() }
            openableWings = found.openable.map { it.toProto() }
        }
    }

    override suspend fun reorderWings(message: ReorderWingsRequest): ReorderWingsResponse = answer {
        val found = libraries.reorderWings(message.accountId, message.wings.map { it.toCore() })
        ReorderWingsResponse {
            wings = found.opened.map { it.toProto() }
            openableWings = found.openable.map { it.toProto() }
        }
    }

    override suspend fun getLibrary(message: GetLibraryRequest): GetLibraryResponse = answer {
        val library = libraries.get(message.accountId, message.wing.toCore())
        GetLibraryResponse {
            shelves = library.shelves.map { it.toProto() }
            cart = library.cart.toCart()
            items = library.items.map { it.toProto() }
            customStatuses = library.customStatuses.toProto()
            revision = library.revision
            accountId = library.accountId.toString()
            crate = library.crate.toCrate()
            oldShelves = library.oldShelves.toOldShelves()
            cutStatuses = library.cutStatuses.toCutStatuses()
            wing = library.wing.toProto()
        }
    }

    override suspend fun addItem(message: AddItemRequest): AddItemResponse = answer {
        val created = libraries.addItem(message.accountId, message.kind.toCore(), message.recordId, message.target.toCore())
        AddItemResponse {
            itemId = created.id.toString()
            change = created.change.toProto()
        }
    }

    override suspend fun moveItem(message: MoveItemRequest): MoveItemResponse = answer {
        val changed = libraries.moveItem(message.accountId, message.itemId, message.target.toCore())
        MoveItemResponse { change = changed.toProto() }
    }

    override suspend fun reorderShelf(message: ReorderShelfRequest): ReorderShelfResponse = answer {
        val changed = libraries.reorderShelf(message.accountId, message.shelfId, message.itemIds)
        ReorderShelfResponse { change = changed.toProto() }
    }

    override suspend fun removeItem(message: RemoveItemRequest): RemoveItemResponse = answer {
        val changed = libraries.removeItem(message.accountId, message.itemId)
        RemoveItemResponse { change = changed.toProto() }
    }

    override suspend fun putInCrate(message: PutInCrateRequest): PutInCrateResponse = answer {
        val changed = libraries.putInCrate(message.accountId, message.itemId, message.expectedCrateIds)
        PutInCrateResponse { change = changed.toProto() }
    }

    override suspend fun emptyCrate(message: EmptyCrateRequest): EmptyCrateResponse = answer {
        val changed = libraries.emptyCrate(message.accountId, message.itemIds)
        EmptyCrateResponse { change = changed.toProto() }
    }

    override suspend fun setStatus(message: SetStatusRequest): SetStatusResponse = answer {
        val changed = libraries.setStatus(message.accountId, message.itemId, message.status.toCore())
        SetStatusResponse { change = changed.toProto() }
    }

    override suspend fun setFormat(message: SetFormatRequest): SetFormatResponse = answer {
        val format = if (message.presence.hasFormat) message.format.toCore() else null
        val changed = libraries.setFormat(message.accountId, message.itemId, format)
        SetFormatResponse { change = changed.toProto() }
    }

    override suspend fun setOpinion(message: SetOpinionRequest): SetOpinionResponse = answer {
        val values = if (message.presence.hasOpinion) message.opinion.toCore() else OpinionValues(ratingQuarters = null, review = null)
        val shown = if (message.presence.hasShown) message.shown.toCore() else OpinionValues(ratingQuarters = null, review = null)
        val changed = libraries.setOpinion(message.accountId, message.itemId, values, opinionOf(shown.ratingQuarters, shown.review))
        SetOpinionResponse { change = changed.toProto() }
    }

    override suspend fun setPrivateNotes(message: SetPrivateNotesRequest): SetPrivateNotesResponse = answer {
        val text = if (message.presence.hasPrivateNotes) message.privateNotes else null
        val shown = if (message.presence.hasShown) message.shown else null
        val changed = libraries.setPrivateNotes(message.accountId, message.itemId, text, shown)
        SetPrivateNotesResponse { change = changed.toProto() }
    }

    override suspend fun addRead(message: AddReadRequest): AddReadResponse = answer {
        val created = libraries.addRead(message.accountId, message.itemId, message.content.toCore())
        AddReadResponse {
            readId = created.id.toString()
            change = created.change.toProto()
        }
    }

    override suspend fun updateRead(message: UpdateReadRequest): UpdateReadResponse = answer {
        val changed = libraries.updateRead(message.accountId, message.readId, message.content.toCore(), message.shown.toCore())
        UpdateReadResponse { change = changed.toProto() }
    }

    override suspend fun crossOutRead(message: CrossOutReadRequest): CrossOutReadResponse = answer {
        val changed = libraries.crossOutRead(message.accountId, message.readId)
        CrossOutReadResponse { change = changed.toProto() }
    }

    override suspend fun restoreLine(message: RestoreLineRequest): RestoreLineResponse = answer {
        val changed = libraries.restoreLine(message.accountId, message.lineId)
        RestoreLineResponse { change = changed.toProto() }
    }

    override suspend fun rubOutLine(message: RubOutLineRequest): RubOutLineResponse = answer {
        val changed = libraries.rubOutLine(message.accountId, message.lineId)
        RubOutLineResponse { change = changed.toProto() }
    }

    override suspend fun createShelf(message: CreateShelfRequest): CreateShelfResponse = answer {
        val created = libraries.createShelf(message.accountId, message.wing.toCore(), message.name, message.index)
        CreateShelfResponse {
            shelfId = created.id.toString()
            change = created.change.toProto()
        }
    }

    override suspend fun renameShelf(message: RenameShelfRequest): RenameShelfResponse = answer {
        val changed = libraries.renameShelf(message.accountId, message.shelfId, message.name)
        RenameShelfResponse { change = changed.toProto() }
    }

    override suspend fun moveShelf(message: MoveShelfRequest): MoveShelfResponse = answer {
        val changed = libraries.moveShelf(message.accountId, message.shelfId, message.index)
        MoveShelfResponse { change = changed.toProto() }
    }

    override suspend fun deleteShelf(message: DeleteShelfRequest): DeleteShelfResponse = answer {
        val target = if (message.presence.hasMoveItemsToShelfId) message.moveItemsToShelfId else null
        val changed = libraries.deleteShelf(message.accountId, message.shelfId, target, message.expectedOldShelfIds)
        DeleteShelfResponse { change = changed.toProto() }
    }

    override suspend fun restoreShelf(message: RestoreShelfRequest): RestoreShelfResponse = answer {
        val index = if (message.presence.hasIndex) message.index else null
        val changed = libraries.restoreShelf(message.accountId, message.oldShelfId, index, message.expectedOldShelfIds)
        RestoreShelfResponse { change = changed.toProto() }
    }

    override suspend fun deleteOldShelf(message: DeleteOldShelfRequest): DeleteOldShelfResponse = answer {
        val changed = libraries.deleteOldShelf(message.accountId, message.oldShelfId, message.expectedOldShelfIds)
        DeleteOldShelfResponse { change = changed.toProto() }
    }

    override suspend fun restoreShelfOrder(message: RestoreShelfOrderRequest): RestoreShelfOrderResponse = answer {
        val changed = libraries.restoreShelfOrder(message.accountId, message.shelfId)
        RestoreShelfOrderResponse { change = changed.toProto() }
    }

    override suspend fun createCustomStatus(message: CreateCustomStatusRequest): CreateCustomStatusResponse = answer {
        val created = libraries.createCustomStatus(message.accountId, message.wing.toCore(), message.name, message.color)
        CreateCustomStatusResponse {
            statusId = created.id.toString()
            change = created.change.toProto()
        }
    }

    override suspend fun updateCustomStatus(message: UpdateCustomStatusRequest): UpdateCustomStatusResponse = answer {
        val changed = libraries.updateCustomStatus(message.accountId, message.statusId, message.name, message.color)
        UpdateCustomStatusResponse { change = changed.toProto() }
    }

    override suspend fun deleteCustomStatus(message: DeleteCustomStatusRequest): DeleteCustomStatusResponse = answer {
        val changed = libraries.deleteCustomStatus(
            message.accountId, message.statusId, message.replacement.toCore(), message.expectedCutStatusIds,
        )
        DeleteCustomStatusResponse { change = changed.toProto() }
    }

    override suspend fun restoreCustomStatus(message: RestoreCustomStatusRequest): RestoreCustomStatusResponse = answer {
        val changed = libraries.restoreCustomStatus(message.accountId, message.cutStatusId, message.expectedCutStatusIds)
        RestoreCustomStatusResponse { change = changed.toProto() }
    }

    override suspend fun deleteCutStatus(message: DeleteCutStatusRequest): DeleteCutStatusResponse = answer {
        val changed = libraries.deleteCutStatus(message.accountId, message.cutStatusId, message.expectedCutStatusIds)
        DeleteCutStatusResponse { change = changed.toProto() }
    }
}
