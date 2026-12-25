package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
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
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.UpdateReadRequest
import io.github.mr3zee.artlibrary.api.library.toApi
import io.github.mr3zee.artlibrary.api.library.toDomain
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.github.mr3zee.artlibrary.client.library.TaggedLibrary
import io.github.mr3zee.artlibrary.client.library.afterDeleteOf
import io.github.mr3zee.artlibrary.client.library.itemIds
import io.github.mr3zee.artlibrary.client.library.partialDate
import io.github.mr3zee.artlibrary.client.library.statusAt
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.RgbColor
import io.github.mr3zee.artlibrary.domain.afterNewRead
import io.github.mr3zee.artlibrary.domain.newestDateFirst
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.validateCustomStatusName
import io.github.mr3zee.artlibrary.domain.validateIndex
import io.github.mr3zee.artlibrary.domain.validatePrivateNotes
import io.github.mr3zee.artlibrary.domain.validateReview
import io.github.mr3zee.artlibrary.domain.validateShelfName

/**
 * Each function first checks the session, then the values, then the IDs, then the state. After the checks,
 * it applies one [LibraryChange]. So a call that fails changes nothing.
 */
internal class MemoryLibraryApi(private val state: MemoryState, private val call: MemoryCalls) : LibraryApi {
    /** The last answer of [loadLibrary] for each account. */
    private val tagged = mutableMapOf<String, TaggedLibrary>()
    private var tags = 0

    override suspend fun loadLibrary(known: String?): TaggedLibrary? = call {
        val library = state.session().library.run {
            copy(editions = (items + crate.map { it.item }).mapNotNull { state.editions[it.recordId]?.edition })
        }
        val account = state.session().account.id
        val answer = tagged[account]?.takeIf { it.library == library } ?: TaggedLibrary(library, "library-${++tags}")
        tagged[account] = answer
        answer.takeIf { it.tag != known }
    }

    override suspend fun addItem(recordId: String, target: ItemTarget): AddItemResponse = call {
        val session = state.session()
        val library = session.library
        checkIndex(target.index)
        checkTarget(target.place)
        val edition = state.editions[recordId]?.edition
            ?: fail(404, ApiErrorCode.EDITION_NOT_FOUND, "This edition doesn't exist.")
        library.checkPlace(target.place)
        if (library.items.any { it.recordId == recordId }) {
            conflict(ApiErrorCode.ALREADY_IN_LIBRARY, "You have this book already.")
        }
        if (library.crate.any { it.item.recordId == recordId }) {
            conflict(ApiErrorCode.ALREADY_IN_LIBRARY, "You have this book already. It is in the crate.")
        }

        val item = LibraryItem(
            id = state.nextId("item"),
            recordId = recordId,
            place = target.place,
            status = statusAt(target.place, before = null),
            addedAt = state.clock.now(),
        )
        val list = library.idsAt(target.place).inserted(item.id, target.index)
        val change = library.changeLists(mapOf(target.place to list), listOf(item))
        val kept = session.kept.withoutHandOrders(listOf(target.place))
        AddItemResponse(item.id, session.apply(change.copy(editions = listOf(edition)), kept))
    }

    override suspend fun moveItem(itemId: String, target: ItemTarget): LibraryChange = call {
        val session = state.session()
        val library = session.library
        checkIndex(target.index)
        checkTarget(target.place)
        val item = library.item(itemId)
        library.checkPlace(target.place)
        if (target.place == ItemPlace.Cart && (item.reads.isNotEmpty() || item.opinion != null)) {
            conflict(ApiErrorCode.ITEM_HAS_READS, "This book has a read, a rating, or a review, so it can't move to the cart.")
        }

        val status = statusAt(target.place, item.status)
        val source = library.idsAt(item.place) - itemId
        val rest = if (item.place == target.place) source else library.idsAt(target.place)
        // For a move inside one list, the second entry replaces the first one.
        val lists = mapOf(item.place to source) + (target.place to rest.inserted(itemId, target.index))
        var kept = session.kept
        if (lists.getValue(target.place) != library.idsAt(target.place)) kept = kept.withoutOldShelvesOf(itemId).withoutHandOrders(lists.keys)
        if (status != item.status) kept = kept.withoutCutStatusOf(itemId)
        session.apply(library.changeLists(lists, listOf(item.copy(place = target.place, status = status))), kept)
    }

    override suspend fun putInCrate(itemId: String, expectedCrateIds: List<String>): LibraryChange = call {
        val session = state.session()
        val library = session.library
        val item = library.item(itemId)
        val crate = library.crate.map { it.item.id }
        if (itemId in crate || crate.toSet() != expectedCrateIds.toSet()) crateChanged()
        if (crate.size >= LibraryLimits.MAX_CRATE_ITEMS) {
            val text = "The crate is full: it has ${LibraryLimits.MAX_CRATE_ITEMS} books. Empty it, or take a book out."
            fail(429, ApiErrorCode.CRATE_FULL, text)
        }
        val source = library.idsAt(item.place)
        val crated = CratedBook(item.copy(place = ItemPlace.Crate), ItemTarget(item.place, source.indexOf(itemId)))
        val change = library.changeLists(mapOf(item.place to source - itemId))
        val kept = session.kept.withoutOldShelvesOf(itemId).withoutHandOrders(listOf(item.place))
        session.apply(change.copy(removedItemIds = listOf(itemId), crate = library.crate + crated), kept)
    }

    override suspend fun emptyCrate(itemIds: List<String>): LibraryChange = call {
        val session = state.session()
        if (itemIds.isEmpty()) badRequest("Select the books that leave the crate.")
        val crate = session.library.crate
        if (!crate.map { it.item.id }.containsAll(itemIds)) crateChanged()
        val kept = itemIds.fold(session.kept) { kept, id -> kept.withoutOldShelvesOf(id).withoutCutStatusOf(id) }
        session.apply(change(crate = crate.filter { it.item.id !in itemIds }), kept)
    }

    override suspend fun removeItem(itemId: String): LibraryChange = call {
        val session = state.session()
        val library = session.library
        val item = library.item(itemId)
        item.checkUntouched()
        val lists = mapOf(item.place to library.idsAt(item.place) - itemId)
        session.apply(library.changeLists(lists).copy(removedItemIds = listOf(itemId)))
    }

    override suspend fun setStatus(itemId: String, status: StatusRef): LibraryChange = call {
        val session = state.session()
        val library = session.library
        val item = library.item(itemId)
        if (status is StatusRef.Custom) library.customStatus(status.statusId)
        item.checkInLibrary()
        session.apply(change(items = listOf(item.copy(status = status))), session.kept.withoutCutStatusOf(itemId))
    }

    override suspend fun setFormat(itemId: String, format: BookFormat?): LibraryChange = call {
        val session = state.session()
        val item = session.library.item(itemId)
        item.checkNotInCrate()
        session.apply(change(items = listOf(item.copy(format = format))))
    }

    override suspend fun setOpinion(itemId: String, request: OpinionRequest): LibraryChange = call {
        val session = state.session()
        val opinion = request.toOpinion()
        val item = session.library.item(itemId)
        item.checkInLibrary()
        val kept = if (isKept(item.opinion, opinion, request.shown)) session.crossOut(item, item.opinion) else item
        session.apply(change(items = listOf(kept.copy(opinion = opinion))))
    }

    override suspend fun setPrivateNotes(itemId: String, request: PrivateNotesRequest): LibraryChange = call {
        val session = state.session()
        val notes = validatePrivateNotes(request.text).orBadRequest().ifEmpty { null }
        val item = session.library.item(itemId)
        item.checkNotInCrate()
        val kept = if (isKept(item.privateNotes, notes, request.shown)) session.crossOut(item, item.privateNotes) else item
        session.apply(change(items = listOf(kept.copy(privateNotes = notes))))
    }

    override suspend fun addRead(itemId: String, request: ReadRequest): AddReadResponse = call {
        val session = state.session()
        val read = request.toRead(state.nextId("read"))
        val item = session.library.item(itemId)
        item.checkInLibrary()

        session.readNumbers[read.id] = state.nextNumber()
        val changed = session.inCardOrder(item.copy(reads = item.reads + read)).copy(status = item.status?.toDomain()?.afterNewRead()?.toApi())
        val kept = if (changed.status == item.status) session.kept else session.kept.withoutCutStatusOf(itemId)
        AddReadResponse(read.id, session.apply(change(items = listOf(changed)), kept))
    }

    override suspend fun updateRead(readId: String, request: UpdateReadRequest): LibraryChange = call {
        val session = state.session()
        val read = request.content.toRead(readId)
        val item = session.library.itemWithRead(readId)
        item.checkNotInCrate()
        val old = item.reads.single { it.id == readId }
        val shown = request.shown.run { Experience(readId, date, ratingQuarters, review) }
        val kept = if (isKept(old, read, shown)) session.crossOut(item, old) else item
        session.apply(change(items = listOf(session.inCardOrder(kept.copy(reads = item.reads.map { if (it.id == readId) read else it })))))
    }

    override suspend fun crossOutRead(readId: String): LibraryChange = call {
        val session = state.session()
        val item = session.library.itemWithRead(readId)
        item.checkNotInCrate()
        val old = item.reads.single { it.id == readId }
        session.apply(change(items = listOf(session.inCardOrder(session.crossOut(item, old).copy(reads = item.reads - old)))))
    }

    override suspend fun restoreLine(lineId: String): LibraryChange = call {
        val session = state.session()
        val item = session.library.itemWithLine(lineId)
        val line = item.crossedOut.single { it.id == lineId }
        if (line.kind == CrossedOutKind.NOTES) item.checkNotInCrate() else item.checkInLibrary()
        val rest = item.copy(crossedOut = item.crossedOut - line)
        val changed = when (line.kind) {
            CrossedOutKind.READ -> {
                val read = Experience(state.nextId("read"), line.date, line.ratingQuarters, line.text)
                // The card can still have this read, when the line is an older text of it.
                val old = session.lineNumbers.getValue(lineId).read?.takeIf { number -> item.reads.none { session.readNumbers[it.id] == number } }
                session.readNumbers[read.id] = old ?: state.nextNumber()
                session.inCardOrder(rest.copy(reads = item.reads + read))
            }
            CrossedOutKind.OPINION ->
                (if (item.opinion == null) rest else session.crossOut(rest, item.opinion)).copy(opinion = Opinion(line.ratingQuarters, line.text))
            CrossedOutKind.NOTES ->
                (if (item.privateNotes == null) rest else session.crossOut(rest, item.privateNotes)).copy(privateNotes = line.text)
        }
        session.apply(change(items = listOf(changed)))
    }

    override suspend fun rubOutLine(lineId: String): LibraryChange = call {
        val session = state.session()
        val item = session.library.itemWithLine(lineId)
        item.checkNotInCrate()
        session.apply(change(items = listOf(item.copy(crossedOut = item.crossedOut.filter { it.id != lineId }))))
    }

    /** @param old a read, an opinion, or private notes */
    private fun MemoryAccount.crossOut(item: LibraryItem, old: Any?): LibraryItem {
        if (item.crossedOut.size >= LibraryLimits.MAX_CROSSED_OUT_LINES) {
            val text = "This card has ${LibraryLimits.MAX_CROSSED_OUT_LINES} crossed-out lines. Rub one of them out first."
            fail(429, ApiErrorCode.CROSSED_OUT_LIMIT, text)
        }
        val id = state.nextId("line")
        val line = when (old) {
            is Experience -> CrossedOutLine(id, CrossedOutKind.READ, old.date, old.ratingQuarters, old.review)
            is Opinion -> CrossedOutLine(id, CrossedOutKind.OPINION, date = null, old.ratingQuarters, old.review)
            else -> CrossedOutLine(id, CrossedOutKind.NOTES, text = old as String)
        }
        lineNumbers[id] = LineNumbers((old as? Experience)?.let { readNumbers.getValue(it.id) }, state.nextNumber())
        return inCardOrder(item.copy(crossedOut = item.crossedOut + line))
    }

    override suspend fun createShelf(name: String, index: Int): CreateShelfResponse = call {
        val session = state.session()
        checkIndex(index)
        val shelf = Shelf(state.nextId("shelf"), validateShelfName(name).orBadRequest(), itemIds = emptyList())
        val order = session.library.shelves.map { it.id }.inserted(shelf.id, index)
        CreateShelfResponse(shelf.id, session.apply(change(shelves = listOf(shelf), shelfOrder = order)))
    }

    override suspend fun renameShelf(shelfId: String, name: String): LibraryChange = call {
        val session = state.session()
        val newName = validateShelfName(name).orBadRequest()
        val shelf = session.library.shelf(shelfId)
        session.apply(change(shelves = listOf(shelf.copy(name = newName))))
    }

    override suspend fun moveShelf(shelfId: String, index: Int): LibraryChange = call {
        val session = state.session()
        checkIndex(index)
        val shelf = session.library.shelf(shelfId)
        val order = (session.library.shelves.map { it.id } - shelf.id).inserted(shelf.id, index)
        session.apply(change(shelfOrder = order))
    }

    override suspend fun reorderShelf(shelfId: String, itemIds: List<String>): LibraryChange = call {
        val session = state.session()
        val shelf = session.library.shelf(shelfId)
        // The sorted lists also find an ID that is in the request twice.
        if (itemIds.sorted() != shelf.itemIds.sorted()) {
            conflict(ApiErrorCode.SHELF_CHANGED, "The books on the shelf changed. Try again.")
        }
        val order = itemIds.toList()
        val hand = session.kept.handOrders[shelfId] ?: shelf.itemIds
        val handOrders = if (order == hand) session.kept.handOrders - shelfId else session.kept.handOrders + (shelfId to hand)
        session.apply(change(shelves = listOf(shelf.copy(itemIds = order))), session.kept.copy(handOrders = handOrders))
    }

    override suspend fun restoreShelfOrder(shelfId: String): LibraryChange = call {
        val session = state.session()
        val shelf = session.library.shelf(shelfId)
        val hand = session.kept.handOrders[shelfId] ?: conflict(ApiErrorCode.SHELF_CHANGED, "The books on the shelf changed. Try again.")
        val kept = session.kept.copy(handOrders = session.kept.handOrders - shelfId)
        session.apply(change(shelves = listOf(shelf.copy(itemIds = hand))), kept)
    }

    override suspend fun deleteShelf(
        shelfId: String,
        moveItemsToShelfId: String?,
        expectedOldShelfIds: List<String>,
    ): LibraryChange = call {
        val session = state.session()
        val library = session.library
        val targetId = optionalText(moveItemsToShelfId)
        if (targetId == shelfId) badRequest("The books can't move to the shelf that you delete.")
        val shelf = library.shelf(shelfId)
        val target = targetId?.let(library::shelf)
        if (library.shelves.size == 1) {
            conflict(ApiErrorCode.SHELF_NOT_DELETABLE, "The bookcase needs at least one shelf.")
        }
        if (shelf.itemIds.isNotEmpty() && target == null) {
            conflict(ApiErrorCode.SHELF_NOT_DELETABLE, "The shelf has books. Select another shelf for them.")
        }

        val before = library.shelves.map { it.id }
        val order = before - shelfId
        val crate = library.crateAfterDelete(shelfId, targetId)
        if (target == null || shelf.itemIds.isEmpty()) return@call session.apply(change(shelfOrder = order, crate = crate))
        library.checkOldShelves(expectedOldShelfIds)
        if (library.oldShelves.size >= LibraryLimits.MAX_OLD_SHELVES) {
            val text = "The ring has ${LibraryLimits.MAX_OLD_SHELVES} old labels. Throw one away first."
            fail(429, ApiErrorCode.OLD_SHELF_LIMIT, text)
        }
        val cratedBooks = library.crate.filter { it.from?.place == ItemPlace.OnShelf(shelfId) }
            .associate { it.item.id to checkNotNull(it.from).index }
        val books = shelf.itemIds.withIndex().associate { (index, id) -> id to index } + cratedBooks
        val old = KeptShelf(state.nextId("old-shelf"), shelf.name, before.indexOf(shelfId), books)
        val kept = session.kept.withoutHandOrders(listOf(ItemPlace.OnShelf(shelfId), ItemPlace.OnShelf(target.id)))
        val items = shelf.itemIds.map { library.item(it).copy(place = ItemPlace.OnShelf(target.id)) }
        val changedTarget = target.copy(itemIds = target.itemIds + shelf.itemIds)
        session.apply(
            change(items = items, shelves = listOf(changedTarget), shelfOrder = order, crate = crate),
            kept.copy(oldShelves = kept.oldShelves + old),
        )
    }

    override suspend fun restoreShelf(oldShelfId: String, index: Int?, expectedOldShelfIds: List<String>): LibraryChange = call {
        val session = state.session()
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
        val session = state.session()
        session.library.checkOldShelves(expectedOldShelfIds)
        if (session.library.oldShelves.none { it.id == oldShelfId }) oldShelvesChanged()
        session.apply(change(), session.kept.copy(oldShelves = session.kept.oldShelves.filter { it.id != oldShelfId }))
    }

    override suspend fun createCustomStatus(request: CustomStatusRequest): CreateCustomStatusResponse = call {
        val session = state.session()
        val status = request.toStatus(state.nextId("status"))
        val statuses = session.library.customStatuses
        session.library.checkStatusLimit()
        CreateCustomStatusResponse(status.id, session.apply(change(customStatuses = statuses + status)))
    }

    override suspend fun updateCustomStatus(statusId: String, request: CustomStatusRequest): LibraryChange = call {
        val session = state.session()
        val status = request.toStatus(statusId)
        session.library.customStatus(statusId)
        val statuses = session.library.customStatuses.map { if (it.id == statusId) status else it }
        session.apply(change(customStatuses = statuses))
    }

    override suspend fun deleteCustomStatus(
        statusId: String,
        replacement: BuiltInStatus,
        expectedCutStatusIds: List<String>,
    ): LibraryChange = call {
        val session = state.session()
        val library = session.library
        val status = library.customStatus(statusId)
        library.checkCutStatuses(expectedCutStatusIds)
        if (library.cutStatuses.size >= LibraryLimits.MAX_CUT_STATUSES) {
            fail(429, ApiErrorCode.CUT_STATUS_LIMIT, "You have ${LibraryLimits.MAX_CUT_STATUSES} cut ribbons. Throw one away first.")
        }
        fun LibraryItem.hasStatus() = this.status == StatusRef.Custom(statusId)
        fun LibraryItem.replaced() = copy(status = StatusRef.BuiltIn(replacement))
        val items = library.items.filter { it.hasStatus() }.map { it.replaced() }
        val crate = library.crate.map { if (it.item.hasStatus()) it.copy(item = it.item.replaced()) else it }
        val change = change(items = items, customStatuses = library.customStatuses - status, crate = crate.takeIf { it != library.crate })
        val books = (library.items + library.crate.map { it.item }).filter { it.hasStatus() }.mapTo(mutableSetOf()) { it.id }
        val cut = KeptStatus(status.copy(id = state.nextId("cut-status")), session.statusNumbers.getValue(statusId), books)
        session.apply(change, session.kept.copy(cutStatuses = session.kept.cutStatuses + cut))
    }

    override suspend fun restoreCustomStatus(cutStatusId: String, expectedCutStatusIds: List<String>): LibraryChange = call {
        val session = state.session()
        val library = session.library
        library.checkCutStatuses(expectedCutStatusIds)
        val cut = session.kept.cutStatuses.find { it.status.id == cutStatusId } ?: cutStatusesChanged()
        library.checkStatusLimit()
        fun LibraryItem.restored() = copy(status = StatusRef.Custom(cutStatusId))
        session.statusNumbers[cutStatusId] = cut.number
        val change = change(
            items = library.items.filter { it.id in cut.itemIds }.map { it.restored() },
            customStatuses = (library.customStatuses + cut.status).sortedBy { session.statusNumbers.getValue(it.id) },
            crate = library.crate.map { if (it.item.id in cut.itemIds) it.copy(item = it.item.restored()) else it }.takeIf { it != library.crate },
        )
        session.apply(change, session.kept.copy(cutStatuses = session.kept.cutStatuses - cut))
    }

    override suspend fun deleteCutStatus(cutStatusId: String, expectedCutStatusIds: List<String>): LibraryChange = call {
        val session = state.session()
        session.library.checkCutStatuses(expectedCutStatusIds)
        if (session.library.cutStatuses.none { it.id == cutStatusId }) cutStatusesChanged()
        session.apply(change(), session.kept.copy(cutStatuses = session.kept.cutStatuses.filter { it.status.id != cutStatusId }))
    }
}

/** [MemoryAccount.apply] sets the revision. */
private fun change(
    items: List<LibraryItem> = emptyList(),
    shelves: List<Shelf> = emptyList(),
    shelfOrder: List<String>? = null,
    cart: List<String>? = null,
    customStatuses: List<CustomStatus>? = null,
    crate: List<CratedBook>? = null,
) = LibraryChange(
    revision = 0,
    items = items,
    shelves = shelves,
    shelfOrder = shelfOrder,
    cart = cart,
    customStatuses = customStatuses,
    crate = crate,
)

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

private fun Library.checkPlace(place: ItemPlace) {
    if (place is ItemPlace.OnShelf) shelf(place.shelfId)
}

private fun checkTarget(place: ItemPlace) {
    if (place == ItemPlace.Crate) badRequest("The crate isn't a place for this request.")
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
        )
    }
}

/** The crate after the delete of a shelf, or `null` when no book in it was on this shelf. */
private fun Library.crateAfterDelete(shelfId: String, targetId: String?): List<CratedBook>? =
    crate.map { it.afterDeleteOf(shelfId, targetId) }.takeIf { it != crate }

internal fun LibraryItem.checkNotInCrate() {
    if (place == ItemPlace.Crate) conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY, "This book is in the crate. Take it back first.")
}

private fun LibraryItem.checkUntouched() {
    val isWritten = reads.isNotEmpty() || opinion != null || privateNotes != null || crossedOut.isNotEmpty()
    if (place != ItemPlace.Cart || isWritten) {
        conflict(ApiErrorCode.ITEM_NOT_NEW, "Only a new book on the cart can go away at once. Put this book into the crate.")
    }
}

private fun LibraryItem.checkInLibrary() {
    checkNotInCrate()
    if (place == ItemPlace.Cart) {
        conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY, "This book is on the cart. Move it to a shelf first.")
    }
}

private fun Library.idsAt(place: ItemPlace): List<String> = itemIds(place) ?: notFound("This shelf doesn't exist.")

private fun Library.changeLists(lists: Map<ItemPlace, List<String>>, items: List<LibraryItem> = emptyList()) =
    change(
        items = items,
        shelves = lists.mapNotNull { (place, ids) ->
            (place as? ItemPlace.OnShelf)?.let { shelf(it.shelfId).copy(itemIds = ids) }
        },
        cart = lists[ItemPlace.Cart],
        crate = lists[ItemPlace.Crate]?.let { ids -> crate.filter { it.item.id in ids } },
    )

private fun checkIndex(index: Int) {
    validateIndex(index, size = 0).orBadRequest()
}

private fun List<String>.inserted(id: String, index: Int): List<String> {
    val position = validateIndex(index, size).orBadRequest()
    return take(position) + id + drop(position)
}

private fun MemoryAccount.sortedReads(reads: List<Experience>): List<Experience> =
    reads.sortedWith(
        compareBy<Experience, PartialDate?>(newestDateFirst) { read -> read.partialDate }
            .thenByDescending { readNumbers.getValue(it.id) },
    )

/** Sorts the reads and the crossed-out lines, and counts the reads above each line. A read is above an older text of itself. */
private fun MemoryAccount.inCardOrder(item: LibraryItem): LibraryItem {
    val reads = sortedReads(item.reads)
    val lines = item.crossedOut.sortedWith(
        compareBy<CrossedOutLine, PartialDate?>(newestDateFirst) { it.partialDate }
            .thenByDescending { lineNumbers.getValue(it.id).read ?: -1 }
            .thenByDescending { lineNumbers.getValue(it.id).line },
    )
    return item.copy(reads = reads, crossedOut = lines.map { line ->
        val number = lineNumbers.getValue(line.id).read ?: return@map line
        line.copy(readsAbove = reads.count { read ->
            val order = newestDateFirst.compare(read.partialDate, line.partialDate)
            order < 0 || (order == 0 && readNumbers.getValue(read.id) >= number)
        })
    })
}

private fun ReadRequest.toRead(id: String) = Experience(
    id = id,
    date = date?.let { PartialDate.parse(it).orBadRequest().toString() },
    ratingQuarters = checkedRating(ratingQuarters),
    review = checkedReview(review),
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
