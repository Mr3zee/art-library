package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.api.library.AddItemResponse
import io.github.mr3zee.artlibrary.api.library.AddReadResponse
import io.github.mr3zee.artlibrary.api.library.CratedBook
import io.github.mr3zee.artlibrary.api.library.CreateCustomStatusResponse
import io.github.mr3zee.artlibrary.api.library.CreateShelfResponse
import io.github.mr3zee.artlibrary.api.library.CrossedOutKind
import io.github.mr3zee.artlibrary.api.library.CrossedOutLine
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.FinishOpinionRequest
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemPose
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.SetCopiesRequest
import io.github.mr3zee.artlibrary.api.library.SetCoverCropsRequest
import io.github.mr3zee.artlibrary.api.library.SetEpisodesRequest
import io.github.mr3zee.artlibrary.api.library.SetTotalMinutesRequest
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.UpdateReadRequest
import io.github.mr3zee.artlibrary.api.library.Wings
import io.github.mr3zee.artlibrary.api.library.copies
import io.github.mr3zee.artlibrary.api.library.toApi
import io.github.mr3zee.artlibrary.api.library.toDomain
import io.github.mr3zee.artlibrary.client.library.DeliveryApi
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.github.mr3zee.artlibrary.client.library.TaggedLibrary
import io.github.mr3zee.artlibrary.client.library.WingsApi
import io.github.mr3zee.artlibrary.client.library.afterDeleteOf
import io.github.mr3zee.artlibrary.client.library.itemIds
import io.github.mr3zee.artlibrary.client.library.opinionOf
import io.github.mr3zee.artlibrary.client.library.partialDate
import io.github.mr3zee.artlibrary.client.library.privateNotesOf
import io.github.mr3zee.artlibrary.client.library.progressOf
import io.github.mr3zee.artlibrary.client.library.statusAt
import io.github.mr3zee.artlibrary.client.library.trays
import io.github.mr3zee.artlibrary.client.library.traysAfter
import io.github.mr3zee.artlibrary.client.library.with
import io.github.mr3zee.artlibrary.client.library.withOpinion
import io.github.mr3zee.artlibrary.client.library.withPrivateNotes
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemFact
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.RgbColor
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.afterNewExperience
import io.github.mr3zee.artlibrary.domain.builtInStatusesOf
import io.github.mr3zee.artlibrary.domain.newestDateFirst
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.validateCustomStatusName
import io.github.mr3zee.artlibrary.domain.validateEpisodesSeen
import io.github.mr3zee.artlibrary.domain.validateIndex
import io.github.mr3zee.artlibrary.domain.validatePlayMinutes
import io.github.mr3zee.artlibrary.domain.validatePrivateNotes
import io.github.mr3zee.artlibrary.domain.validateReview
import io.github.mr3zee.artlibrary.domain.validateShelfName
import io.github.mr3zee.artlibrary.domain.wingOf

/** The wings of the account of the session. */
internal class MemoryWingsApi(private val state: MemoryState, private val call: MemoryCalls, private val openWings: Set<Wing>) : WingsApi {
    override suspend fun getWings(): Wings = call { wings(state.session()) }

    override suspend fun openWing(wing: Wing): Wings = call {
        val account = state.session()
        if (wing !in openWings) account.wing(wing)
        account.failIfAsked()
        state.openWing(account, wing)
        wings(account)
    }

    override suspend fun reorderWings(wings: List<Wing>): Wings = call {
        val account = state.session()
        if (wings.sorted() != account.wings.map { it.wing }.sorted()) conflict(ApiErrorCode.WINGS_CHANGED, "Your rooms changed. Try again.")
        account.reorder(wings)
        wings(account)
    }

    private fun wings(account: MemoryAccount): Wings {
        val opened = account.wings.map { it.wing }
        return Wings(opened, Wing.entries.filter { it in openWings && it !in opened })
    }
}

/**
 * Each function first checks the session, then the values, then the IDs, then the state. After the checks,
 * it applies one [MemoryChange]. So a call that fails changes nothing.
 */
internal class MemoryLibraryApi(
    private val state: MemoryState, private val call: MemoryCalls, private val wing: Wing, private val isFailing: () -> Boolean,
) : LibraryApi, DeliveryApi by MemoryDeliveries(state, call, wing) {
    /** Finds the wing of an entity, as the server does. Without the entity, [wing] gives the error. */
    private fun wingWith(isThere: Library.() -> Boolean): MemoryWing {
        val account = state.session()
        return account.wings.find { it.library.isThere() } ?: account.wing(wing)
    }

    private fun wingOfItem(id: String) = wingWith { findItem { it.id == id } != null }
    private fun wingOfRead(id: String) = wingWith { findItem { item -> item.reads.any { it.id == id } } != null }
    private fun wingOfLine(id: String) = wingWith { findItem { item -> item.crossedOut.any { it.id == id } } != null }
    private fun wingOfShelf(id: String) = wingWith { shelves.any { it.id == id } }
    private fun wingOfOldShelf(id: String) = wingWith { oldShelves.any { it.id == id } }
    private fun wingOfStatus(id: String) = wingWith { customStatuses.any { it.id == id } }
    private fun wingOfCutStatus(id: String) = wingWith { cutStatuses.any { it.id == id } }

    override suspend fun loadLibrary(known: String?): TaggedLibrary? = call {
        if (isFailing()) fail(503, ApiErrorCode.SERVICE_UNAVAILABLE, "The library doesn't answer.")
        val own = state.session().wing(wing)
        val library = state.withRecords(own.library)
        val answer = own.tagged?.takeIf { it.library == library } ?: TaggedLibrary(library, "library-${state.nextTag()}")
        own.tagged = answer
        answer.takeIf { it.tag != known }
    }

    override suspend fun addItem(recordId: String, target: ItemTarget, edition: GameCopy?): AddItemResponse = call {
        val account = state.session()
        checkIndex(target.index)
        checkTarget(target)
        val copy = edition?.checked()
        val book = state.editions[recordId]?.edition
        val record = state.records[recordId]
        if (wing == Wing.BOOKS) {
            if (book == null) fail(404, ApiErrorCode.EDITION_NOT_FOUND, "This edition doesn't exist.")
            if (copy != null) badRequest("Only a game has an edition.")
        } else if (record == null || wingOf(record.kind) != wing) notFound("This doesn't exist.")
        else if (copy != null && !ItemFact.EDITION.isOf(record.kind)) badRequest("Only a game has an edition.")
        val session = account.wing(wing)
        val library = session.library
        library.checkPlace(target.place)
        if (library.items.any { it.recordId == recordId }) {
            conflict(ApiErrorCode.ALREADY_IN_LIBRARY, "You have this book already.")
        }
        if (library.crate.any { it.item.recordId == recordId }) {
            conflict(ApiErrorCode.ALREADY_IN_LIBRARY, "You have this book already.", ApiErrorReason.ITEM_IN_CRATE)
        }

        val item = LibraryItem(
            id = state.nextId("item"),
            kind = if (wing == Wing.BOOKS) ItemKind.BOOK else checkNotNull(record).kind,
            recordId = recordId,
            place = target.place,
            status = statusAt(target.place, before = null),
            addedAt = state.clock.now(),
            edition = copy,
        )
        val list = library.idsAt(target.place).inserted(item.id, target.index)
        val change = library.changeLists(mapOf(target.place to list), listOf(library.posed(item, target.pose, list))).copy(cartTrays = library.traysAt(target, list, item.id))
        val kept = session.kept.withoutHandOrders(listOf(target.place))
        val new = if (wing == Wing.BOOKS) change.copy(editions = listOfNotNull(book)) else change.copy(records = listOfNotNull(record?.toApi()))
        val deliveries = library.deliveries.withoutWaiting(item.kind, recordId)
        AddItemResponse(item.id, session.apply(new.copy(deliveries = deliveries), kept))
    }

    override suspend fun moveItem(itemId: String, target: ItemTarget): LibraryChange = call {
        val session = wingOfItem(itemId)
        val library = session.library
        checkIndex(target.index)
        checkTarget(target)
        val item = library.item(itemId)
        library.checkPlace(target.place)
        if (target.place == ItemPlace.Cart) item.checkCanBeWish()

        val status = statusAt(target.place, item.status)
        val source = library.idsAt(item.place) - itemId
        val rest = if (item.place == target.place) source else library.idsAt(target.place)
        val list = rest.inserted(itemId, target.index)
        // For a move inside one list, the second entry replaces the first one.
        val lists = mapOf(item.place to source) + (target.place to list)
        var kept = session.kept
        if (lists.getValue(target.place) != library.idsAt(target.place)) kept = kept.withoutOldShelvesOf(itemId).withoutHandOrders(lists.keys)
        if (status != item.status) kept = kept.withoutCutStatusOf(itemId)
        val change = library.changeLists(lists, listOf(library.posed(item.copy(place = target.place, status = status), target.pose, list)))
        session.apply(if (target.place == ItemPlace.Cart) change.copy(cartTrays = library.traysAt(target, list, itemId)) else change, kept)
    }

    /** @param list the list with the item at its new place. @return `null` for a shelf */
    private fun Library.traysAt(target: ItemTarget, list: List<String>, itemId: String): List<Int>? =
        if (target.place != ItemPlace.Cart) null
        else traysAfter(trays.orEmpty(), list, itemId, target.tray) ?: wishlistChanged(ApiErrorCode.SHELF_CHANGED)

    /** @param list the list with the item at its new place */
    private fun Library.posed(item: LibraryItem, pose: ItemPose?, list: List<String>): LibraryItem = when (pose) {
        null -> item
        ItemPose.Standing -> item.copy(stackId = null, faceOut = false)
        ItemPose.FaceOut -> item.copy(stackId = null, faceOut = true)
        ItemPose.NewStack -> item.copy(stackId = state.nextId("stack"), faceOut = false)
        is ItemPose.StackOf -> {
            val index = list.indexOf(item.id)
            val neighbors = listOfNotNull(list.getOrNull(index - 1), list.getOrNull(index + 1))
            val stack = pose.itemId.takeIf { it in neighbors }?.let { item(it).stackId }
                ?: conflict(ApiErrorCode.SHELF_CHANGED, "The books on the shelf changed. Try again.")
            item.copy(stackId = stack, faceOut = false)
        }
    }

    override suspend fun putInCrate(itemId: String, expectedCrateIds: List<String>): LibraryChange = call {
        val session = wingOfItem(itemId)
        val library = session.library
        val item = library.item(itemId)
        val crate = library.crate.map { it.item.id }
        if (itemId in crate || crate.toSet() != expectedCrateIds.toSet()) crateChanged()
        checkSpaceInCrate(crate.size + 1)
        val source = library.idsAt(item.place)
        val crated = CratedBook(item.copy(place = ItemPlace.Crate), ItemTarget(item.place, source.indexOf(itemId)))
        val change = library.changeLists(mapOf(item.place to source - itemId))
        val kept = session.kept.withoutOldShelvesOf(itemId).withoutHandOrders(listOf(item.place))
        session.apply(change.copy(removedItemIds = listOf(itemId), crate = library.crate + crated), kept)
    }

    override suspend fun emptyCrate(itemIds: List<String>): LibraryChange = call {
        val session = wingWith { crate.any { it.item.id in itemIds } }
        if (itemIds.isEmpty()) badRequest("Select the books that leave the crate.")
        val crate = session.library.crate
        if (!crate.map { it.item.id }.containsAll(itemIds)) crateChanged()
        val kept = itemIds.fold(session.kept) { kept, id -> kept.withoutOldShelvesOf(id).withoutCutStatusOf(id) }
        session.apply(MemoryChange(crate = crate.filter { it.item.id !in itemIds }), kept)
    }

    override suspend fun removeItem(itemId: String): LibraryChange = call {
        val session = wingOfItem(itemId)
        val library = session.library
        val item = library.item(itemId)
        item.checkUntouched()
        val lists = mapOf(item.place to library.idsAt(item.place) - itemId)
        session.apply(library.changeLists(lists).copy(removedItemIds = listOf(itemId)))
    }

    override suspend fun setStatus(itemId: String, status: StatusRef): LibraryChange = call {
        val session = wingOfItem(itemId)
        val library = session.library
        val item = library.item(itemId)
        if (status is StatusRef.Custom) library.customStatus(status.statusId)
        item.checkInLibrary()
        item.checkHas(status)
        session.apply(MemoryChange(items = listOf(item.copy(status = status))), session.kept.withoutCutStatusOf(itemId))
    }

    override suspend fun setFormat(itemId: String, format: BookFormat?): LibraryChange = call {
        val session = wingOfItem(itemId)
        val item = session.library.item(itemId)
        item.checkNotInCrate()
        if (item.kind != ItemKind.BOOK) conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY, "Only a book has a format.", ApiErrorReason.WRONG_KIND, ApiErrorValues(itemKind = item.kind))
        session.apply(MemoryChange(items = listOf(item.copy(format = format))))
    }

    override suspend fun setOpinion(itemId: String, request: OpinionRequest, season: Int?): LibraryChange = call {
        val session = wingOfItem(itemId)
        checkSeason(season)
        val opinion = request.toOpinion()
        val item = session.library.item(itemId)
        item.checkInLibrary()
        item.checkHasSeason(season)
        val old = item.opinionOf(season)
        val kept = if (isKept(old, opinion, request.shown)) session.crossOut(item, season, old) else item
        session.apply(MemoryChange(items = listOf(kept.withOpinion(season, opinion))))
    }

    override suspend fun setPrivateNotes(itemId: String, request: PrivateNotesRequest, season: Int?): LibraryChange = call {
        val session = wingOfItem(itemId)
        checkSeason(season)
        val notes = validatePrivateNotes(request.text).orBadRequest().ifEmpty { null }
        val item = session.library.item(itemId)
        item.checkNotInCrate()
        item.checkHasSeason(season)
        val old = item.privateNotesOf(season)
        val kept = if (isKept(old, notes, request.shown)) session.crossOut(item, season, old) else item
        session.apply(MemoryChange(items = listOf(kept.withPrivateNotes(season, notes))))
    }

    override suspend fun setEpisodesSeen(itemId: String, season: Int, request: SetEpisodesRequest): LibraryChange = call {
        val session = wingOfItem(itemId)
        checkSeason(season)
        val episodes = validateEpisodesSeen(request.episodes).orBadRequest()
        val item = session.library.item(itemId)
        item.checkInLibrary()
        item.checkHasSeason(season)
        val progress = item.progressOf(season)
        checkSeen(progress.episodes, episodes, request.shown)
        session.apply(MemoryChange(items = listOf(item.with(progress.copy(episodes = episodes)))))
    }

    override suspend fun setTotalMinutes(itemId: String, request: SetTotalMinutesRequest): LibraryChange = call {
        val session = wingOfItem(itemId)
        val minutes = request.minutes?.let { validatePlayMinutes(it).orBadRequest() }
        val item = session.library.item(itemId)
        item.checkInLibrary()
        item.checkHas(ItemFact.MINUTES, minutes)
        checkSeen(item.ownTotalMinutes, minutes, request.shown)
        session.apply(MemoryChange(items = listOf(item.copy(ownTotalMinutes = minutes))))
    }

    override suspend fun setCopies(itemId: String, request: SetCopiesRequest): LibraryChange = call {
        val session = wingOfItem(itemId)
        val copies = request.copies.checked()
        val item = session.library.item(itemId)
        item.checkNotInCrate()
        item.checkHas(copies)
        checkSeen(item.copies, copies, request.shown)
        session.apply(MemoryChange(items = listOf(item.copy(edition = copies.edition, holdings = copies.holdings))))
    }

    override suspend fun setCoverCrops(itemId: String, request: SetCoverCropsRequest): LibraryChange = call {
        val session = wingOfItem(itemId)
        val crops = request.crops?.checked()
        val item = session.library.item(itemId)
        item.checkNotInCrate()
        item.checkHas(ItemFact.POSTER_CROP, crops?.poster)
        item.checkHas(ItemFact.FRONT_CROP, crops?.front)
        session.apply(MemoryChange(items = listOf(item.copy(coverCrops = crops))))
    }

    override suspend fun addRead(itemId: String, request: ReadRequest, season: Int?): AddReadResponse = add(itemId, request, season) { _, item -> item }

    override suspend fun finishOpinion(itemId: String, request: FinishOpinionRequest, season: Int?): AddReadResponse =
        add(itemId, request.content, season) { session, item ->
            val opinion = item.opinionOf(season)
            val kept = if (opinion != null && opinion != request.shown) session.crossOut(item, season, opinion) else item
            kept.withOpinion(season, null)
        }

    /** @param change what else happens to the item in the same step */
    private suspend fun add(
        itemId: String,
        request: ReadRequest,
        season: Int?,
        change: (MemoryWing, LibraryItem) -> LibraryItem,
    ): AddReadResponse = call {
        val session = wingOfItem(itemId)
        checkSeason(season)
        val read = request.toRead(state.nextId("read"), season)
        val item = session.library.item(itemId)
        item.checkInLibrary()
        item.checkHasSeason(season)
        item.checkHas(request)

        val rest = change(session, item)
        session.readNumbers[read.id] = state.nextNumber()
        val status = if (season == null) item.status?.toDomain()?.afterNewExperience()?.toApi() else item.status
        val changed = session.inCardOrder(rest.copy(reads = rest.reads + read, status = status))
        val kept = if (changed.status == item.status) session.kept else session.kept.withoutCutStatusOf(itemId)
        AddReadResponse(read.id, session.apply(MemoryChange(items = listOf(changed)), kept))
    }

    override suspend fun updateRead(readId: String, request: UpdateReadRequest): LibraryChange = call {
        val session = wingOfRead(readId)
        val content = request.content.toRead(readId, season = null)
        val item = session.library.itemWithRead(readId)
        item.checkNotInCrate()
        item.checkHas(request.content)
        val old = item.reads.single { it.id == readId }
        val read = content.copy(season = old.season)
        val shown = request.shown.run { Experience(readId, date, ratingQuarters, review, old.season, venue, extent, minutes) }
        val kept = if (isKept(old, read, shown)) session.crossOut(item, old.season, old) else item
        session.apply(MemoryChange(items = listOf(session.inCardOrder(kept.copy(reads = item.reads.map { if (it.id == readId) read else it })))))
    }

    override suspend fun crossOutRead(readId: String): LibraryChange = call {
        val session = wingOfRead(readId)
        val item = session.library.itemWithRead(readId)
        item.checkNotInCrate()
        val old = item.reads.single { it.id == readId }
        session.apply(MemoryChange(items = listOf(session.inCardOrder(session.crossOut(item, old.season, old).copy(reads = item.reads - old)))))
    }

    override suspend fun restoreLine(lineId: String): LibraryChange = call {
        val session = wingOfLine(lineId)
        val item = session.library.itemWithLine(lineId)
        val line = item.crossedOut.single { it.id == lineId }
        if (line.kind == CrossedOutKind.NOTES) item.checkNotInCrate() else item.checkInLibrary()
        val rest = item.copy(crossedOut = item.crossedOut - line)
        val changed = when (line.kind) {
            CrossedOutKind.READ -> {
                val read = line.run { Experience(state.nextId("read"), date, ratingQuarters, text, season, venue, extent, minutes) }
                // The card can still have this read, when the line is an older text of it.
                val old = session.lineNumbers.getValue(lineId).read?.takeIf { number -> item.reads.none { session.readNumbers[it.id] == number } }
                session.readNumbers[read.id] = old ?: state.nextNumber()
                session.inCardOrder(rest.copy(reads = item.reads + read))
            }
            CrossedOutKind.OPINION -> {
                val old = item.opinionOf(line.season)
                (if (old == null) rest else session.crossOut(rest, line.season, old)).withOpinion(line.season, Opinion(line.ratingQuarters, line.text))
            }
            CrossedOutKind.NOTES -> {
                val old = item.privateNotesOf(line.season)
                (if (old == null) rest else session.crossOut(rest, line.season, old)).withPrivateNotes(line.season, line.text)
            }
        }
        session.apply(MemoryChange(items = listOf(changed)))
    }

    override suspend fun rubOutLine(lineId: String): LibraryChange = call {
        val session = wingOfLine(lineId)
        val item = session.library.itemWithLine(lineId)
        item.checkNotInCrate()
        session.apply(MemoryChange(items = listOf(item.copy(crossedOut = item.crossedOut.filter { it.id != lineId }))))
    }

    /**
     * @param season each season has its own card with its own limit
     * @param old a read, an opinion, or private notes
     */
    private fun MemoryWing.crossOut(item: LibraryItem, season: Int?, old: Any?): LibraryItem {
        if (item.crossedOut.count { it.season == season } >= LibraryLimits.MAX_CROSSED_OUT_LINES) {
            val text = "This card has ${LibraryLimits.MAX_CROSSED_OUT_LINES} crossed-out lines. Rub one of them out first."
            fail(429, ApiErrorCode.CROSSED_OUT_LIMIT, text, values = ApiErrorValues(max = LibraryLimits.MAX_CROSSED_OUT_LINES))
        }
        val id = state.nextId("line")
        val line = when (old) {
            is Experience -> old.run {
                CrossedOutLine(id, CrossedOutKind.READ, date, ratingQuarters, review, season = season, venue = venue, extent = extent, minutes = minutes)
            }
            is Opinion -> CrossedOutLine(id, CrossedOutKind.OPINION, date = null, old.ratingQuarters, old.review, season = season)
            else -> CrossedOutLine(id, CrossedOutKind.NOTES, text = old as String, season = season)
        }
        lineNumbers[id] = LineNumbers((old as? Experience)?.let { readNumbers.getValue(it.id) }, state.nextNumber())
        return inCardOrder(item.copy(crossedOut = item.crossedOut + line))
    }

    override suspend fun createShelf(name: String, index: Int): CreateShelfResponse = call {
        val account = state.session()
        checkIndex(index)
        val shelf = Shelf(state.nextId("shelf"), validateShelfName(name).orBadRequest(), itemIds = emptyList())
        val session = account.wing(wing)
        val order = session.library.shelves.map { it.id }.inserted(shelf.id, index)
        CreateShelfResponse(shelf.id, session.apply(MemoryChange(shelves = listOf(shelf), shelfOrder = order)))
    }

    override suspend fun renameShelf(shelfId: String, name: String): LibraryChange = call {
        val session = wingOfShelf(shelfId)
        val newName = validateShelfName(name).orBadRequest()
        val shelf = session.library.shelf(shelfId)
        session.apply(MemoryChange(shelves = listOf(shelf.copy(name = newName))))
    }

    override suspend fun moveShelf(shelfId: String, index: Int): LibraryChange = call {
        val session = wingOfShelf(shelfId)
        checkIndex(index)
        val shelf = session.library.shelf(shelfId)
        val order = (session.library.shelves.map { it.id } - shelf.id).inserted(shelf.id, index)
        session.apply(MemoryChange(shelfOrder = order))
    }

    override suspend fun reorderShelf(shelfId: String, itemIds: List<String>): LibraryChange = call {
        val session = wingOfShelf(shelfId)
        val shelf = session.library.shelf(shelfId)
        // The sorted lists also find an ID that is in the request twice.
        if (itemIds.sorted() != shelf.itemIds.sorted()) {
            conflict(ApiErrorCode.SHELF_CHANGED, "The books on the shelf changed. Try again.")
        }
        val order = itemIds.toList()
        val hand = session.kept.handOrders[shelfId] ?: shelf.itemIds
        val handOrders = if (order == hand) session.kept.handOrders - shelfId else session.kept.handOrders + (shelfId to hand)
        session.apply(MemoryChange(shelves = listOf(shelf.copy(itemIds = order))), session.kept.copy(handOrders = handOrders))
    }

    override suspend fun restoreShelfOrder(shelfId: String): LibraryChange = call {
        val session = wingOfShelf(shelfId)
        val shelf = session.library.shelf(shelfId)
        val hand = session.kept.handOrders[shelfId] ?: conflict(ApiErrorCode.SHELF_CHANGED, "The books on the shelf changed. Try again.")
        val kept = session.kept.copy(handOrders = session.kept.handOrders - shelfId)
        session.apply(MemoryChange(shelves = listOf(shelf.copy(itemIds = hand))), kept)
    }

    override suspend fun deleteShelf(
        shelfId: String,
        moveItemsToShelfId: String?,
        expectedOldShelfIds: List<String>,
    ): LibraryChange = call {
        val session = wingOfShelf(shelfId)
        val library = session.library
        val targetId = optionalText(moveItemsToShelfId)
        if (targetId == shelfId) badRequest("The books can't move to the shelf that you delete.")
        val shelf = library.shelf(shelfId)
        val target = targetId?.let(library::shelf)
        if (library.shelves.size == 1) {
            conflict(ApiErrorCode.SHELF_NOT_DELETABLE, "The bookcase needs at least one shelf.", ApiErrorReason.LAST_SHELF)
        }
        if (shelf.itemIds.isNotEmpty() && target == null) {
            conflict(ApiErrorCode.SHELF_NOT_DELETABLE, "The shelf has books. Select another shelf for them.", ApiErrorReason.SHELF_HAS_ITEMS)
        }

        val before = library.shelves.map { it.id }
        val order = before - shelfId
        val crate = library.crateAfterDelete(shelfId, targetId)
        if (target == null || shelf.itemIds.isEmpty()) return@call session.apply(MemoryChange(shelfOrder = order, crate = crate))
        library.checkOldShelves(expectedOldShelfIds)
        if (library.oldShelves.size >= LibraryLimits.MAX_OLD_SHELVES) {
            val text = "The ring has ${LibraryLimits.MAX_OLD_SHELVES} old labels. Throw one away first."
            fail(429, ApiErrorCode.OLD_SHELF_LIMIT, text, values = ApiErrorValues(max = LibraryLimits.MAX_OLD_SHELVES))
        }
        val cratedBooks = library.crate.filter { it.from?.place == ItemPlace.OnShelf(shelfId) }
            .associate { it.item.id to checkNotNull(it.from).index }
        val books = shelf.itemIds.withIndex().associate { (index, id) -> id to index } + cratedBooks
        val old = KeptShelf(state.nextId("old-shelf"), shelf.name, before.indexOf(shelfId), books)
        val kept = session.kept.withoutHandOrders(listOf(ItemPlace.OnShelf(shelfId), ItemPlace.OnShelf(target.id)))
        val items = shelf.itemIds.map { library.item(it).copy(place = ItemPlace.OnShelf(target.id)) }
        val changedTarget = target.copy(itemIds = target.itemIds + shelf.itemIds)
        session.apply(
            MemoryChange(items = items, shelves = listOf(changedTarget), shelfOrder = order, crate = crate),
            kept.copy(oldShelves = kept.oldShelves + old),
        )
    }

    override suspend fun restoreShelf(oldShelfId: String, index: Int?, expectedOldShelfIds: List<String>): LibraryChange = call {
        val session = wingOfOldShelf(oldShelfId)
        val library = session.library
        index?.let(::checkIndex)
        library.checkOldShelves(expectedOldShelfIds)
        val old = library.oldShelves.find { it.id == oldShelfId } ?: oldShelvesChanged()
        val record = session.kept.oldShelves.single { it.id == oldShelfId }
        val order = library.shelves.map { it.id }.inserted(old.id, index ?: old.index)
        val place = ItemPlace.OnShelf(old.id)
        val items = old.itemIds.map { library.item(it) }
        val sources = items.map { it.place }.distinct()
        val change = library.changeLists(sources.associateWith { library.idsAt(it) - old.itemIds.toSet() }, items.map { it.copy(place = place) })
        val crate = library.crate.map { book -> record.books[book.item.id]?.let { book.copy(from = ItemTarget(place, it)) } ?: book }
        session.apply(
            change.copy(
                shelves = change.shelves + Shelf(old.id, old.name, old.itemIds),
                shelfOrder = order,
                crate = crate.takeIf { it != library.crate },
            ),
            session.kept.withoutHandOrders(sources).afterReturnOf(record),
        )
    }

    override suspend fun deleteOldShelf(oldShelfId: String, expectedOldShelfIds: List<String>): LibraryChange = call {
        val session = wingOfOldShelf(oldShelfId)
        session.library.checkOldShelves(expectedOldShelfIds)
        if (session.library.oldShelves.none { it.id == oldShelfId }) oldShelvesChanged()
        session.apply(MemoryChange(), session.kept.copy(oldShelves = session.kept.oldShelves.filter { it.id != oldShelfId }))
    }

    override suspend fun createCustomStatus(request: CustomStatusRequest): CreateCustomStatusResponse = call {
        val account = state.session()
        val status = request.toStatus(state.nextId("status"))
        val session = account.wing(wing)
        val statuses = session.library.customStatuses
        session.library.checkStatusLimit()
        CreateCustomStatusResponse(status.id, session.apply(MemoryChange(customStatuses = statuses + status)))
    }

    override suspend fun updateCustomStatus(statusId: String, request: CustomStatusRequest): LibraryChange = call {
        val session = wingOfStatus(statusId)
        val status = request.toStatus(statusId)
        session.library.customStatus(statusId)
        val statuses = session.library.customStatuses.map { if (it.id == statusId) status else it }
        session.apply(MemoryChange(customStatuses = statuses))
    }

    override suspend fun deleteCustomStatus(
        statusId: String,
        replacement: BuiltInStatus,
        expectedCutStatusIds: List<String>,
    ): LibraryChange = call {
        val session = wingOfStatus(statusId)
        val library = session.library
        val status = library.customStatus(statusId)
        if (replacement !in builtInStatusesOf(library.wing)) conflict(ApiErrorCode.CONFLICT, "Not each item of this room can have the new status.", ApiErrorReason.STATUS_NOT_IN_WING)
        library.checkCutStatuses(expectedCutStatusIds)
        if (library.cutStatuses.size >= LibraryLimits.MAX_CUT_STATUSES) {
            fail(
                429,
                ApiErrorCode.CUT_STATUS_LIMIT,
                "You have ${LibraryLimits.MAX_CUT_STATUSES} cut ribbons. Throw one away first.",
                values = ApiErrorValues(max = LibraryLimits.MAX_CUT_STATUSES),
            )
        }
        fun LibraryItem.hasStatus() = this.status == StatusRef.Custom(statusId)
        fun LibraryItem.replaced() = copy(status = StatusRef.BuiltIn(replacement))
        val items = library.items.filter { it.hasStatus() }.map { it.replaced() }
        val crate = library.crate.map { if (it.item.hasStatus()) it.copy(item = it.item.replaced()) else it }
        val change = MemoryChange(items = items, customStatuses = library.customStatuses - status, crate = crate.takeIf { it != library.crate })
        val books = (library.items + library.crate.map { it.item }).filter { it.hasStatus() }.mapTo(mutableSetOf()) { it.id }
        val cut = KeptStatus(status.copy(id = state.nextId("cut-status")), session.statusNumbers.getValue(statusId), books)
        session.apply(change, session.kept.copy(cutStatuses = session.kept.cutStatuses + cut))
    }

    override suspend fun restoreCustomStatus(cutStatusId: String, expectedCutStatusIds: List<String>): LibraryChange = call {
        val session = wingOfCutStatus(cutStatusId)
        val library = session.library
        library.checkCutStatuses(expectedCutStatusIds)
        val cut = session.kept.cutStatuses.find { it.status.id == cutStatusId } ?: cutStatusesChanged()
        library.checkStatusLimit()
        fun LibraryItem.restored() = copy(status = StatusRef.Custom(cutStatusId))
        session.statusNumbers[cutStatusId] = cut.number
        val change = MemoryChange(
            items = library.items.filter { it.id in cut.itemIds }.map { it.restored() },
            customStatuses = (library.customStatuses + cut.status).sortedBy { session.statusNumbers.getValue(it.id) },
            crate = library.crate.map { if (it.item.id in cut.itemIds) it.copy(item = it.item.restored()) else it }.takeIf { it != library.crate },
        )
        session.apply(change, session.kept.copy(cutStatuses = session.kept.cutStatuses - cut))
    }

    override suspend fun deleteCutStatus(cutStatusId: String, expectedCutStatusIds: List<String>): LibraryChange = call {
        val session = wingOfCutStatus(cutStatusId)
        session.library.checkCutStatuses(expectedCutStatusIds)
        if (session.library.cutStatuses.none { it.id == cutStatusId }) cutStatusesChanged()
        session.apply(MemoryChange(), session.kept.copy(cutStatuses = session.kept.cutStatuses.filter { it.status.id != cutStatusId }))
    }
}

private fun Library.findItem(condition: (LibraryItem) -> Boolean): LibraryItem? =
    items.find(condition) ?: crate.find { condition(it.item) }?.item

/** Also finds an item in the crate. */
internal fun Library.item(id: String): LibraryItem =
    findItem { it.id == id } ?: notFound("This book isn't in your library.")

private fun Library.itemWithRead(readId: String): LibraryItem =
    findItem { item -> item.reads.any { it.id == readId } } ?: notFound("This read doesn't exist.")

private fun Library.itemWithLine(lineId: String): LibraryItem =
    findItem { item -> item.crossedOut.any { it.id == lineId } } ?: notFound("This crossed-out line doesn't exist.")

/** True when a save must keep the [stored] text as a crossed-out line: the user crosses it out, or never saw it. */
private fun <T : Any> isKept(stored: T?, new: T?, shown: T?): Boolean = stored != null && (new == null || (stored != new && stored != shown))

private fun Library.shelf(id: String): Shelf =
    shelves.find { it.id == id } ?: notFound("This shelf doesn't exist.")

private fun Library.customStatus(id: String): CustomStatus =
    customStatuses.find { it.id == id } ?: notFound("This status doesn't exist.")

internal fun Library.checkPlace(place: ItemPlace) {
    if (place is ItemPlace.OnShelf) shelf(place.shelfId)
}

internal fun checkTarget(target: ItemTarget) {
    if (target.place == ItemPlace.Crate) badRequest("The crate isn't a place for this request.")
    if (target.pose != null && target.place == ItemPlace.Cart) badRequest("Only an item on a shelf stands or lies.")
    val tray = target.tray ?: return
    if (target.place != ItemPlace.Cart) badRequest("Only an item on the wishlist has a tray.", ApiErrorReason.WRONG_TRAY)
    checkIndex(tray.number)
    val isNextOpened = tray.opened == tray.number + 1 && tray.crossingItemIds.isNotEmpty()
    if (tray.opened != null && tray.opened != tray.number && !isNextOpened)
        badRequest("Only the tray of the item or of the crossing items can be new.", ApiErrorReason.WRONG_TRAY)
}

internal fun wishlistChanged(code: ApiErrorCode): Nothing = conflict(code, "The wishlist changed. Try again.", ApiErrorReason.WISHLIST_CHANGED)

/** @param size the number of books after the call */
internal fun checkSpaceInCrate(size: Int) {
    if (size <= LibraryLimits.MAX_CRATE_ITEMS) return
    val text = "The crate is full: it has space for ${LibraryLimits.MAX_CRATE_ITEMS} books. Empty it, or take a book out."
    fail(429, ApiErrorCode.CRATE_FULL, text, values = ApiErrorValues(max = LibraryLimits.MAX_CRATE_ITEMS))
}

private fun crateChanged(): Nothing =
    conflict(ApiErrorCode.CRATE_CHANGED, "The books in the crate changed. Look at them before you try again.")

private fun oldShelvesChanged(): Nothing =
    conflict(ApiErrorCode.OLD_SHELVES_CHANGED, "The labels on the ring changed. Look at them before you try again.")

private fun Library.checkOldShelves(expectedIds: List<String>) {
    if (oldShelves.map { it.id }.toSet() != expectedIds.toSet()) oldShelvesChanged()
}

private fun cutStatusesChanged(): Nothing =
    conflict(ApiErrorCode.CUT_STATUSES_CHANGED, "The cut ribbons changed. Look at them before you try again.")

private fun Library.checkCutStatuses(expectedIds: List<String>) {
    if (cutStatuses.map { it.id }.toSet() != expectedIds.toSet()) cutStatusesChanged()
}

private fun Library.checkStatusLimit() {
    if (customStatuses.size >= LibraryLimits.MAX_CUSTOM_STATUSES) {
        fail(
            429,
            ApiErrorCode.CUSTOM_STATUS_LIMIT,
            "You have ${LibraryLimits.MAX_CUSTOM_STATUSES} statuses of your own. Delete one first.",
            values = ApiErrorValues(max = LibraryLimits.MAX_CUSTOM_STATUSES),
        )
    }
}

/** The crate after the delete of a shelf, or `null` when no book in it was on this shelf. */
private fun Library.crateAfterDelete(shelfId: String, targetId: String?): List<CratedBook>? =
    crate.map { it.afterDeleteOf(shelfId, targetId) }.takeIf { it != crate }

internal fun LibraryItem.checkNotInCrate(code: ApiErrorCode = ApiErrorCode.ITEM_NOT_IN_LIBRARY) {
    if (place == ItemPlace.Crate) conflict(code, "This book is in the crate. Take it back first.", ApiErrorReason.ITEM_IN_CRATE)
}

private fun LibraryItem.checkUntouched() {
    checkNotInCrate(ApiErrorCode.ITEM_NOT_NEW)
    val isWritten = reads.isNotEmpty() || opinion != null || privateNotes != null || crossedOut.isNotEmpty() || seasons.isNotEmpty() || ownTotalMinutes != null
    if (place != ItemPlace.Cart || isWritten) {
        conflict(ApiErrorCode.ITEM_NOT_NEW, "Only a new item on the cart can go away at once. Put this one into the crate.")
    }
}

private fun LibraryItem.checkInLibrary() {
    checkNotInCrate()
    if (place == ItemPlace.Cart) {
        conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY, "This book is on the cart. Move it to a shelf first.")
    }
}

internal fun Library.idsAt(place: ItemPlace): List<String> = itemIds(place) ?: notFound("This shelf doesn't exist.")

internal fun Library.changeLists(lists: Map<ItemPlace, List<String>>, items: List<LibraryItem> = emptyList()) =
    MemoryChange(
        items = items,
        shelves = lists.mapNotNull { (place, ids) ->
            (place as? ItemPlace.OnShelf)?.let { shelf(it.shelfId).copy(itemIds = ids) }
        },
        cart = lists[ItemPlace.Cart],
        // The other items stay on their trays. A new one gets its tray from the call.
        cartTrays = lists[ItemPlace.Cart]?.mapNotNull(trays.orEmpty()::get),
        crate = lists[ItemPlace.Crate]?.let { ids -> crate.filter { it.item.id in ids } },
    )

internal fun checkIndex(index: Int) {
    validateIndex(index, size = 0).orBadRequest()
}

internal fun List<String>.inserted(id: String, index: Int): List<String> {
    val position = validateIndex(index, size).orBadRequest()
    return take(position) + id + drop(position)
}

private fun MemoryWing.sortedReads(reads: List<Experience>): List<Experience> =
    reads.sortedWith(
        compareBy<Experience, PartialDate?>(newestDateFirst) { read -> read.partialDate }
            .thenByDescending { readNumbers.getValue(it.id) },
    )

/** Sorts the reads and the crossed-out lines, and counts the reads above each line on its card. A read is above an older text of itself. */
internal fun MemoryWing.inCardOrder(item: LibraryItem): LibraryItem {
    val reads = sortedReads(item.reads)
    val lines = item.crossedOut.sortedWith(
        compareBy<CrossedOutLine, PartialDate?>(newestDateFirst) { it.partialDate }
            .thenByDescending { lineNumbers.getValue(it.id).read ?: -1 }
            .thenByDescending { lineNumbers.getValue(it.id).line },
    )
    return item.copy(reads = reads, crossedOut = lines.map { line ->
        val number = lineNumbers.getValue(line.id).read ?: return@map line
        line.copy(readsAbove = reads.filter { it.season == line.season }.count { read ->
            val order = newestDateFirst.compare(read.partialDate, line.partialDate)
            order < 0 || (order == 0 && readNumbers.getValue(read.id) >= number)
        })
    })
}

private fun ReadRequest.toRead(id: String, season: Int?) = Experience(
    id = id,
    date = date?.let { PartialDate.parse(it).orBadRequest().toString() },
    ratingQuarters = checkedRating(ratingQuarters),
    review = checkedReview(review),
    season = season,
    venue = venue,
    extent = extent,
    minutes = minutes?.let { validatePlayMinutes(it).orBadRequest() },
)

private fun OpinionRequest.toOpinion(): Opinion? =
    Opinion(checkedRating(ratingQuarters), checkedReview(review)).takeIf { it != Opinion() }

private fun checkedRating(quarters: Int?): Int? = quarters?.let { Rating.ofQuarters(it).orBadRequest().quarters }

private fun checkedReview(text: String?): String? = validateReview(text).orBadRequest().ifEmpty { null }

private fun CustomStatusRequest.toStatus(id: String) = CustomStatus(
    id = id,
    name = validateCustomStatusName(name).orBadRequest(),
    color = RgbColor.parse(color).orBadRequest().toString(),
)
