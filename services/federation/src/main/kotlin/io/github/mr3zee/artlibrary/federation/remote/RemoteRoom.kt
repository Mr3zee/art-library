package io.github.mr3zee.artlibrary.federation.remote

import io.github.mr3zee.artlibrary.common.cleanLines
import io.github.mr3zee.artlibrary.common.cleanName
import io.github.mr3zee.artlibrary.domain.VisitLimits
import io.github.mr3zee.artlibrary.federation.grpc.LibraryPage
import io.github.mr3zee.artlibrary.federation.grpc.VERSION_BYTES
import io.github.mr3zee.artlibrary.federation.grpc.bytesOf
import io.github.mr3zee.artlibrary.federation.grpc.edition
import io.github.mr3zee.artlibrary.federation.grpc.parseBytes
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
import io.github.mr3zee.artlibrary.federation.v1.SharedOpinion
import io.github.mr3zee.artlibrary.federation.v1.SharedRead
import io.github.mr3zee.artlibrary.federation.v1.SharedShelf
import io.github.mr3zee.artlibrary.federation.v1.SharedStatus
import io.github.mr3zee.artlibrary.federation.v1.Wing
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.presence
import java.time.DateTimeException
import java.time.LocalDate
import kotlinx.io.bytestring.ByteString

/** What another instance answered to a read of one page, after all checks. */
internal sealed interface RemotePage {
    /** The visitor sees the current version already. */
    class Unchanged(val version: ByteString) : RemotePage

    /** The library, or all pages of the visit together, are above the largest size. */
    data object TooLarge : RemotePage

    /**
     * @property page has clean texts and only known values
     * @property next `null` for the last page
     */
    class Open(val page: LibraryPage, val next: RemotePlace?) : RemotePage
}

/**
 * The place of the next page of another instance. The pages of a hostile instance must fit together, and this service stores nothing about a
 * visit. So the token of the visitor has these values.
 *
 * @property cartStart the index of the first item on the cart
 * @property lastItem the last item of the pages before
 * @property readsOfLastItem the number of its reads in the pages before
 * @property pages the number of pages before
 * @property size their size by the rules of [VisitLimits]
 * @property token the token of the other instance
 */
internal data class RemotePlace(
    val version: ByteString,
    val itemCount: Int,
    val cartStart: Int,
    val sentItems: Int,
    val lastItem: String,
    val readsOfLastItem: Int,
    val pages: Int,
    val size: Long,
    val token: ByteString,
) {
    fun toBytes(): ByteArray = bytesOf {
        write(version.toByteArray())
        writeInt(itemCount)
        writeInt(cartStart)
        writeInt(sentItems)
        writeUTF(lastItem)
        writeInt(readsOfLastItem)
        writeInt(pages)
        writeLong(size)
        writeShort(token.size)
        write(token.toByteArray())
    }

    companion object {
        fun parse(bytes: ByteArray): RemotePlace? = parseBytes(bytes) {
            RemotePlace(
                version = ByteString(readNBytes(VERSION_BYTES)),
                itemCount = readInt(),
                cartStart = readInt(),
                sentItems = readInt(),
                lastItem = readUTF(),
                readsOfLastItem = readInt(),
                pages = readInt(),
                size = readLong(),
                token = ByteString(readNBytes(readUnsignedShort())),
            )
        }
    }
}

// The frozen limits of `artlibrary.federation.v1`. They don't follow `shared/domain`, because the other instance can have another release.
private const val MAX_SHELVES = 2_000
private const val MAX_ITEMS = 200_000
private const val MAX_ITEMS_OF_PAGE = 500
private const val MAX_READS_OF_PAGE = 2_500
private val TOKEN_BYTES = 1..256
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
private val RATING_QUARTERS = 4..40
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
 * Checks one page of another instance, which can be hostile. The list of the errors and of the fallbacks is at `ReadSharedLibraryResponse` in
 * the contract.
 *
 * @param wing the wing in the request
 * @param place the place in the request, or `null` for the first page
 * @param knownVersion the value in the request
 * @param ownerName the user name of the owner, for a display name without a visible character
 * @return `null` for an error in the structure. Then no part of the answer is usable.
 */
internal fun readRemotePage(
    messages: List<ReadSharedLibraryResponse>,
    wing: Wing,
    place: RemotePlace?,
    knownVersion: ByteString?,
    ownerName: String,
): RemotePage? {
    val parts = messages.mapNotNull { it.part }
    val start = (parts.firstOrNull() as? ReadSharedLibraryResponse.Part.Start)?.value ?: return null
    val batches = parts.drop(1).map { (it as? ReadSharedLibraryResponse.Part.Batch)?.value ?: return null }
    if (start.wing != wing || start.version.size != VERSION_BYTES) return null
    if (start.unchanged) {
        val isValid = place == null && start.version == knownVersion && batches.isEmpty() && !start.presence.hasLibrary
        return if (isValid) RemotePage.Unchanged(start.version) else null
    }
    val token = if (start.presence.hasNextPageToken) start.nextPageToken else null
    if (token != null && token.size !in TOKEN_BYTES) return null
    val header = if (start.presence.hasLibrary) start.library else null
    if ((header == null) != (place != null) || start.firstItem != (place?.sentItems ?: 0)) return null
    if (place != null && place.version != start.version) return null
    if (header != null && (header.itemCount > MAX_ITEMS || header.shelves.size > MAX_SHELVES)) return RemotePage.TooLarge
    if (header != null && !header.isValid()) return null

    val itemCount = header?.itemCount ?: checkNotNull(place).itemCount
    val cartStart = place?.cartStart ?: (itemCount - (header?.cart?.itemCount ?: 0))
    val content = PageContent(place)
    if (!batches.all(content::add)) return null
    val sentItems = start.firstItem + content.items.size
    if (sentItems > itemCount || token == null && sentItems < itemCount || !content.hasContent && (itemCount > 0 || token != null)) return null
    val page = LibraryPage(
        version = start.version,
        header = header?.cleaned(ownerName),
        firstItem = start.firstItem,
        continuedItem = place?.lastItem,
        continuedReads = content.continuedReads.map { it.cleaned() },
        items = content.knownItems(isOnCart = { index -> start.firstItem + index >= cartStart }),
        hasNext = token != null,
        unknownItems = content.unknownItems,
    )
    val pages = (place?.pages ?: 0) + 1
    val size = (place?.size ?: 0) + page.visitSize
    if (size > VisitLimits.maxSize(itemCount)) return RemotePage.TooLarge
    if (token != null && !VisitLimits.allowsNextPage(pages, size)) return null
    val next = token?.let { RemotePlace(start.version, itemCount, cartStart, sentItems, content.lastItem, content.readsOfLastItem, pages, size, it) }
    return RemotePage.Open(page, next)
}

/** The items of one page with all their reads. */
private class PageContent(place: RemotePlace?) {
    val continuedReads = mutableListOf<SharedRead>()
    val items = mutableListOf<Pair<SharedItem, MutableList<SharedRead>>>()
    var lastItem = place?.lastItem ?: ""
        private set
    var readsOfLastItem = place?.readsOfLastItem ?: 0
        private set
    private val ids = hashSetOf(lastItem)
    private var reads = 0
    val hasContent: Boolean get() = items.isNotEmpty() || continuedReads.isNotEmpty()

    /**
     * The places of the items with a kind that this release doesn't know. Such an item counts for the structure, as the other instance counted it, and
     * nothing else of it goes on. Nobody shows or logs how many there are.
     */
    val unknownItems: List<Int> get() = items.indices.filter { items[it].first.edition == null }

    /** The items with a known kind, with clean texts and only known values. */
    fun knownItems(isOnCart: (index: Int) -> Boolean): List<SharedItem> = items.mapIndexedNotNull { index, (item, reads) ->
        item.edition?.let { item.cleaned(it, isOnCart(index), reads) }
    }

    /** Returns `false` for an error in the structure. */
    fun add(batch: SharedLibraryBatch): Boolean {
        for (item in batch.items) {
            if (!isSharedId(item.id) || !ids.add(item.id)) return false
            items += item to mutableListOf()
            lastItem = item.id
            readsOfLastItem = 0
            if (items.size > MAX_ITEMS_OF_PAGE || !addReads(item.reads)) return false
        }
        return batch.moreReads.all { it.itemId == lastItem && lastItem.isNotEmpty() && addReads(it.reads) }
    }

    private fun addReads(new: List<SharedRead>): Boolean {
        (items.lastOrNull()?.second ?: continuedReads) += new
        reads += new.size
        readsOfLastItem += new.size
        return reads <= MAX_READS_OF_PAGE && readsOfLastItem <= MAX_READS
    }
}

/** The numbers of items of all lists together are the number of items. */
private fun SharedLibraryHeader.isValid(): Boolean {
    if (customStatuses.size > MAX_STATUSES || customStatuses.uniqueIds { it.id } == null || shelves.uniqueIds { it.id } == null) return false
    val counts = shelves.map { it.itemCount } + if (presence.hasCart) cart.itemCount else 0
    return counts.all { it >= 0 } && counts.sumOf { it.toLong() } == itemCount.toLong()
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
            itemCount = shelf.itemCount
        }
    }
    if (header.presence.hasCart) cart = SharedCart { itemCount = header.cart.itemCount }
    customStatuses = header.customStatuses.map { status ->
        SharedCustomStatus {
            id = status.id
            name = line(status.name, MAX_STATUS_NAME) ?: NO_NAME
            color = status.color.takeIf(COLOR::matches) ?: NO_COLOR
        }
    }
    itemCount = header.itemCount
    wings = header.wings.filter { it != Wing.UNSPECIFIED && it !is Wing.UNRECOGNIZED }.distinct()
}

private fun SharedItem.cleaned(edition: SharedEdition, isOnCart: Boolean, allReads: List<SharedRead>) = SharedItem {
    val item = this@cleaned
    id = item.id
    record = SharedItem.Record.Edition(edition.cleaned())
    if (item.presence.hasStatus && !isOnCart) item.status.takeIf { it.isKnown() }?.let { status = it }
    if (item.presence.hasFormat && item.format != SharedBookFormat.UNSPECIFIED && item.format !is SharedBookFormat.UNRECOGNIZED) {
        format = item.format
    }
    reads = allReads.map { it.cleaned() }
    if (item.presence.hasOpinion && !isOnCart) item.opinion.cleaned()?.let { opinion = it }
}

/** Returns `null` when no valid value is left. */
private fun SharedOpinion.cleaned(): SharedOpinion? {
    val validRating = ratingQuarters.takeIf { presence.hasRatingQuarters && it in RATING_QUARTERS }
    val validReview = if (presence.hasReview) cut(cleanLines(review), MAX_REVIEW) else null
    if (validRating == null && validReview == null) return null
    return SharedOpinion {
        validRating?.let { ratingQuarters = it }
        validReview?.let { review = it }
    }
}

private fun SharedStatus.isKnown(): Boolean = when (val kind = kind) {
    is SharedStatus.Kind.CustomStatusId -> isSharedId(kind.value)
    is SharedStatus.Kind.BuiltIn -> kind.value != SharedBuiltInStatus.UNSPECIFIED && kind.value !is SharedBuiltInStatus.UNRECOGNIZED
    null -> false
}

private fun SharedRead.cleaned() = SharedRead {
    val read = this@cleaned
    if (read.presence.hasDate && isDate(read.date)) date = read.date
    if (read.presence.hasRatingQuarters && read.ratingQuarters in RATING_QUARTERS) ratingQuarters = read.ratingQuarters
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
