package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.library.v1.AddExperienceRequest
import io.github.mr3zee.artlibrary.library.v1.AddExperienceResponse
import io.github.mr3zee.artlibrary.library.v1.AddItemRequest
import io.github.mr3zee.artlibrary.library.v1.AddItemResponse
import io.github.mr3zee.artlibrary.library.v1.BookFormat
import io.github.mr3zee.artlibrary.library.v1.BringBackDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.Copies
import io.github.mr3zee.artlibrary.library.v1.CoverCrop
import io.github.mr3zee.artlibrary.library.v1.CoverCrops
import io.github.mr3zee.artlibrary.library.v1.FrontCrop
import io.github.mr3zee.artlibrary.library.v1.CratedItem
import io.github.mr3zee.artlibrary.library.v1.CreateCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.CreateCustomStatusResponse
import io.github.mr3zee.artlibrary.library.v1.CreateDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.CreateDeliveryResponse
import io.github.mr3zee.artlibrary.library.v1.CreateShelfRequest
import io.github.mr3zee.artlibrary.library.v1.CreateShelfResponse
import io.github.mr3zee.artlibrary.library.v1.CrossOutExperienceRequest
import io.github.mr3zee.artlibrary.library.v1.CustomStatus
import io.github.mr3zee.artlibrary.library.v1.CutStatus
import io.github.mr3zee.artlibrary.library.v1.DeleteCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteCutStatusRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteOldShelfRequest
import io.github.mr3zee.artlibrary.library.v1.DeleteShelfRequest
import io.github.mr3zee.artlibrary.library.v1.Delivery
import io.github.mr3zee.artlibrary.library.v1.DeliveryLine
import io.github.mr3zee.artlibrary.library.v1.DeliveryLineChange
import io.github.mr3zee.artlibrary.library.v1.DeliveryLineResult
import io.github.mr3zee.artlibrary.library.v1.DeliveryNotAvailable
import io.github.mr3zee.artlibrary.library.v1.DeliveryNotFound
import io.github.mr3zee.artlibrary.library.v1.DeliveryRecord
import io.github.mr3zee.artlibrary.library.v1.DropDeliveryLinesRequest
import io.github.mr3zee.artlibrary.library.v1.EmptyCrateRequest
import io.github.mr3zee.artlibrary.library.v1.ExperienceContent
import io.github.mr3zee.artlibrary.library.v1.FaceOut
import io.github.mr3zee.artlibrary.library.v1.FinishDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.GameCopy
import io.github.mr3zee.artlibrary.library.v1.GetLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.GetLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.Holding
import io.github.mr3zee.artlibrary.library.v1.InCrate
import io.github.mr3zee.artlibrary.library.v1.Item
import io.github.mr3zee.artlibrary.library.v1.ItemKind
import io.github.mr3zee.artlibrary.library.v1.ItemStatus
import io.github.mr3zee.artlibrary.library.v1.LibraryChange
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.ListWingsRequest
import io.github.mr3zee.artlibrary.library.v1.MoveItemRequest
import io.github.mr3zee.artlibrary.library.v1.MoveShelfRequest
import io.github.mr3zee.artlibrary.library.v1.NewStack
import io.github.mr3zee.artlibrary.library.v1.OldShelf
import io.github.mr3zee.artlibrary.library.v1.OnCart
import io.github.mr3zee.artlibrary.library.v1.OpenWingRequest
import io.github.mr3zee.artlibrary.library.v1.OpenedWing
import io.github.mr3zee.artlibrary.library.v1.Opinion
import io.github.mr3zee.artlibrary.library.v1.OwnPlatform
import io.github.mr3zee.artlibrary.library.v1.Place
import io.github.mr3zee.artlibrary.library.v1.PlayExtent
import io.github.mr3zee.artlibrary.library.v1.Pose
import io.github.mr3zee.artlibrary.library.v1.PostponeDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.PutInCrateRequest
import io.github.mr3zee.artlibrary.library.v1.RemoveItemRequest
import io.github.mr3zee.artlibrary.library.v1.RenameShelfRequest
import io.github.mr3zee.artlibrary.library.v1.ReorderShelfRequest
import io.github.mr3zee.artlibrary.library.v1.ReorderWingsRequest
import io.github.mr3zee.artlibrary.library.v1.RestoreCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.RestoreLineRequest
import io.github.mr3zee.artlibrary.library.v1.RestoreShelfOrderRequest
import io.github.mr3zee.artlibrary.library.v1.RestoreShelfRequest
import io.github.mr3zee.artlibrary.library.v1.RubOutLineRequest
import io.github.mr3zee.artlibrary.library.v1.SetCoverCropsRequest
import io.github.mr3zee.artlibrary.library.v1.SetEpisodesSeenRequest
import io.github.mr3zee.artlibrary.library.v1.SetFormatRequest
import io.github.mr3zee.artlibrary.library.v1.SetHoldingsRequest
import io.github.mr3zee.artlibrary.library.v1.SetOpinionRequest
import io.github.mr3zee.artlibrary.library.v1.SetPrivateNotesRequest
import io.github.mr3zee.artlibrary.library.v1.SetStatusRequest
import io.github.mr3zee.artlibrary.library.v1.SetTotalMinutesRequest
import io.github.mr3zee.artlibrary.library.v1.SettleDeliveryLinesRequest
import io.github.mr3zee.artlibrary.library.v1.Shelf
import io.github.mr3zee.artlibrary.library.v1.Standing
import io.github.mr3zee.artlibrary.library.v1.StopDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.TakeFromDeliveryRequest
import io.github.mr3zee.artlibrary.library.v1.TakeFromDeliveryResponse
import io.github.mr3zee.artlibrary.library.v1.Target
import io.github.mr3zee.artlibrary.library.v1.Tray
import io.github.mr3zee.artlibrary.library.v1.UpdateCustomStatusRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateExperienceRequest
import io.github.mr3zee.artlibrary.library.v1.Venue
import io.github.mr3zee.artlibrary.library.v1.VideoMedium
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.uuid.Uuid

val CART = Place { kind = Place.Kind.Cart(OnCart {}) }

fun shelf(id: String) = Place { kind = Place.Kind.ShelfId(id) }

fun builtIn(status: BuiltInStatus) = ItemStatus { kind = ItemStatus.Kind.BuiltIn(status) }

fun custom(id: String) = ItemStatus { kind = ItemStatus.Kind.CustomStatusId(id) }

fun content(
    date: String?,
    ratingQuarters: Int? = null,
    review: String? = null,
    venue: Venue? = null,
    extent: PlayExtent? = null,
    minutes: Int? = null,
) = ExperienceContent {
    date?.let { this.date = it }
    ratingQuarters?.let { this.ratingQuarters = it }
    review?.let { this.review = it }
    venue?.let { this.venue = it }
    extent?.let { this.extent = it }
    minutes?.let { this.minutes = it }
}

fun gameCopy(platform: String, case: String, store: String? = null, own: Pair<String, String>? = null) = GameCopy {
    this.platform = platform
    caseFamily = case
    store?.let { this.store = it }
    own?.let { (name, code) ->
        ownPlatform = OwnPlatform {
            this.name = name
            this.code = code
        }
    }
}

fun videos(vararg media: VideoMedium) = Copies { holdings = media.map { Holding { kind = Holding.Kind.Video(it) } } }

fun games(edition: GameCopy?, vararg others: GameCopy) = Copies {
    edition?.let { this.edition = it }
    holdings = others.map { Holding { kind = Holding.Kind.Game(it) } }
}

fun Item.copies() = Copies {
    if (this@copies.presence.hasEdition) edition = this@copies.edition
    holdings = this@copies.holdings
}

fun crop(left: Int, top: Int, height: Int) = CoverCrop {
    this.left = left
    this.top = top
    this.height = height
}

fun front(middleX: Int, middleY: Int, size: Int) = FrontCrop {
    this.middleX = middleX
    this.middleY = middleY
    this.size = size
}

fun crops(
    standing: CoverCrop? = null, lying: CoverCrop? = null, poster: CoverCrop? = null, front: FrontCrop? = null, key: String = "cover-1",
) = CoverCrops {
    coverKey = key
    standing?.let { this.standing = it }
    lying?.let { this.lying = it }
    poster?.let { this.poster = it }
    front?.let { this.front = it }
}

fun opinion(ratingQuarters: Int? = null, review: String? = null) = Opinion {
    ratingQuarters?.let { this.ratingQuarters = it }
    review?.let { this.review = it }
}

fun target(place: Place, index: Int, pose: Pose? = null, tray: Tray? = null) = Target {
    this.place = place
    this.index = index
    pose?.let { this.pose = it }
    tray?.let { this.tray = it }
}

/** @param crossing the last items of the tray that go to the next one */
fun tray(number: Int, opened: Int? = null, crossing: List<String> = emptyList()) = Tray {
    this.number = number
    opened?.let { this.opened = it }
    crossingItemIds = crossing
}

val STANDING = Pose { kind = Pose.Kind.Standing(Standing {}) }

val NEW_STACK = Pose { kind = Pose.Kind.NewStack(NewStack {}) }

val FACE_OUT = Pose { kind = Pose.Kind.FaceOut(FaceOut {}) }

fun onStackOf(item: String) = Pose { kind = Pose.Kind.StackOfItemId(item) }

/** The first kind of the wing. */
fun kindOf(wing: Wing): ItemKind = when (wing) {
    Wing.BOOKS -> ItemKind.BOOK
    Wing.VIDEO -> ItemKind.FILM
    Wing.GAMES -> ItemKind.GAME
    else -> error("$wing")
}

/** @param season `null` for the complete work */
fun Item.opinionOf(season: Int?): Opinion? =
    if (season == null) opinion.takeIf { presence.hasOpinion } else seasons.find { it.season == season }?.run { if (presence.hasOpinion) opinion else null }

/** @param season `null` for the complete work */
fun Item.privateNotesOf(season: Int?): String? =
    if (season == null) privateNotes.takeIf { presence.hasPrivateNotes }
    else seasons.find { it.season == season }?.run { if (presence.hasPrivateNotes) privateNotes else null }

/** The calls of one account in one wing. */
class AccountCalls(private val service: LibraryService, private val account: String, private val ownWing: Wing = Wing.BOOKS) {
    suspend fun wings(): List<OpenedWing> = service.listWings(ListWingsRequest { accountId = account }).wings

    suspend fun openableWings(): List<Wing> = service.listWings(ListWingsRequest { accountId = account }).openableWings

    suspend fun openWing(opened: Wing = ownWing): List<OpenedWing> = service.openWing(OpenWingRequest {
        accountId = account
        wing = opened
    }).wings

    suspend fun reorderWings(order: List<Wing>): List<OpenedWing> = service.reorderWings(ReorderWingsRequest {
        accountId = account
        wings = order
    }).wings

    suspend fun get(): GetLibraryResponse = service.getLibrary(GetLibraryRequest {
        accountId = account
        wing = ownWing
    })

    suspend fun addItem(
        place: Place,
        index: Int,
        record: String = Uuid.random().toString(),
        itemKind: ItemKind = kindOf(ownWing),
        pose: Pose? = null,
        shownEdition: GameCopy? = null,
        tray: Tray? = null,
    ): AddItemResponse =
        service.addItem(AddItemRequest {
            accountId = account
            kind = itemKind
            recordId = record
            target = target(place, index, pose, tray)
            shownEdition?.let { edition = it }
        })

    suspend fun moveItem(item: String, place: Place, index: Int, pose: Pose? = null, tray: Tray? = null): LibraryChange =
        service.moveItem(MoveItemRequest {
            accountId = account
            itemId = item
            target = target(place, index, pose, tray)
        }).change

    suspend fun removeItem(item: String): LibraryChange = service.removeItem(RemoveItemRequest {
        accountId = account
        itemId = item
    }).change

    /** Deletes an item from each place: through the crate, or out of it. */
    suspend fun deleteItem(item: String): LibraryChange {
        if (get().crate.items.none { it.item.id == item }) putInCrate(item)
        return emptyCrate(listOf(item))
    }

    /** @param expected the items that the client knows. Without a value, the call first reads them. */
    suspend fun putInCrate(item: String, expected: List<String>? = null): LibraryChange {
        val known = expected ?: get().crate.items.map { it.item.id }
        return service.putInCrate(PutInCrateRequest {
            accountId = account
            itemId = item
            expectedCrateIds = known
        }).change
    }

    suspend fun emptyCrate(items: List<String>): LibraryChange = service.emptyCrate(EmptyCrateRequest {
        accountId = account
        itemIds = items
    }).change

    suspend fun setStatus(item: String, value: ItemStatus): LibraryChange = service.setStatus(SetStatusRequest {
        accountId = account
        itemId = item
        status = value
    }).change

    suspend fun setFormat(item: String, value: BookFormat?): LibraryChange = service.setFormat(SetFormatRequest {
        accountId = account
        itemId = item
        value?.let { format = it }
    }).change

    /** The three saves of a text tell the server what the client showed before. Without a value for it, the call first reads the text of now. */
    suspend fun setOpinion(item: String, value: Opinion?, ofSeason: Int? = null): LibraryChange =
        setOpinion(item, value, seen = findItem { it.id == item }?.opinionOf(ofSeason), ofSeason)

    suspend fun setOpinion(item: String, value: Opinion?, seen: Opinion?, ofSeason: Int? = null): LibraryChange = service.setOpinion(SetOpinionRequest {
        accountId = account
        itemId = item
        ofSeason?.let { season = it }
        value?.let { opinion = it }
        seen?.let { shown = it }
    }).change

    suspend fun setPrivateNotes(item: String, value: String?, ofSeason: Int? = null): LibraryChange =
        setPrivateNotes(item, value, seen = findItem { it.id == item }?.privateNotesOf(ofSeason), ofSeason)

    suspend fun setPrivateNotes(
        item: String,
        value: String?,
        seen: String?,
        ofSeason: Int? = null,
    ): LibraryChange = service.setPrivateNotes(SetPrivateNotesRequest {
        accountId = account
        itemId = item
        ofSeason?.let { season = it }
        value?.let { privateNotes = it }
        seen?.let { shown = it }
    }).change

    private suspend fun findItem(isWanted: (Item) -> Boolean): Item? = get().run { items + crate.items.map { it.item } }.find(isWanted)

    suspend fun addRead(item: String, read: ExperienceContent, ofSeason: Int? = null): AddExperienceResponse =
        service.addExperience(AddExperienceRequest {
            accountId = account
            itemId = item
            content = read
            ofSeason?.let { season = it }
        })

    /** The opinion becomes the experience. */
    suspend fun finishOpinion(item: String, read: ExperienceContent, seen: Opinion?, ofSeason: Int? = null): AddExperienceResponse =
        service.addExperience(AddExperienceRequest {
            accountId = account
            itemId = item
            content = read
            ofSeason?.let { season = it }
            endsOpinion = true
            seen?.let { shownOpinion = it }
        })

    suspend fun setEpisodes(item: String, ofSeason: Int, number: Int, seen: Int): LibraryChange = service.setEpisodesSeen(SetEpisodesSeenRequest {
        accountId = account
        itemId = item
        season = ofSeason
        episodes = number
        shownEpisodes = seen
    }).change

    suspend fun setTotalMinutes(item: String, minutes: Int?, seen: Int?): LibraryChange = service.setTotalMinutes(SetTotalMinutesRequest {
        accountId = account
        itemId = item
        minutes?.let { totalMinutes = it }
        seen?.let { shownTotalMinutes = it }
    }).change

    suspend fun setCopies(item: String, value: Copies, seen: Copies): LibraryChange = service.setHoldings(SetHoldingsRequest {
        accountId = account
        itemId = item
        copies = value
        shown = seen
    }).change

    suspend fun setCrops(item: String, value: CoverCrops?): LibraryChange = service.setCoverCrops(SetCoverCropsRequest {
        accountId = account
        itemId = item
        value?.let { crops = it }
    }).change

    suspend fun updateRead(read: String, value: ExperienceContent): LibraryChange {
        val old = findItem { item -> item.experiences.any { it.id == read } }?.experiences?.single { it.id == read }
        return updateRead(read, value, seen = old?.content ?: ExperienceContent {})
    }

    suspend fun updateRead(read: String, value: ExperienceContent, seen: ExperienceContent): LibraryChange = service.updateExperience(UpdateExperienceRequest {
        accountId = account
        experienceId = read
        content = value
        shown = seen
    }).change

    suspend fun crossOutRead(read: String): LibraryChange = service.crossOutExperience(CrossOutExperienceRequest {
        accountId = account
        experienceId = read
    }).change

    suspend fun restoreLine(line: String): LibraryChange = service.restoreLine(RestoreLineRequest {
        accountId = account
        lineId = line
    }).change

    suspend fun rubOutLine(line: String): LibraryChange = service.rubOutLine(RubOutLineRequest {
        accountId = account
        lineId = line
    }).change

    suspend fun createShelf(shelfName: String, position: Int): CreateShelfResponse =
        service.createShelf(CreateShelfRequest {
            accountId = account
            wing = ownWing
            name = shelfName
            index = position
        })

    suspend fun renameShelf(shelf: String, newName: String): LibraryChange = service.renameShelf(RenameShelfRequest {
        accountId = account
        shelfId = shelf
        name = newName
    }).change

    suspend fun moveShelf(shelf: String, position: Int): LibraryChange = service.moveShelf(MoveShelfRequest {
        accountId = account
        shelfId = shelf
        index = position
    }).change

    suspend fun reorderShelf(shelf: String, items: List<String>): LibraryChange =
        service.reorderShelf(ReorderShelfRequest {
            accountId = account
            shelfId = shelf
            itemIds = items
        }).change

    suspend fun restoreOrder(shelf: String): LibraryChange = service.restoreShelfOrder(RestoreShelfOrderRequest {
        accountId = account
        shelfId = shelf
    }).change

    /** @param expected the old shelves that the client knows. Without a value, the call first reads them. */
    suspend fun deleteShelf(shelf: String, moveItemsTo: String? = null, expected: List<String>? = null): LibraryChange {
        val known = expected ?: oldShelves()
        return service.deleteShelf(DeleteShelfRequest {
            accountId = account
            shelfId = shelf
            moveItemsTo?.let { moveItemsToShelfId = it }
            expectedOldShelfIds = known
        }).change
    }

    suspend fun restoreShelf(oldShelf: String, position: Int? = null, expected: List<String>? = null): LibraryChange {
        val known = expected ?: oldShelves()
        return service.restoreShelf(RestoreShelfRequest {
            accountId = account
            oldShelfId = oldShelf
            position?.let { index = it }
            expectedOldShelfIds = known
        }).change
    }

    suspend fun deleteOldShelf(oldShelf: String, expected: List<String>? = null): LibraryChange {
        val known = expected ?: oldShelves()
        return service.deleteOldShelf(DeleteOldShelfRequest {
            accountId = account
            oldShelfId = oldShelf
            expectedOldShelfIds = known
        }).change
    }

    /** An unknown account has none. */
    private suspend fun oldShelves(): List<String> = runCatching { get().oldShelves.shelves.map { it.id } }.getOrDefault(emptyList())
    private suspend fun cutStatuses(): List<String> = runCatching { get().cutStatuses.statuses.map { it.id } }.getOrDefault(emptyList())

    suspend fun createStatus(statusName: String, statusColor: String): CreateCustomStatusResponse =
        service.createCustomStatus(CreateCustomStatusRequest {
            accountId = account
            wing = ownWing
            name = statusName
            color = statusColor
        })

    suspend fun updateStatus(status: String, newName: String, newColor: String): LibraryChange =
        service.updateCustomStatus(UpdateCustomStatusRequest {
            accountId = account
            statusId = status
            name = newName
            color = newColor
        }).change

    /** @param expected the cut statuses that the client knows. Without a value, the call first reads them. */
    suspend fun deleteStatus(status: String, value: BuiltInStatus, expected: List<String>? = null): LibraryChange {
        val known = expected ?: cutStatuses()
        return service.deleteCustomStatus(DeleteCustomStatusRequest {
            accountId = account
            statusId = status
            replacement = value
            expectedCutStatusIds = known
        }).change
    }

    suspend fun restoreStatus(cutStatus: String, expected: List<String>? = null): LibraryChange {
        val known = expected ?: cutStatuses()
        return service.restoreCustomStatus(RestoreCustomStatusRequest {
            accountId = account
            cutStatusId = cutStatus
            expectedCutStatusIds = known
        }).change
    }

    suspend fun deleteCutStatus(cutStatus: String, expected: List<String>? = null): LibraryChange {
        val known = expected ?: cutStatuses()
        return service.deleteCutStatus(DeleteCutStatusRequest {
            accountId = account
            cutStatusId = cutStatus
            expectedCutStatusIds = known
        }).change
    }

    suspend fun createDelivery(texts: List<String>, clientKey: String = Uuid.random().toString()): CreateDeliveryResponse =
        service.createDelivery(CreateDeliveryRequest {
            accountId = account
            wing = ownWing
            key = clientKey
            lines = texts
        })

    suspend fun settle(delivery: String, vararg lineChanges: DeliveryLineChange): LibraryChange = service.settleDeliveryLines(SettleDeliveryLinesRequest {
        accountId = account
        deliveryId = delivery
        changes = lineChanges.toList()
    }).change

    suspend fun take(
        delivery: String, lines: List<String>, place: Place, index: Int = 0, trays: List<Int> = emptyList(), tray: Tray? = null, canComeBack: Boolean = false,
    ): TakeFromDeliveryResponse = service.takeFromDelivery(TakeFromDeliveryRequest {
        accountId = account
        deliveryId = delivery
        lineIds = lines
        target = target(place, index, tray = tray)
        this.trays = trays
        this.canComeBack = canComeBack
    })

    suspend fun drop(delivery: String, lines: List<String>): LibraryChange = service.dropDeliveryLines(DropDeliveryLinesRequest {
        accountId = account
        deliveryId = delivery
        lineIds = lines
    }).change

    suspend fun stopDelivery(delivery: String): LibraryChange = service.stopDelivery(StopDeliveryRequest {
        accountId = account
        deliveryId = delivery
    }).change

    suspend fun postponeDelivery(delivery: String): LibraryChange = service.postponeDelivery(PostponeDeliveryRequest {
        accountId = account
        deliveryId = delivery
    }).change

    suspend fun bringBackDelivery(delivery: String): LibraryChange = service.bringBackDelivery(BringBackDeliveryRequest {
        accountId = account
        deliveryId = delivery
    }).change

    suspend fun finishDelivery(delivery: String): LibraryChange = service.finishDelivery(FinishDeliveryRequest {
        accountId = account
        deliveryId = delivery
    }).change
}

val CRATE = Place { kind = Place.Kind.Crate(InCrate {}) }

/** The catalog found [record] for the text of the line. */
fun found(line: DeliveryLine, record: String = Uuid.random().toString(), itemKind: ItemKind = ItemKind.BOOK) =
    result(line, DeliveryLineResult.Outcome.Found(DeliveryRecord {
        kind = itemKind
        recordId = record
    }))

fun notFound(line: DeliveryLine) = result(line, DeliveryLineResult.Outcome.NotFound(DeliveryNotFound {}))

fun notAvailable(line: DeliveryLine) = result(line, DeliveryLineResult.Outcome.NotAvailable(DeliveryNotAvailable {}))

private fun result(line: DeliveryLine, value: DeliveryLineResult.Outcome) = DeliveryLineChange {
    lineId = line.id
    kind = DeliveryLineChange.Kind.Result(DeliveryLineResult {
        text = line.text
        outcome = value
    })
}

fun correction(line: DeliveryLine, text: String) = DeliveryLineChange {
    lineId = line.id
    kind = DeliveryLineChange.Kind.CorrectedText(text)
}

/** The wing that a client computes from the changes only. */
data class ClientLibrary(
    val wing: Wing,
    val shelves: List<Shelf>,
    val cart: List<String>,
    val items: Map<String, Item>,
    val statuses: List<CustomStatus>,
    val revision: Long,
    val crate: List<CratedItem>,
    val oldShelves: List<OldShelf>,
    val cutStatuses: List<CutStatus>,
    val trays: List<Int>,
    val deliveries: List<Delivery> = emptyList(),
) {
    constructor(library: GetLibraryResponse) : this(
        wing = library.wing,
        shelves = library.shelves,
        cart = library.cart.itemIds,
        items = library.items.associateBy { it.id },
        statuses = library.customStatuses.statuses,
        revision = library.revision,
        crate = library.crate.items,
        oldShelves = library.oldShelves.shelves,
        cutStatuses = library.cutStatuses.statuses,
        trays = library.cart.trays,
        deliveries = library.deliveries,
    ) {
        assertEquals(items.size, library.items.size)
        assertEquals(cart.size, trays.size)
        assertEquals(trays.sorted(), trays)
        assertEquals((shelves.flatMap { it.itemIds } + cart).sorted(), items.keys.sorted())
        assertTrue(crate.all { it.item.id !in items && it.item.place.kind is Place.Kind.Crate })
    }

    fun with(change: LibraryChange): ClientLibrary {
        assertEquals(wing to revision + 1, change.wing to change.revision)
        val byId = (shelves + change.shelves).associateBy { it.id }
        val order = if (change.presence.hasShelfOrder) change.shelfOrder.shelfIds else shelves.map { it.id }
        assertTrue(change.shelves.all { it.id in order })
        val deliveriesById = (deliveries + change.deliveries).associateBy { it.id }
        return ClientLibrary(
            wing = wing,
            shelves = order.map(byId::getValue),
            cart = if (change.presence.hasCart) change.cart.itemIds else cart,
            items = items - change.removedItemIds.toSet() + change.items.associateBy { it.id },
            statuses = if (change.presence.hasCustomStatuses) change.customStatuses.statuses else statuses,
            revision = change.revision,
            crate = if (change.presence.hasCrate) change.crate.items else crate,
            oldShelves = if (change.presence.hasOldShelves) change.oldShelves.shelves else oldShelves,
            cutStatuses = if (change.presence.hasCutStatuses) change.cutStatuses.statuses else cutStatuses,
            trays = if (change.presence.hasCart) change.cart.trays else trays,
            deliveries = if (change.presence.hasDeliveryOrder) change.deliveryOrder.deliveryIds.map(deliveriesById::getValue) else deliveries,
        )
    }
}
