package io.github.mr3zee.artlibrary.federation.remote

import io.github.mr3zee.artlibrary.federation.grpc.Room
import io.github.mr3zee.artlibrary.federation.grpc.VERSION_BYTES
import io.github.mr3zee.artlibrary.federation.grpc.packRoom
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.SharedBookFormat
import io.github.mr3zee.artlibrary.federation.v1.SharedBuiltInStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedCart
import io.github.mr3zee.artlibrary.federation.v1.SharedCover
import io.github.mr3zee.artlibrary.federation.v1.SharedCustomStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedEdition
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionKey
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionSource
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryBatch
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedRead
import io.github.mr3zee.artlibrary.federation.v1.SharedShelf
import io.github.mr3zee.artlibrary.federation.v1.SharedStatus
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.presence
import java.time.DateTimeException
import java.time.LocalDate
import kotlinx.io.bytestring.ByteString

/** What another instance answered to a read of a library, after all checks. */
internal sealed interface RemoteRoom {
    /** The visitor sees the current version already. */
    class Unchanged(val version: ByteString) : RemoteRoom

    /** @property room has clean texts, only known values, and no `more_reads` */
    class Open(val room: Room) : RemoteRoom
}

// The frozen limits of `artlibrary.federation.v1`. They don't follow `shared/domain`, because the other instance can have another release.
private const val MAX_SHELVES = 500
private const val MAX_ITEMS = 20_000
private const val MAX_STATUSES = 100
private const val MAX_READS = 1_000
private const val MAX_NAME = 60
private const val MAX_STATUS_NAME = 30
private const val MAX_TITLE = 500
private const val MAX_AUTHORS = 50
private const val MAX_AUTHOR = 200
private const val MAX_PUBLISHER = 200
private const val MAX_REVIEW = 10_000
private const val MAX_COLORS = 5
private val PAGES = 1..100_000
private val MILLIMETERS = 1..2_000
private val RATINGS = 1..10
internal val COVER_SIDE = 1..2_000

private val ID = Regex("[A-Za-z0-9-]{1,36}")
private val COLOR = Regex("#[0-9a-f]{6}")
private val ISBN_13 = Regex("[0-9]{13}")
private val LANGUAGE = Regex("[a-z]{2,3}")
private val SOURCE_KEY = Regex("[A-Za-z0-9_-]{1,40}")
private val DATE = Regex("([0-9]{4})(?:-([0-9]{2})(?:-([0-9]{2}))?)?")

private const val NO_NAME = "Untitled"
private const val NO_COLOR = "#808080"

internal fun isSharedId(text: String): Boolean = ID.matches(text)

/**
 * Checks the answer of another instance, which can be hostile. The list of the errors and of the fallbacks is at `ReadSharedLibraryResponse` in
 * the contract.
 *
 * @param knownVersion the value in the request
 * @param ownerName the user name of the owner, for a display name without a visible character
 * @return `null` for an error in the structure. Then no part of the answer is usable.
 */
internal fun readRemoteRoom(messages: List<ReadSharedLibraryResponse>, knownVersion: ByteString?, ownerName: String): RemoteRoom? {
    val parts = messages.mapNotNull { it.part }
    val header = (parts.firstOrNull() as? ReadSharedLibraryResponse.Part.Header)?.value ?: return null
    val batches = parts.drop(1).map { (it as? ReadSharedLibraryResponse.Part.Batch)?.value ?: return null }
    if (header.version.size != VERSION_BYTES) return null
    if (header.unchanged) {
        return if (header.version == knownVersion && batches.isEmpty()) RemoteRoom.Unchanged(header.version) else null
    }
    val items = readItems(header, batches) ?: return null
    if (!hasValidLists(header, items)) return null
    val room = packRoom(header.cleaned(ownerName), items) ?: return null
    return RemoteRoom.Open(room)
}

private fun readItems(header: SharedLibraryHeader, batches: List<SharedLibraryBatch>): List<SharedItem>? {
    val count = batches.sumOf { it.items.size }
    if (count > MAX_ITEMS || count != header.itemCount) return null
    if (header.customStatuses.size > MAX_STATUSES) return null
    val statusIds = header.customStatuses.uniqueIds { it.id } ?: return null
    val onCart = if (header.presence.hasCart) header.cart.itemIds.toSet() else emptySet()
    val items = LinkedHashMap<String, SharedItem>()
    val reads = HashMap<String, MutableList<SharedRead>>()
    for (batch in batches) {
        for (item in batch.items) {
            val statusId = (item.status.kind as? SharedStatus.Kind.CustomStatusId)?.value
            if (!isSharedId(item.id) || statusId != null && statusId !in statusIds) return null
            if (items.put(item.id, item) != null) return null
            reads[item.id] = item.reads.toMutableList()
        }
        for (more in batch.moreReads) (reads[more.itemId] ?: return null) += more.reads
        // The parser made all these objects already, so this check needs no lower limit for the complete library.
        if (batch.items.any { reads.getValue(it.id).size > MAX_READS } || batch.moreReads.any { reads.getValue(it.itemId).size > MAX_READS }) {
            return null
        }
    }
    return items.values.map { it.cleaned(isOnCart = it.id in onCart, reads.getValue(it.id)) }
}

/** Each item is in exactly one list, one time. */
private fun hasValidLists(header: SharedLibraryHeader, items: List<SharedItem>): Boolean {
    if (header.shelves.size > MAX_SHELVES || header.shelves.uniqueIds { it.id } == null) return false
    val listed = header.shelves.flatMap { it.itemIds } + if (header.presence.hasCart) header.cart.itemIds else emptyList()
    val unique = listed.toSet()
    return listed.size == unique.size && unique.size == items.size && items.all { it.id in unique }
}

/** Returns `null` when an ID isn't valid or exists two times. */
private fun <T> List<T>.uniqueIds(id: (T) -> String): Set<String>? =
    map(id).takeIf { ids -> ids.all(::isSharedId) }?.toSet()?.takeIf { it.size == size }

private fun SharedLibraryHeader.cleaned(ownerName: String) = SharedLibraryHeader {
    val header = this@cleaned
    ownerDisplayName = line(header.ownerDisplayName, MAX_NAME) ?: ownerName
    shelves = header.shelves.map { shelf ->
        SharedShelf {
            id = shelf.id
            name = line(shelf.name, MAX_NAME) ?: NO_NAME
            itemIds = shelf.itemIds
        }
    }
    if (header.presence.hasCart) cart = SharedCart { itemIds = header.cart.itemIds }
    customStatuses = header.customStatuses.map { status ->
        SharedCustomStatus {
            id = status.id
            name = line(status.name, MAX_STATUS_NAME) ?: NO_NAME
            color = status.color.takeIf(COLOR::matches) ?: NO_COLOR
        }
    }
    itemCount = header.itemCount
    version = header.version
}

private fun SharedItem.cleaned(isOnCart: Boolean, allReads: List<SharedRead>) = SharedItem {
    val item = this@cleaned
    id = item.id
    edition = item.edition.cleaned()
    if (item.presence.hasStatus && !isOnCart) item.status.takeIf { it.isKnown() }?.let { status = it }
    if (item.presence.hasFormat && item.format != SharedBookFormat.UNSPECIFIED && item.format !is SharedBookFormat.UNRECOGNIZED) {
        format = item.format
    }
    reads = allReads.map { it.cleaned() }
}

private fun SharedStatus.isKnown(): Boolean = when (val kind = kind) {
    is SharedStatus.Kind.CustomStatusId -> true
    is SharedStatus.Kind.BuiltIn -> kind.value != SharedBuiltInStatus.UNSPECIFIED && kind.value !is SharedBuiltInStatus.UNRECOGNIZED
    null -> false
}

private fun SharedRead.cleaned() = SharedRead {
    val read = this@cleaned
    if (read.presence.hasDate && isDate(read.date)) date = read.date
    if (read.presence.hasRating && read.rating in RATINGS) rating = read.rating
    if (read.presence.hasReview) cut(cleanLines(read.review), MAX_REVIEW)?.let { review = it }
}

private fun SharedEdition.cleaned() = SharedEdition {
    val edition = this@cleaned
    if (edition.presence.hasSourceKey) edition.sourceKey.takeIf { it.isKnown() }?.let { sourceKey = it }
    title = line(edition.title, MAX_TITLE) ?: NO_NAME
    if (edition.presence.hasSubtitle) line(edition.subtitle, MAX_TITLE)?.let { subtitle = it }
    authors = edition.authors.take(MAX_AUTHORS).mapNotNull { line(it, MAX_AUTHOR) }
    if (edition.presence.hasPublisher) line(edition.publisher, MAX_PUBLISHER)?.let { publisher = it }
    if (edition.presence.hasPublishDate && isDate(edition.publishDate)) publishDate = edition.publishDate
    if (edition.presence.hasIsbn13 && ISBN_13.matches(edition.isbn13)) isbn13 = edition.isbn13
    if (edition.presence.hasPageCount && edition.pageCount in PAGES) pageCount = edition.pageCount
    if (edition.presence.hasHeightMm && edition.heightMm in MILLIMETERS) heightMm = edition.heightMm
    if (edition.presence.hasWidthMm && edition.widthMm in MILLIMETERS) widthMm = edition.widthMm
    if (edition.presence.hasThicknessMm && edition.thicknessMm in MILLIMETERS) thicknessMm = edition.thicknessMm
    if (edition.presence.hasLanguage && LANGUAGE.matches(edition.language)) language = edition.language
    if (edition.presence.hasCover && edition.cover.width in COVER_SIDE && edition.cover.height in COVER_SIDE) cover = SharedCover {
        width = edition.cover.width
        height = edition.cover.height
        dominantColors = edition.cover.dominantColors.take(MAX_COLORS).filter(COLOR::matches).ifEmpty { listOf(NO_COLOR) }
    }
}

private fun SharedEditionKey.isKnown(): Boolean =
    (source == SharedEditionSource.OPEN_LIBRARY || source == SharedEditionSource.GOOGLE_BOOKS) && SOURCE_KEY.matches(key)

private fun isDate(text: String): Boolean {
    val (year, month, day) = DATE.matchEntire(text)?.destructured ?: return false
    if (year.toInt() == 0) return false
    return try {
        LocalDate.of(year.toInt(), month.ifEmpty { "1" }.toInt(), day.ifEmpty { "1" }.toInt())
        true
    } catch (_: DateTimeException) {
        false
    }
}

/** Returns `null` when nothing visible is left. */
private fun line(text: String, maxLength: Int): String? = cut(cleanName(text), maxLength)

/** Counts characters and not UTF-16 units, so it never cuts one in half. */
private fun cut(text: String, maxLength: Int): String? {
    if (text.length <= maxLength || text.codePointCount(0, text.length) <= maxLength) return text.ifEmpty { null }
    return text.substring(0, text.offsetByCodePoints(0, maxLength)).trimEnd().ifEmpty { null }
}
