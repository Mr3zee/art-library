package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.AddItemResponse
import io.github.mr3zee.artlibrary.api.library.AddReadResponse
import io.github.mr3zee.artlibrary.api.library.BookRead
import io.github.mr3zee.artlibrary.api.library.CreateCustomStatusResponse
import io.github.mr3zee.artlibrary.api.library.CreateShelfResponse
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.CustomStatusRequest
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
import io.github.mr3zee.artlibrary.api.library.toApi
import io.github.mr3zee.artlibrary.api.library.toDomain
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.github.mr3zee.artlibrary.client.library.TaggedLibrary
import io.github.mr3zee.artlibrary.client.library.partialDate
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
        val library = state.session().library.run { copy(editions = items.mapNotNull { state.editions[it.editionId]?.edition }) }
        val account = state.session().account.id
        val answer = tagged[account]?.takeIf { it.library == library } ?: TaggedLibrary(library, "library-${++tags}")
        tagged[account] = answer
        answer.takeIf { it.tag != known }
    }

    override suspend fun addItem(editionId: String, target: ItemTarget): AddItemResponse = call {
        val session = state.session()
        val library = session.library
        checkIndex(target.index)
        val edition = state.editions[editionId]?.edition
            ?: fail(404, ApiErrorCode.EDITION_NOT_FOUND, "This edition doesn't exist.")
        library.checkPlace(target.place)
        if (library.items.any { it.editionId == editionId }) {
            conflict(ApiErrorCode.ALREADY_IN_LIBRARY, "You have this book already.")
        }

        val item = LibraryItem(
            id = state.nextId("item"),
            editionId = editionId,
            place = target.place,
            status = initialStatus(target.place),
            addedAt = state.clock.now(),
        )
        val list = library.itemIds(target.place).inserted(item.id, target.index)
        val change = library.changeLists(mapOf(target.place to list), listOf(item))
        AddItemResponse(item.id, session.apply(change.copy(editions = listOf(edition))))
    }

    override suspend fun moveItem(itemId: String, target: ItemTarget): LibraryChange = call {
        val session = state.session()
        val library = session.library
        checkIndex(target.index)
        val item = library.item(itemId)
        library.checkPlace(target.place)
        if (target.place == ItemPlace.Cart && (item.reads.isNotEmpty() || item.opinion != null)) {
            conflict(ApiErrorCode.ITEM_HAS_READS, "This book has a read, a rating, or a review, so it can't move to the cart.")
        }

        val status = if (item.place == ItemPlace.Cart || target.place == ItemPlace.Cart) initialStatus(target.place)
        else item.status
        val source = library.itemIds(item.place) - itemId
        val rest = if (item.place == target.place) source else library.itemIds(target.place)
        // For a move inside one list, the second entry replaces the first one.
        val lists = mapOf(item.place to source) + (target.place to rest.inserted(itemId, target.index))
        session.apply(library.changeLists(lists, listOf(item.copy(place = target.place, status = status))))
    }

    override suspend fun removeItem(itemId: String): LibraryChange = call {
        val session = state.session()
        val library = session.library
        val item = library.item(itemId)
        val lists = mapOf(item.place to library.itemIds(item.place) - itemId)
        session.apply(library.changeLists(lists).copy(removedItemIds = listOf(itemId)))
    }

    override suspend fun setStatus(itemId: String, status: StatusRef): LibraryChange = call {
        val session = state.session()
        val library = session.library
        val item = library.item(itemId)
        if (status is StatusRef.Custom) library.customStatus(status.statusId)
        item.checkInLibrary()
        session.apply(change(items = listOf(item.copy(status = status))))
    }

    override suspend fun setFormat(itemId: String, format: BookFormat?): LibraryChange = call {
        val session = state.session()
        val item = session.library.item(itemId)
        session.apply(change(items = listOf(item.copy(format = format))))
    }

    override suspend fun setOpinion(itemId: String, request: OpinionRequest): LibraryChange = call {
        val session = state.session()
        val opinion = request.toOpinion()
        val item = session.library.item(itemId)
        item.checkInLibrary()
        session.apply(change(items = listOf(item.copy(opinion = opinion))))
    }

    override suspend fun setPrivateNotes(itemId: String, request: PrivateNotesRequest): LibraryChange = call {
        val session = state.session()
        val notes = validatePrivateNotes(request.text).orBadRequest().ifEmpty { null }
        val item = session.library.item(itemId)
        session.apply(change(items = listOf(item.copy(privateNotes = notes))))
    }

    override suspend fun addRead(itemId: String, request: ReadRequest): AddReadResponse = call {
        val session = state.session()
        val read = request.toRead(state.nextId("read"))
        val item = session.library.item(itemId)
        item.checkInLibrary()

        session.readNumbers[read.id] = state.nextNumber()
        val changed = item.copy(
            reads = session.sortedReads(item.reads + read),
            status = item.status?.toDomain()?.afterNewRead()?.toApi(),
        )
        AddReadResponse(read.id, session.apply(change(items = listOf(changed))))
    }

    override suspend fun updateRead(readId: String, request: ReadRequest): LibraryChange = call {
        val session = state.session()
        val read = request.toRead(readId)
        val item = session.library.itemWithRead(readId)
        val reads = session.sortedReads(item.reads.map { if (it.id == readId) read else it })
        session.apply(change(items = listOf(item.copy(reads = reads))))
    }

    override suspend fun deleteRead(readId: String): LibraryChange = call {
        val session = state.session()
        val item = session.library.itemWithRead(readId)
        session.apply(change(items = listOf(item.copy(reads = item.reads.filter { it.id != readId }))))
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
        session.apply(change(shelves = listOf(shelf.copy(itemIds = itemIds.toList()))))
    }

    override suspend fun deleteShelf(shelfId: String, moveItemsToShelfId: String?): LibraryChange = call {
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

        val order = library.shelves.map { it.id } - shelfId
        if (target == null || shelf.itemIds.isEmpty()) return@call session.apply(change(shelfOrder = order))
        val items = shelf.itemIds.map { library.item(it).copy(place = ItemPlace.OnShelf(target.id)) }
        val changedTarget = target.copy(itemIds = target.itemIds + shelf.itemIds)
        session.apply(change(items = items, shelves = listOf(changedTarget), shelfOrder = order))
    }

    override suspend fun createCustomStatus(request: CustomStatusRequest): CreateCustomStatusResponse = call {
        val session = state.session()
        val status = request.toStatus(state.nextId("status"))
        val statuses = session.library.customStatuses
        if (statuses.size >= LibraryLimits.MAX_CUSTOM_STATUSES) {
            fail(
                429,
                ApiErrorCode.CUSTOM_STATUS_LIMIT,
                "You have ${LibraryLimits.MAX_CUSTOM_STATUSES} statuses of your own. Delete one first.",
            )
        }
        CreateCustomStatusResponse(status.id, session.apply(change(customStatuses = statuses + status)))
    }

    override suspend fun updateCustomStatus(statusId: String, request: CustomStatusRequest): LibraryChange = call {
        val session = state.session()
        val status = request.toStatus(statusId)
        session.library.customStatus(statusId)
        val statuses = session.library.customStatuses.map { if (it.id == statusId) status else it }
        session.apply(change(customStatuses = statuses))
    }

    override suspend fun deleteCustomStatus(statusId: String, replacement: BuiltInStatus): LibraryChange = call {
        val session = state.session()
        val library = session.library
        val status = library.customStatus(statusId)
        val items = library.items
            .filter { it.status == StatusRef.Custom(statusId) }
            .map { it.copy(status = StatusRef.BuiltIn(replacement)) }
        session.apply(change(items = items, customStatuses = library.customStatuses - status))
    }
}

/** [MemoryAccount.apply] sets the revision. */
private fun change(
    items: List<LibraryItem> = emptyList(),
    shelves: List<Shelf> = emptyList(),
    shelfOrder: List<String>? = null,
    cart: List<String>? = null,
    customStatuses: List<CustomStatus>? = null,
) = LibraryChange(
    revision = 0,
    items = items,
    shelves = shelves,
    shelfOrder = shelfOrder,
    cart = cart,
    customStatuses = customStatuses,
)

private fun initialStatus(place: ItemPlace): StatusRef? = when (place) {
    ItemPlace.Cart -> null
    is ItemPlace.OnShelf -> ItemStatus.INITIAL.toApi()
}

private fun Library.item(id: String): LibraryItem =
    items.find { it.id == id } ?: notFound("This book isn't in your library.")

private fun Library.itemWithRead(readId: String): LibraryItem =
    items.find { item -> item.reads.any { it.id == readId } } ?: notFound("This read doesn't exist.")

private fun Library.shelf(id: String): Shelf =
    shelves.find { it.id == id } ?: notFound("This shelf doesn't exist.")

private fun Library.customStatus(id: String): CustomStatus =
    customStatuses.find { it.id == id } ?: notFound("This status doesn't exist.")

private fun Library.checkPlace(place: ItemPlace) {
    if (place is ItemPlace.OnShelf) shelf(place.shelfId)
}

private fun LibraryItem.checkInLibrary() {
    if (place == ItemPlace.Cart) {
        conflict(ApiErrorCode.ITEM_NOT_IN_LIBRARY, "This book is on the cart. Move it to a shelf first.")
    }
}

private fun Library.itemIds(place: ItemPlace): List<String> = when (place) {
    ItemPlace.Cart -> cart
    is ItemPlace.OnShelf -> shelf(place.shelfId).itemIds
}

private fun Library.changeLists(lists: Map<ItemPlace, List<String>>, items: List<LibraryItem> = emptyList()) =
    change(
        items = items,
        shelves = lists.mapNotNull { (place, ids) ->
            (place as? ItemPlace.OnShelf)?.let { shelf(it.shelfId).copy(itemIds = ids) }
        },
        cart = lists[ItemPlace.Cart],
    )

private fun checkIndex(index: Int) {
    validateIndex(index, size = 0).orBadRequest()
}

private fun List<String>.inserted(id: String, index: Int): List<String> {
    val position = validateIndex(index, size).orBadRequest()
    return take(position) + id + drop(position)
}

private fun MemoryAccount.sortedReads(reads: List<BookRead>): List<BookRead> =
    reads.sortedWith(
        compareBy<BookRead, PartialDate?>(newestDateFirst) { read -> read.partialDate }
            .thenByDescending { readNumbers.getValue(it.id) },
    )

private fun ReadRequest.toRead(id: String) = BookRead(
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
