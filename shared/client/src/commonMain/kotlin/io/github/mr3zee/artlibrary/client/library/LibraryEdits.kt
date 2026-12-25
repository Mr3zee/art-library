package io.github.mr3zee.artlibrary.client.library

import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.Copies
import io.github.mr3zee.artlibrary.api.library.CrossedOutKind
import io.github.mr3zee.artlibrary.api.library.CrossedOutLine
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
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.afterNewExperience
import io.github.mr3zee.artlibrary.domain.newestDateFirst
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

private const val UNSAVED = "unsaved-"

/** The ID of a new read until the server gives it one. */
internal const val UNSAVED_READ_ID = "${UNSAVED}read"

/** The server didn't answer yet, so the user can't change this read or this crossed-out line, or bring this thing back. */
internal fun isUnsaved(id: String): Boolean = id.startsWith(UNSAVED)

/**
 * Sends a change and returns `null` when the library has it. After an unknown result, the store has loaded the
 * library again, and [isSaved] looks for the change in it.
 */
internal suspend fun LibraryStore.save(
    preview: (Library) -> Library,
    send: suspend LibraryApi.(Library) -> LibraryChange,
    isSaved: (Library) -> Boolean = { false },
): Problem? = trySave(preview, send, isSaved)?.toProblem()

/** The same as [save], with the result itself. `null`: the library has the change. */
internal suspend fun LibraryStore.trySave(
    preview: (Library) -> Library,
    send: suspend LibraryApi.(Library) -> LibraryChange,
    isSaved: (Library) -> Boolean = { false },
): ChangeResult? {
    val result = change(preview, send)
    // The change ends also when another reader took the place of its caller. The rest of the work must not run then.
    currentCoroutineContext().ensureActive()
    if (result is ChangeResult.Unknown) {
        val library = state.value.current
        if (library != null && isSaved(library)) return null
    }
    return result.takeIf { it !is ChangeResult.Saved }
}

/** The next try after a failure of [save]. The server can have saved the change of the first try, and then it isn't sent again. */
internal suspend fun LibraryStore.saveAgain(
    preview: (Library) -> Library,
    send: suspend LibraryApi.(Library) -> LibraryChange,
    isSaved: (Library) -> Boolean,
): Problem? {
    load()
    currentCoroutineContext().ensureActive()
    return if (state.value.current?.let(isSaved) == true) null else save(preview, send, isSaved)
}

internal fun Experience.matches(request: ReadRequest): Boolean =
    toRequest() == request

internal fun Library.withItem(id: String, change: (LibraryItem) -> LibraryItem): Library =
    copy(items = items.map { if (it.id == id) change(it) else it })

internal fun Library.itemWithRead(readId: String): LibraryItem? = items.find { item -> item.reads.any { it.id == readId } }

internal fun Library.withoutItem(itemId: String): Library {
    val item = item(itemId) ?: return this
    return withItemIds(item.place, itemIds(item.place).orEmpty() - itemId).withoutOldShelvesOf(itemId).withoutCutStatusOf(itemId)
        .copy(items = items - item)
}

internal fun Library.withNewRead(itemId: String, request: ReadRequest): Library = withItem(itemId) { item ->
    item.withRead(request.toRead(UNSAVED_READ_ID)).copy(status = item.status?.toDomain()?.afterNewExperience()?.toApi())
}.let { if (it.item(itemId)?.status == item(itemId)?.status) it else it.withoutCutStatusOf(itemId) }

internal fun Library.withChangedRead(readId: String, request: ReadRequest): Library {
    val item = itemWithRead(readId) ?: return this
    val read = request.toRead(readId)
    return withItem(item.id) {
        if (it.reads.any { old -> old.id == readId && old.date == read.date }) it.copy(reads = it.reads.map { old -> if (old.id == readId) read else old })
        else it.withoutRead(readId).withRead(read)
    }
}

/** The opinion becomes the new read, so it leaves no crossed-out line. */
internal fun Library.withFinishedOpinion(itemId: String, request: ReadRequest): Library =
    withItem(itemId) { it.copy(opinion = null) }.withNewRead(itemId, request)

/** @param opinion `null` crosses the opinion out */
internal fun Library.withOpinion(itemId: String, opinion: Opinion?): Library = withItem(itemId) {
    if (it.place == ItemPlace.Cart) it else (if (opinion == null) it.withCrossedOutOpinion() else it).copy(opinion = opinion)
}

/** @param notes `null` crosses the notes out */
internal fun Library.withPrivateNotes(itemId: String, notes: String?): Library =
    withItem(itemId) { (if (notes == null) it.withCrossedOutNotes() else it).copy(privateNotes = notes) }

internal fun Library.withCrossedOutRead(readId: String): Library {
    val item = itemWithRead(readId) ?: return this
    return withItem(item.id) {
        val index = it.reads.indexOfFirst { read -> read.id == readId }
        val line = it.reads[index].run { CrossedOutLine("${UNSAVED}line-$id", CrossedOutKind.READ, date, ratingQuarters, review, readsAbove = index, venue = venue, extent = extent, minutes = minutes) }
        // The lines above the read stay above its line.
        val above = it.crossedOut.takeWhile { other -> other.kind == CrossedOutKind.READ && other.readsAbove <= index }
        val rest = it.withoutRead(readId)
        rest.copy(crossedOut = rest.crossedOut.take(above.size) + line + rest.crossedOut.drop(above.size))
    }
}

/** Returns the library after [LibraryApi.restoreLine]. */
internal fun Library.withRestoredLine(lineId: String): Library {
    val item = itemWithLine(lineId) ?: return this
    val index = item.crossedOut.indexOfFirst { it.id == lineId }
    val line = item.crossedOut[index]
    return withItem(item.id) {
        when (line.kind) {
            CrossedOutKind.READ -> it.copy(
                reads = it.reads.take(line.readsAbove) + line.toRequest().toRead("$UNSAVED_READ_ID-$lineId") + it.reads.drop(line.readsAbove),
                crossedOut = it.crossedOut.take(index) +
                    it.crossedOut.drop(index + 1).map { other -> if (other.kind == CrossedOutKind.READ) other.copy(readsAbove = other.readsAbove + 1) else other },
            )
            CrossedOutKind.OPINION -> it.withoutLine(lineId).withCrossedOutOpinion().copy(opinion = line.toRequest().toOpinion())
            CrossedOutKind.NOTES -> it.withoutLine(lineId).withCrossedOutNotes().copy(privateNotes = line.text)
        }
    }
}

internal fun Library.withoutLine(lineId: String): Library {
    val item = itemWithLine(lineId) ?: return this
    return withItem(item.id) { it.withoutLine(lineId) }
}

internal fun Library.itemWithLine(lineId: String): LibraryItem? = items.find { item -> item.crossedOut.any { it.id == lineId } }

private fun LibraryItem.withoutLine(lineId: String) = copy(crossedOut = crossedOut.filter { it.id != lineId })

private fun LibraryItem.withCrossedOutOpinion(): LibraryItem =
    opinion?.let { withFirstLine(CrossedOutLine(newLineId(), CrossedOutKind.OPINION, date = null, it.ratingQuarters, it.review)) } ?: this

private fun LibraryItem.withCrossedOutNotes(): LibraryItem =
    privateNotes?.let { withFirstLine(CrossedOutLine(newLineId(), CrossedOutKind.NOTES, text = it)) } ?: this

private fun LibraryItem.newLineId() = "${UNSAVED}line-${crossedOut.size}"

/** Adds a line without a date before the other ones. */
private fun LibraryItem.withFirstLine(line: CrossedOutLine): LibraryItem {
    val reads = crossedOut.takeWhile { it.kind == CrossedOutKind.READ }
    return copy(crossedOut = reads + line + crossedOut.drop(reads.size))
}

private fun LibraryItem.withoutRead(readId: String): LibraryItem {
    val index = reads.indexOfFirst { it.id == readId }
    if (index < 0) return this
    return copy(
        reads = reads.filter { it.id != readId },
        crossedOut = crossedOut.map { if (it.readsAbove > index) it.copy(readsAbove = it.readsAbove - 1) else it },
    )
}

private fun CrossedOutLine.toRequest() = ReadRequest(date, ratingQuarters, text, venue, extent, minutes)

/** Returns `null` for a line without a rating and a review. */
internal fun ReadRequest.toOpinion(): Opinion? =
    if (ratingQuarters == null && review == null) null else Opinion(ratingQuarters, review)

internal fun Opinion.toRequest() = ReadRequest(date = null, ratingQuarters, review)

internal fun Experience.toRequest() = ReadRequest(date, ratingQuarters, review, venue, extent, minutes)

private fun ReadRequest.toRead(id: String) = Experience(id, date, ratingQuarters, review, season = null, venue, extent, minutes)

/**
 * Adds a read as the last added one. A changed read can be older than another read with the same date. Then the answer of the
 * server puts it one or more places lower.
 */
private fun LibraryItem.withRead(read: Experience): LibraryItem {
    fun isNewer(date: PartialDate?) = newestDateFirst.compare(date, read.partialDate) < 0
    val newer = reads.takeWhile { isNewer(it.partialDate) }
    return copy(
        reads = newer + read + reads.drop(newer.size),
        crossedOut = crossedOut.map { if (it.kind != CrossedOutKind.READ || isNewer(it.partialDate)) it else it.copy(readsAbove = it.readsAbove + 1) },
    )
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
private fun unsavedId(id: String) = "$UNSAVED$id"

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

internal fun Library.withCopies(itemId: String, copies: Copies): Library =
    withItem(itemId) { it.copy(edition = copies.edition, holdings = copies.holdings) }

/** @param minutes `null`: the total is the sum of the plays again */
internal fun Library.withTotalMinutes(itemId: String, minutes: Int?): Library = withItem(itemId) { it.copy(ownTotalMinutes = minutes) }
