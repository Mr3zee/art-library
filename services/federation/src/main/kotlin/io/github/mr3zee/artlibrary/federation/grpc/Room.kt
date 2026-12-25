@file:OptIn(ExperimentalRpcApi::class)

package io.github.mr3zee.artlibrary.federation.grpc

import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.EditionSource
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.common.shownName
import io.github.mr3zee.artlibrary.domain.VisitLimits
import io.github.mr3zee.artlibrary.federation.v1.SharedBookFormat
import io.github.mr3zee.artlibrary.federation.v1.SharedBuiltInStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedCart
import io.github.mr3zee.artlibrary.federation.v1.SharedCopy
import io.github.mr3zee.artlibrary.federation.v1.SharedCover
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverCrop
import io.github.mr3zee.artlibrary.federation.v1.SharedCustomStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedEdition
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionKey
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionSource
import io.github.mr3zee.artlibrary.federation.v1.SharedGameCopy
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedItemReads
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryBatch
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedOpinion
import io.github.mr3zee.artlibrary.federation.v1.SharedOwnPlatform
import io.github.mr3zee.artlibrary.federation.v1.SharedPlayExtent
import io.github.mr3zee.artlibrary.federation.v1.SharedPose
import io.github.mr3zee.artlibrary.federation.v1.SharedRead
import io.github.mr3zee.artlibrary.federation.v1.SharedSeason
import io.github.mr3zee.artlibrary.federation.v1.SharedShelf
import io.github.mr3zee.artlibrary.federation.v1.SharedStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedVenue
import io.github.mr3zee.artlibrary.federation.v1.SharedVideoMedium
import io.github.mr3zee.artlibrary.federation.v1.Wing
import io.github.mr3zee.artlibrary.federation.v1.copy
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.presence
import io.github.mr3zee.artlibrary.library.v1.BookFormat
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.CoverCrop
import io.github.mr3zee.artlibrary.library.v1.GameCopy
import io.github.mr3zee.artlibrary.library.v1.Holding
import io.github.mr3zee.artlibrary.library.v1.ItemStatus
import io.github.mr3zee.artlibrary.library.v1.PlayExtent
import io.github.mr3zee.artlibrary.library.v1.SharedItem as LibraryItem
import io.github.mr3zee.artlibrary.library.v1.SharedOpinion as LibraryOpinion
import io.github.mr3zee.artlibrary.library.v1.SharedOutline
import io.github.mr3zee.artlibrary.library.v1.SharedPose as LibraryPose
import io.github.mr3zee.artlibrary.library.v1.SharedRead as LibraryRead
import io.github.mr3zee.artlibrary.library.v1.SharedSeason as LibrarySeason
import io.github.mr3zee.artlibrary.library.v1.Venue
import io.github.mr3zee.artlibrary.library.v1.VideoMedium
import io.github.mr3zee.artlibrary.library.v1.presence
import java.nio.ByteBuffer
import java.security.MessageDigest
import kotlin.uuid.Uuid
import kotlinx.io.bytestring.ByteString
import kotlinx.io.readByteArray
import kotlinx.rpc.grpc.marshaller.GrpcMarshaller
import kotlinx.rpc.grpc.marshaller.grpcMarshallerOf
import kotlinx.rpc.internal.utils.ExperimentalRpcApi

/** The items of a page, without the header. The header has at most about 600 KiB, so a page is below the 1 MiB of the contract. */
private const val MAX_ITEM_BYTES = 384 * 1024

/** A reader that stops reading stops the stream after a few of these messages. */
private const val MAX_BATCH_BYTES = 128 * 1024

/** More than the tag and the length of an item in a batch, or of a batch in a message. */
private const val FRAME_BYTES = 8

/** More than a message with `more_reads` needs next to the reads: the frames and an ID of 36 characters. */
private const val READS_FRAME_BYTES = 128
internal const val VERSION_BYTES = 16
private const val HASH_BYTES = 16

/** The measured memory of the objects of one item and of one read, without their texts. An opinion has less than a read. */
private const val ITEM_OBJECT_BYTES = 2L * 1024
private const val READ_OBJECT_BYTES = 400L

/** The page exists as bytes, as texts with 2 bytes for each character, and again as bytes in the transport. */
private const val COPIES = 4

/**
 * One page of a library, for a visitor.
 *
 * @property header only in the first page
 * @property firstItem the number of items before this page
 * @property continuedReads more reads of [continuedItem], the last item before this page
 * @property hasNext another page follows
 * @property unknownItems the places in this page, from 0 and in order, of the items with a kind that this release doesn't know. They aren't in [items],
 *   but the header counts them. A page of an own library has none.
 */
internal class LibraryPage(
    val version: ByteString,
    val header: SharedLibraryHeader?,
    val firstItem: Int,
    val continuedItem: String?,
    val continuedReads: List<SharedRead>,
    val items: List<SharedItem>,
    val hasNext: Boolean,
    val unknownItems: List<Int> = emptyList(),
) {
    /** The memory of the page until its last message leaves, as an estimate. */
    val memoryBytes: Long
        get() {
            val bytes = (header?.let { headerMarshaller.toBytes(it).size } ?: 0).toLong() +
                items.sumOf { itemMarshaller.toBytes(it).size } + continuedReads.sumOf { readMarshaller.toBytes(it).size }
            val reads = items.sumOf { it.reads.size + it.seasons.size + it.copies.size + if (it.presence.hasOpinion) 1 else 0 } + continuedReads.size
            val shelves = header?.shelves?.size ?: 0
            return bytes * COPIES + items.size * ITEM_OBJECT_BYTES + (reads + shelves) * READ_OBJECT_BYTES
        }

    /** The size of the items by the rules of [VisitLimits]. */
    val visitSize: Long
        get() = items.sumOf { it.visitSize() } + continuedReads.sumOf { it.visitSize() } + unknownItems.size * VisitLimits.ITEM_SIZE

    /** The messages of the page between two instances. The reads of a large item follow in `more_reads`. */
    fun batches(): List<SharedLibraryBatch> {
        val batches = mutableListOf<SharedLibraryBatch>()
        val current = mutableListOf<SharedItem>()
        var bytes = 0
        fun finish() {
            val part = current.toList()
            if (part.isNotEmpty()) batches += SharedLibraryBatch { items = part }
            current.clear()
            bytes = 0
        }
        if (continuedItem != null) continuedReads.chunkedByBytes(0).mapTo(batches) { moreReads(continuedItem, it) }
        for (item in items) {
            val itemBytes = itemMarshaller.toBytes(item).size + FRAME_BYTES
            if (bytes + itemBytes > MAX_BATCH_BYTES) finish()
            if (itemBytes <= MAX_BATCH_BYTES) {
                current += item
                bytes += itemBytes
                continue
            }
            val parts = item.reads.chunkedByBytes(itemMarshaller.toBytes(item.withReads(emptyList())).size)
            // The reviews of the seasons can be large without a read.
            batches += SharedLibraryBatch { items = listOf(item.withReads(parts.firstOrNull().orEmpty())) }
            parts.drop(1).mapTo(batches) { moreReads(item.id, it) }
        }
        finish()
        return batches
    }

    private fun moreReads(item: String, reads: List<SharedRead>) = SharedLibraryBatch {
        moreReads = listOf(SharedItemReads {
            itemId = item
            this.reads = reads
        })
    }
}

/** The edition of a book, or `null` for an item with a kind that this release doesn't know. */
internal val SharedItem.edition: SharedEdition? get() = (record as? SharedItem.Record.Edition)?.value

private fun SharedItem.visitSize(): Long {
    val texts = edition?.run { listOf(title, subtitle, publisher, publishDate, isbn13, language, sourceKey.key) + authors + cover.dominantColors }.orEmpty()
    val opinions = seasons.map { it.opinion } + if (presence.hasOpinion) listOf(opinion) else emptyList()
    return VisitLimits.ITEM_SIZE + id.length + texts.sumOf { it.length.toLong() } + reads.sumOf { it.visitSize() } + opinions.sumOf { it.visitSize() } +
        copies.size * VisitLimits.READ_SIZE
}

private fun SharedOpinion.visitSize(): Long = 0L + VisitLimits.READ_SIZE + review.length

private fun SharedRead.visitSize(): Long = 0L + VisitLimits.READ_SIZE + date.length + review.length

/** @param bytesBefore the bytes next to the reads in the first part */
private fun List<SharedRead>.chunkedByBytes(bytesBefore: Int): List<List<SharedRead>> {
    val parts = mutableListOf<List<SharedRead>>()
    val current = mutableListOf<SharedRead>()
    var bytes = READS_FRAME_BYTES + bytesBefore
    for (read in this) {
        val readBytes = readMarshaller.toBytes(read).size + FRAME_BYTES
        if (current.isNotEmpty() && bytes + readBytes > MAX_BATCH_BYTES) {
            parts += current.toList()
            current.clear()
            bytes = READS_FRAME_BYTES
        }
        current += read
        bytes += readBytes
    }
    if (current.isNotEmpty()) parts += current.toList()
    return parts
}

internal fun SharedItem.withReads(reads: List<SharedRead>) = copy { this.reads = reads }

/** The limits of a page for its items. The first item always has a place. */
internal class ItemSpace {
    private var bytes = 0L
    private var isEmpty = true

    fun take(reads: List<SharedRead>) {
        bytes += reads.sumOf { readMarshaller.toBytes(it).size + FRAME_BYTES }
        isEmpty = isEmpty && reads.isEmpty()
    }

    fun take(item: SharedItem): Boolean {
        val size = itemMarshaller.toBytes(item).size + FRAME_BYTES
        if (!isEmpty && bytes + size > MAX_ITEM_BYTES) return false
        bytes += size
        isEmpty = false
        return true
    }
}

/**
 * The version and the header of a library, with the same data for each friend whose instance knows the same wings.
 *
 * @property editionSum the sum of [sumPart] for all items. Each page subtracts its editions. So a change in the catalog between two pages shows at
 *   the last page, without a stored state.
 */
internal class LibraryMeasure(val header: SharedLibraryHeader, val version: ByteString, val editionSum: Long)

/**
 * Adds the hashes of the editions and the poses to an outline. An item without an edition in the catalog is absent everywhere, as a hidden item.
 *
 * @param ownerName the user name of the owner, for a display name without a visible character
 * @param shownWings all wings that the friend sees
 * @param hashesOf returns the hash of each edition that the catalog has
 */
internal suspend fun measure(
    outline: SharedOutline,
    ownerName: String,
    shownWings: List<Wing>,
    hashesOf: suspend (editionIds: List<String>) -> Map<String, ByteArray>,
): LibraryMeasure {
    val count = outline.itemHashes.size / HASH_BYTES
    // The two values have 6.4 MB for the largest library, so the loop copies only the bytes of one item.
    val editionIds = outline.recordIds
    val itemHashes = outline.itemHashes
    val statusNumbers = outline.customStatusNumbers
    val poses = outline.poses
    val stacks = VisibleStacks(isOnShownItem = false)
    val hasCart = outline.presence.hasCartItemCount
    val endOfList = (outline.shelves.map { it.itemCount } + outline.cartItemCount).runningReduce(Int::plus)
    val shownOfList = IntArray(endOfList.size)
    val usedStatuses = BooleanArray(outline.customStatuses.size)
    val items = MessageDigest.getInstance("SHA-256")
    var sum = 0L
    var list = 0
    for (part in (0 until count).chunked(MAX_EDITIONS_PER_CALL)) {
        val ids = part.map { Uuid.fromByteArray(editionIds.toByteArray(it * HASH_BYTES, (it + 1) * HASH_BYTES)).toString() }
        val editions = hashesOf(ids)
        for ((index, id) in part.zip(ids)) {
            while (index >= endOfList[list]) list++
            val pose = checkNotNull(posesByNumber[poses[index].toInt()]).toShared()
            val edition = editions[id]
            if (edition == null) {
                stacks.leaveOut(pose)
                continue
            }
            shownOfList[list]++
            val status = statusNumbers[index].toInt()
            if (status > 0) usedStatuses[status - 1] = true
            items.update(itemHashes.toByteArray(index * HASH_BYTES, (index + 1) * HASH_BYTES))
            items.update(edition)
            items.update(stacks.show(pose).number.toByte())
            sum += sumPart(edition)
        }
    }
    val header = SharedLibraryHeader {
        ownerDisplayName = shownName(outline.ownerDisplayName, ownerName)
        shelves = outline.shelves.mapIndexed { index, shelf ->
            SharedShelf {
                id = shelf.id
                name = shelf.name
                itemCount = shownOfList[index]
            }
        }
        if (hasCart) cart = SharedCart { itemCount = shownOfList.last() }
        customStatuses = outline.customStatuses.filterIndexed { index, _ -> usedStatuses[index] }.map { status ->
            SharedCustomStatus {
                id = status.id
                name = status.name
                color = status.color
            }
        }
        itemCount = shownOfList.sum()
        wings = shownWings
    }
    // The hash has exactly the data that the friend gets. So an item without an edition changes nothing.
    val version = MessageDigest.getInstance("SHA-256")
    version.update(items.digest())
    version.update(headerMarshaller.toBytes(header))
    return LibraryMeasure(header, ByteString(version.digest(), 0, VERSION_BYTES), sum)
}

/** Large enough for each answer of the catalog, and small enough for its time limit. */
private const val MAX_EDITIONS_PER_CALL = 500

internal fun SharedEdition.hash(): ByteArray = MessageDigest.getInstance("SHA-256").digest(editionMarshaller.toBytes(this))

/** The order of the items is in the version of `library`, so a sum is enough for the editions. */
internal fun sumPart(editionHash: ByteArray): Long = ByteBuffer.wrap(editionHash).getLong()

private val headerMarshaller = grpcMarshallerOf<SharedLibraryHeader>()
private val itemMarshaller = grpcMarshallerOf<SharedItem>()
private val readMarshaller = grpcMarshallerOf<SharedRead>()
private val editionMarshaller = grpcMarshallerOf<SharedEdition>()

private fun <T : Any> GrpcMarshaller<T>.toBytes(value: T): ByteArray = encode(value).readByteArray()

private val posesByNumber = LibraryPose.entries.associateBy { it.number }

/** @param pose from [VisibleStacks] */
internal fun LibraryItem.toShared(edition: SharedEdition, pose: SharedPose) = SharedItem {
    val item = this@toShared
    id = item.id
    record = SharedItem.Record.Edition(edition)
    this.pose = pose
    if (item.presence.hasStatus) item.status.toShared()?.let { status = it }
    if (item.presence.hasFormat) format = when (item.format) {
        BookFormat.PAPER -> SharedBookFormat.PAPER
        BookFormat.EBOOK -> SharedBookFormat.EBOOK
        BookFormat.AUDIOBOOK -> SharedBookFormat.AUDIOBOOK
        BookFormat.UNSPECIFIED, is BookFormat.UNRECOGNIZED -> SharedBookFormat.UNSPECIFIED
    }
    reads = item.reads.map { it.toShared() }
    if (item.presence.hasOpinion) opinion = item.opinion.toShared()
    if (item.presence.hasEdition) mainCopy = item.edition.toShared()
    copies = item.copies.map { it.toShared() }
    seasons = item.seasons.map { it.toShared() }
    if (item.presence.hasTotalMinutes) totalMinutes = item.totalMinutes
    if (item.presence.hasStandingCrop) standingCrop = item.standingCrop.toShared()
    if (item.presence.hasLyingCrop) lyingCrop = item.lyingCrop.toShared()
}

internal fun LibraryPose.toShared(): SharedPose = when (this) {
    LibraryPose.STANDING, LibraryPose.UNSPECIFIED, is LibraryPose.UNRECOGNIZED -> SharedPose.STANDING
    LibraryPose.FACE_OUT -> SharedPose.FACE_OUT
    LibraryPose.LYING -> SharedPose.LYING
    LibraryPose.ON_ITEM_BEFORE -> SharedPose.ON_ITEM_BEFORE
}

private fun Holding.toShared() = SharedCopy {
    when (val copy = this@toShared.kind) {
        is Holding.Kind.Video -> kind = SharedCopy.Kind.Video(copy.value.toShared())
        is Holding.Kind.Game -> kind = SharedCopy.Kind.Game(copy.value.toShared())
        null -> Unit
    }
}

private fun VideoMedium.toShared(): SharedVideoMedium = when (this) {
    VideoMedium.VHS -> SharedVideoMedium.VHS
    VideoMedium.DVD -> SharedVideoMedium.DVD
    VideoMedium.BLU_RAY -> SharedVideoMedium.BLU_RAY
    VideoMedium.UHD_BLU_RAY -> SharedVideoMedium.UHD_BLU_RAY
    VideoMedium.DIGITAL -> SharedVideoMedium.DIGITAL
    VideoMedium.UNSPECIFIED, is VideoMedium.UNRECOGNIZED -> SharedVideoMedium.UNSPECIFIED
}

private fun GameCopy.toShared() = SharedGameCopy {
    val copy = this@toShared
    platform = copy.platform
    caseFamily = copy.caseFamily
    if (copy.presence.hasStore) store = copy.store
    if (copy.presence.hasOwnPlatform) ownPlatform = SharedOwnPlatform {
        name = copy.ownPlatform.name
        code = copy.ownPlatform.code
    }
}

private fun LibrarySeason.toShared() = SharedSeason {
    val shown = this@toShared
    season = shown.season
    episodes = shown.episodes
    if (shown.presence.hasOpinion) opinion = shown.opinion.toShared()
}

private fun CoverCrop.toShared() = SharedCoverCrop {
    left = this@toShared.left
    top = this@toShared.top
    height = this@toShared.height
}

private fun LibraryOpinion.toShared() = SharedOpinion {
    val opinion = this@toShared
    if (opinion.presence.hasRatingQuarters) ratingQuarters = opinion.ratingQuarters
    if (opinion.presence.hasReview) review = opinion.review
}

private fun ItemStatus.toShared(): SharedStatus? = when (val kind = kind) {
    is ItemStatus.Kind.BuiltIn -> SharedStatus { this.kind = SharedStatus.Kind.BuiltIn(kind.value.toShared()) }
    is ItemStatus.Kind.CustomStatusId -> SharedStatus { this.kind = SharedStatus.Kind.CustomStatusId(kind.value) }
    null -> null
}

private fun BuiltInStatus.toShared(): SharedBuiltInStatus = when (this) {
    BuiltInStatus.NOT_STARTED -> SharedBuiltInStatus.UNREAD
    BuiltInStatus.IN_PROGRESS -> SharedBuiltInStatus.READING
    BuiltInStatus.FINISHED -> SharedBuiltInStatus.READ
    BuiltInStatus.POSTPONED -> SharedBuiltInStatus.POSTPONED
    BuiltInStatus.DROPPED -> SharedBuiltInStatus.DROPPED
    BuiltInStatus.WAITING -> SharedBuiltInStatus.WAITING
    BuiltInStatus.ENDLESS -> SharedBuiltInStatus.ENDLESS
    BuiltInStatus.UNSPECIFIED, is BuiltInStatus.UNRECOGNIZED -> SharedBuiltInStatus.UNSPECIFIED
}

internal fun LibraryRead.toShared() = SharedRead {
    val read = this@toShared
    if (read.presence.hasDate) date = read.date
    if (read.presence.hasRatingQuarters) ratingQuarters = read.ratingQuarters
    if (read.presence.hasReview) review = read.review
    if (read.presence.hasSeason) season = read.season
    if (read.presence.hasVenue) venue = when (read.venue) {
        Venue.CINEMA -> SharedVenue.CINEMA
        Venue.HOME -> SharedVenue.HOME
        Venue.ELSEWHERE -> SharedVenue.ELSEWHERE
        Venue.UNSPECIFIED, is Venue.UNRECOGNIZED -> SharedVenue.UNSPECIFIED
    }
    if (read.presence.hasExtent) extent = when (read.extent) {
        PlayExtent.STORY -> SharedPlayExtent.STORY
        PlayExtent.EVERYTHING -> SharedPlayExtent.EVERYTHING
        PlayExtent.UNSPECIFIED, is PlayExtent.UNRECOGNIZED -> SharedPlayExtent.UNSPECIFIED
    }
    if (read.presence.hasMinutes) minutes = read.minutes
}

internal fun Edition.toShared() = SharedEdition {
    val edition = this@toShared
    edition.toSourceKey()?.let { sourceKey = it }
    title = edition.title
    if (edition.presence.hasSubtitle) subtitle = edition.subtitle
    authors = edition.authors
    if (edition.presence.hasPublisher) publisher = edition.publisher
    if (edition.presence.hasPublishDate) publishDate = edition.publishDate
    if (edition.presence.hasIsbn13) isbn13 = edition.isbn13
    if (edition.presence.hasPageCount) pageCount = edition.pageCount
    if (edition.presence.hasHeightMm) heightMm = edition.heightMm
    if (edition.presence.hasWidthMm) widthMm = edition.widthMm
    if (edition.presence.hasThicknessMm) thicknessMm = edition.thicknessMm
    if (edition.presence.hasLanguage) language = edition.language
    // Without the key: it is a hash of the image.
    if (edition.presence.hasCover) cover = SharedCover {
        width = edition.cover.width
        height = edition.cover.height
        dominantColors = edition.cover.dominantColors
    }
}

/** A manual edition has no key, because its key is the ID of the edition. */
private fun Edition.toSourceKey(): SharedEditionKey? {
    val shared = when (source) {
        EditionSource.OPEN_LIBRARY -> SharedEditionSource.OPEN_LIBRARY
        EditionSource.GOOGLE_BOOKS -> SharedEditionSource.GOOGLE_BOOKS
        EditionSource.MANUAL, EditionSource.UNSPECIFIED, is EditionSource.UNRECOGNIZED -> return null
    }
    return SharedEditionKey {
        source = shared
        key = sourceKey
    }
}
