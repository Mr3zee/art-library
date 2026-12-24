package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.BookRead
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.CutStatus
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.OldShelf
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.toApi
import io.github.mr3zee.artlibrary.api.library.toDomain
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.toProblem
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.afterNewRead
import io.github.mr3zee.artlibrary.domain.newestDateFirst
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

/** The ID of a read until the server gives it one. */
internal const val UNSAVED_READ_ID = "unsaved-read"

/**
 * Sends a change and returns `null` when the library has it. After an unknown result, the store has loaded the
 * library again, and [isSaved] looks for the change in it.
 */
internal suspend fun LibraryStore.save(
    preview: (Library) -> Library,
    send: suspend LibraryApi.(Library) -> LibraryChange,
    isSaved: (Library) -> Boolean = { false },
): Problem? {
    val result = change(preview, send)
    // The change ends also when another reader took the place of its caller. The rest of the work must not run then.
    currentCoroutineContext().ensureActive()
    if (result is ChangeResult.Unknown) {
        val library = state.value.current
        if (library != null && isSaved(library)) return null
    }
    return result.toProblem()
}

internal fun BookRead.matches(request: ReadRequest): Boolean =
    date == request.date && ratingQuarters == request.ratingQuarters && review == request.review

private fun Library.withItem(id: String, change: (LibraryItem) -> LibraryItem): Library =
    copy(items = items.map { if (it.id == id) change(it) else it })

internal fun Library.itemWithRead(readId: String): LibraryItem? = items.find { item -> item.reads.any { it.id == readId } }

internal fun Library.withoutItem(itemId: String): Library {
    val item = item(itemId) ?: return this
    return withItemIds(item.place, itemIds(item.place).orEmpty() - itemId).withoutOldShelvesOf(itemId).withoutCutStatusOf(itemId)
        .copy(items = items - item)
}

internal fun Library.withNewRead(itemId: String, request: ReadRequest): Library = withItem(itemId) { item ->
    item.copy(
        reads = item.reads.withRead(request.toRead(UNSAVED_READ_ID)),
        status = item.status?.toDomain()?.afterNewRead()?.toApi(),
    )
}.let { if (it.item(itemId)?.status == item(itemId)?.status) it else it.withoutCutStatusOf(itemId) }

internal fun Library.withChangedRead(readId: String, request: ReadRequest): Library {
    val item = itemWithRead(readId) ?: return this
    val read = request.toRead(readId)
    val isSameDate = item.reads.any { it.id == readId && it.date == read.date }
    val reads = if (isSameDate) item.reads.map { if (it.id == readId) read else it }
    else item.reads.filter { it.id != readId }.withRead(read)
    return withItem(item.id) { it.copy(reads = reads) }
}

internal fun Library.withoutRead(readId: String): Library {
    val item = itemWithRead(readId) ?: return this
    return withItem(item.id) { it.copy(reads = it.reads.filter { read -> read.id != readId }) }
}

internal fun Library.withOpinion(itemId: String, opinion: Opinion?): Library =
    withItem(itemId) { if (it.place == ItemPlace.Cart) it else it.copy(opinion = opinion) }

internal fun Library.withPrivateNotes(itemId: String, notes: String?): Library = withItem(itemId) { it.copy(privateNotes = notes) }

/** Returns `null` for a line without a rating and a review. */
internal fun ReadRequest.toOpinion(): Opinion? =
    if (ratingQuarters == null && review == null) null else Opinion(ratingQuarters, review)

internal fun Opinion.toRequest() = ReadRequest(date = null, ratingQuarters, review)

internal fun BookRead.toRequest() = ReadRequest(date, ratingQuarters, review)

private fun ReadRequest.toRead(id: String) = BookRead(id, date, ratingQuarters, review)

/**
 * Adds a read as the last added one. A changed read can be older than another read with the same date. Then the answer of the
 * server puts it one or more places lower.
 */
private fun List<BookRead>.withRead(read: BookRead): List<BookRead> {
    val newer = takeWhile { newestDateFirst.compare(it.partialDate, read.partialDate) < 0 }
    return newer + read + drop(newer.size)
}

internal fun Library.withStatus(itemId: String, status: StatusRef): Library =
    withoutCutStatusOf(itemId).withItem(itemId) { if (it.place == ItemPlace.Cart) it else it.copy(status = status) }

internal fun Library.withFormat(itemId: String, format: BookFormat?): Library = withItem(itemId) { it.copy(format = format) }

internal fun Library.withHidden(itemId: String, isHidden: Boolean): Library = withItem(itemId) { it.copy(hidden = isHidden) }

internal fun Library.withCustomStatus(status: CustomStatus): Library =
    copy(customStatuses = customStatuses.map { if (it.id == status.id) status else it })

internal fun Library.withoutCustomStatus(statusId: String, replacement: BuiltInStatus): Library {
    fun LibraryItem.replaced() = if (status == StatusRef.Custom(statusId)) copy(status = StatusRef.BuiltIn(replacement)) else this
    val status = customStatuses.find { it.id == statusId } ?: return this
    val books = (items + crate.map { it.item }).filter { it.status == StatusRef.Custom(statusId) }.map { it.id }
    return copy(
        items = items.map { it.replaced() },
        customStatuses = customStatuses - status,
        crate = crate.map { it.copy(item = it.item.replaced()) },
        cutStatuses = cutStatuses + CutStatus(unsavedId(statusId), status.name, status.color, books),
    )
}

/** Until the server answers, a thing that the user removed has this ID, and the user can't bring it back. */
private fun unsavedId(id: String) = "$UNSAVED_PREFIX$id"

internal fun isUnsaved(id: String): Boolean = id.startsWith(UNSAVED_PREFIX)

private const val UNSAVED_PREFIX = "unsaved-"

internal fun Library.withShelfName(shelfId: String, name: String): Library =
    copy(shelves = shelves.map { if (it.id == shelfId) it.copy(name = name) else it })

internal fun Library.withMovedShelf(shelfId: String, index: Int): Library {
    val shelf = shelves.find { it.id == shelfId } ?: return this
    val rest = shelves - shelf
    val position = index.coerceIn(0, rest.size)
    return copy(shelves = rest.take(position) + shelf + rest.drop(position))
}

/** Returns the same library when the shelf has books and [moveItemsToShelfId] doesn't exist. */
internal fun Library.withoutShelf(shelfId: String, moveItemsToShelfId: String?): Library {
    val shelf = shelves.find { it.id == shelfId } ?: return this
    val target = shelves.find { it.id == moveItemsToShelfId && it.id != shelfId }
    val rest = shelves - shelf
    if (shelf.itemIds.isNotEmpty() && target == null) return this
    val crate = crate.map { it.afterDeleteOf(shelfId, target?.id) }
    if (target == null || shelf.itemIds.isEmpty()) return copy(shelves = rest, crate = crate)
    val moved = shelf.itemIds.toSet()
    return copy(
        shelves = rest.map { if (it.id == target.id) it.copy(itemIds = it.itemIds + shelf.itemIds, handOrder = emptyList()) else it },
        items = items.map { if (it.id in moved) it.copy(place = ItemPlace.OnShelf(target.id)) else it },
        crate = crate,
        oldShelves = oldShelves + OldShelf(unsavedId(shelfId), shelf.name, shelf.itemIds, shelves.indexOf(shelf)),
    )
}

/** Returns the library after [LibraryApi.restoreShelf], or the same library when the label isn't on the ring any more. */
internal fun Library.withRestoredShelf(oldShelfId: String, index: Int?): Library {
    val old = oldShelves.find { it.id == oldShelfId } ?: return this
    val books = old.itemIds.toSet()
    val place = ItemPlace.OnShelf(old.id)
    val sources = items.filter { it.id in books }.map { it.place }.distinct()
    val without = sources.fold(this) { library, source -> library.withItemIds(source, library.itemIds(source).orEmpty() - books) }
    val position = (index ?: old.index).coerceIn(0, shelves.size)
    return without.copy(
        shelves = without.shelves.take(position) + Shelf(old.id, old.name, old.itemIds) + without.shelves.drop(position),
        items = items.map { if (it.id in books) it.copy(place = place) else it },
        // A label that came to the ring later doesn't have these books any more.
        oldShelves = oldShelves.takeWhile { it != old } + oldShelves.dropWhile { it != old }.drop(1).map { it.copy(itemIds = it.itemIds - books) },
    )
}
