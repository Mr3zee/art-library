package io.github.mr3zee.artlibrary.library.grpc

import io.github.mr3zee.artlibrary.library.collection.EndedOpinion
import io.github.mr3zee.artlibrary.library.collection.Libraries
import io.github.mr3zee.artlibrary.library.collection.OpinionValues
import io.github.mr3zee.artlibrary.library.collection.bringBackDelivery
import io.github.mr3zee.artlibrary.library.collection.createDelivery
import io.github.mr3zee.artlibrary.library.collection.dropDeliveryLines
import io.github.mr3zee.artlibrary.library.collection.finishDelivery
import io.github.mr3zee.artlibrary.library.collection.opinionOf
import io.github.mr3zee.artlibrary.library.collection.postponeDelivery
import io.github.mr3zee.artlibrary.library.collection.settleDeliveryLines
import io.github.mr3zee.artlibrary.library.collection.stopDelivery
import io.github.mr3zee.artlibrary.library.collection.takeFromDelivery
import io.github.mr3zee.artlibrary.library.v1.AddItemRequest
import io.github.mr3zee.artlibrary.library.v1.AddItemResponse
import io.github.mr3zee.artlibrary.library.v1.AddExperienceRequest
import io.github.mr3zee.artlibrary.library.v1.AddExperienceResponse
import io.github.mr3zee.artlibrary.library.v1.BringBackDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.BringBackDeliveryResponse
import io.github.mr3zee.artlibrary.library.v1.CreateCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.CreateCustomStatusResponse
import io.github.mr3zee.artlibrary.library.v1.CreateDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.CreateDeliveryResponse
import io.github.mr3zee.artlibrary.library.v1.CreateShelfRequest
import io.github.mr3zee.artlibrary.library.v1.CreateShelfResponse
import io.github.mr3zee.artlibrary.library.v1.CrossOutExperienceRequest
import io.github.mr3zee.artlibrary.library.v1.CrossOutExperienceResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteCustomStatusResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteCutStatusRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteCutStatusResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteOldShelfRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteOldShelfResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteShelfRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteShelfResponse
import io.github.mr3zee.artlibrary.library.v1.DropDeliveryLinesRequest
import io.github.mr3zee.artlibrary.library.v1.DropDeliveryLinesResponse
import io.github.mr3zee.artlibrary.library.v1.EmptyCrateRequest
import io.github.mr3zee.artlibrary.library.v1.EmptyCrateResponse
import io.github.mr3zee.artlibrary.library.v1.FinishDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.FinishDeliveryResponse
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
import io.github.mr3zee.artlibrary.library.v1.PostponeDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.PostponeDeliveryResponse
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
import io.github.mr3zee.artlibrary.library.v1.SetCoverCropsRequest
import io.github.mr3zee.artlibrary.library.v1.SetCoverCropsResponse
import io.github.mr3zee.artlibrary.library.v1.SetEpisodesSeenRequest
import io.github.mr3zee.artlibrary.library.v1.SetEpisodesSeenResponse
import io.github.mr3zee.artlibrary.library.v1.SetFormatRequest
import io.github.mr3zee.artlibrary.library.v1.SetFormatResponse
import io.github.mr3zee.artlibrary.library.v1.SetHoldingsRequest
import io.github.mr3zee.artlibrary.library.v1.SetHoldingsResponse
import io.github.mr3zee.artlibrary.library.v1.SetOpinionRequest
import io.github.mr3zee.artlibrary.library.v1.SetOpinionResponse
import io.github.mr3zee.artlibrary.library.v1.SetPrivateNotesRequest
import io.github.mr3zee.artlibrary.library.v1.SetPrivateNotesResponse
import io.github.mr3zee.artlibrary.library.v1.SetStatusRequest
import io.github.mr3zee.artlibrary.library.v1.SetStatusResponse
import io.github.mr3zee.artlibrary.library.v1.SetTotalMinutesRequest
import io.github.mr3zee.artlibrary.library.v1.SetTotalMinutesResponse
import io.github.mr3zee.artlibrary.library.v1.SettleDeliveryLinesRequest
import io.github.mr3zee.artlibrary.library.v1.SettleDeliveryLinesResponse
import io.github.mr3zee.artlibrary.library.v1.StopDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.StopDeliveryResponse
import io.github.mr3zee.artlibrary.library.v1.TakeFromDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.TakeFromDeliveryResponse
import io.github.mr3zee.artlibrary.library.v1.UpdateCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateCustomStatusResponse
import io.github.mr3zee.artlibrary.library.v1.UpdateExperienceRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateExperienceResponse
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
            cart = library.cart.toCart(library.cartTrays)
            items = library.items.map { it.toProto() }
            customStatuses = library.customStatuses.toProto()
            revision = library.revision
            accountId = library.accountId.toString()
            crate = library.crate.toCrate()
            oldShelves = library.oldShelves.toOldShelves()
            cutStatuses = library.cutStatuses.toCutStatuses()
            wing = library.wing.toProto()
            deliveries = library.deliveries.map { it.toProto() }
        }
    }

    override suspend fun addItem(message: AddItemRequest): AddItemResponse = answer {
        val created = libraries.addItem(
            message.accountId, message.kind.toCore(), message.recordId, message.target.toCore(),
            edition = if (message.presence.hasEdition) message.edition.toCore() else null,
        )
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
        val season = if (message.presence.hasSeason) message.season else null
        val changed = libraries.setOpinion(message.accountId, message.itemId, season, values, opinionOf(shown.ratingQuarters, shown.review))
        SetOpinionResponse { change = changed.toProto() }
    }

    override suspend fun setPrivateNotes(message: SetPrivateNotesRequest): SetPrivateNotesResponse = answer {
        val text = if (message.presence.hasPrivateNotes) message.privateNotes else null
        val shown = if (message.presence.hasShown) message.shown else null
        val season = if (message.presence.hasSeason) message.season else null
        val changed = libraries.setPrivateNotes(message.accountId, message.itemId, season, text, shown)
        SetPrivateNotesResponse { change = changed.toProto() }
    }

    override suspend fun addExperience(message: AddExperienceRequest): AddExperienceResponse = answer {
        val season = if (message.presence.hasSeason) message.season else null
        val shown = if (message.presence.hasShownOpinion) message.shownOpinion.toCore().run { opinionOf(ratingQuarters, review) } else null
        val ended = if (message.endsOpinion) EndedOpinion(shown) else null
        val created = libraries.addExperience(message.accountId, message.itemId, season, message.content.toCore(), ended)
        AddExperienceResponse {
            experienceId = created.id.toString()
            change = created.change.toProto()
        }
    }

    override suspend fun updateExperience(message: UpdateExperienceRequest): UpdateExperienceResponse = answer {
        val changed = libraries.updateExperience(message.accountId, message.experienceId, message.content.toCore(), message.shown.toCore())
        UpdateExperienceResponse { change = changed.toProto() }
    }

    override suspend fun crossOutExperience(message: CrossOutExperienceRequest): CrossOutExperienceResponse = answer {
        val changed = libraries.crossOutExperience(message.accountId, message.experienceId)
        CrossOutExperienceResponse { change = changed.toProto() }
    }

    override suspend fun setEpisodesSeen(message: SetEpisodesSeenRequest): SetEpisodesSeenResponse = answer {
        val changed = libraries.setEpisodesSeen(message.accountId, message.itemId, message.season, message.episodes, message.shownEpisodes)
        SetEpisodesSeenResponse { change = changed.toProto() }
    }

    override suspend fun setTotalMinutes(message: SetTotalMinutesRequest): SetTotalMinutesResponse = answer {
        val minutes = if (message.presence.hasTotalMinutes) message.totalMinutes else null
        val shown = if (message.presence.hasShownTotalMinutes) message.shownTotalMinutes else null
        val changed = libraries.setTotalMinutes(message.accountId, message.itemId, minutes, shown)
        SetTotalMinutesResponse { change = changed.toProto() }
    }

    override suspend fun setHoldings(message: SetHoldingsRequest): SetHoldingsResponse = answer {
        val changed = libraries.setCopies(message.accountId, message.itemId, message.copies.toCore(), message.shown.toCore())
        SetHoldingsResponse { change = changed.toProto() }
    }

    override suspend fun setCoverCrops(message: SetCoverCropsRequest): SetCoverCropsResponse = answer {
        val changed = libraries.setCoverCrops(message.accountId, message.itemId, if (message.presence.hasCrops) message.crops.toCore() else null)
        SetCoverCropsResponse { change = changed.toProto() }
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

    override suspend fun createDelivery(message: CreateDeliveryRequest): CreateDeliveryResponse = answer {
        val created = libraries.createDelivery(message.accountId, message.wing.toCore(), message.key, message.lines)
        CreateDeliveryResponse {
            deliveryId = created.id.toString()
            change = created.change.toProto()
        }
    }

    override suspend fun settleDeliveryLines(message: SettleDeliveryLinesRequest): SettleDeliveryLinesResponse = answer {
        val changed = libraries.settleDeliveryLines(message.accountId, message.deliveryId, message.changes.map { it.toCore() })
        SettleDeliveryLinesResponse { change = changed.toProto() }
    }

    override suspend fun takeFromDelivery(message: TakeFromDeliveryRequest): TakeFromDeliveryResponse = answer {
        val taken = libraries.takeFromDelivery(
            message.accountId, message.deliveryId, message.lineIds, message.target.toCore(canBeCrate = true), message.trays, message.canComeBack,
        )
        TakeFromDeliveryResponse {
            change = taken.change.toProto()
            skippedLineIds = taken.skippedLineIds.map { it.toString() }
        }
    }

    override suspend fun dropDeliveryLines(message: DropDeliveryLinesRequest): DropDeliveryLinesResponse = answer {
        val changed = libraries.dropDeliveryLines(message.accountId, message.deliveryId, message.lineIds)
        DropDeliveryLinesResponse { change = changed.toProto() }
    }

    override suspend fun stopDelivery(message: StopDeliveryRequest): StopDeliveryResponse = answer {
        val changed = libraries.stopDelivery(message.accountId, message.deliveryId)
        StopDeliveryResponse { change = changed.toProto() }
    }

    override suspend fun postponeDelivery(message: PostponeDeliveryRequest): PostponeDeliveryResponse = answer {
        val changed = libraries.postponeDelivery(message.accountId, message.deliveryId)
        PostponeDeliveryResponse { change = changed.toProto() }
    }

    override suspend fun bringBackDelivery(message: BringBackDeliveryRequest): BringBackDeliveryResponse = answer {
        val changed = libraries.bringBackDelivery(message.accountId, message.deliveryId)
        BringBackDeliveryResponse { change = changed.toProto() }
    }

    override suspend fun finishDelivery(message: FinishDeliveryRequest): FinishDeliveryResponse = answer {
        val changed = libraries.finishDelivery(message.accountId, message.deliveryId)
        FinishDeliveryResponse { change = changed.toProto() }
    }
}
