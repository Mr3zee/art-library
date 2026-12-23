@file:OptIn(ExperimentalRpcApi::class)

package io.github.mr3zee.artlibrary.federation.grpc

import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.EditionSource
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.federation.grpc.Room
import io.github.mr3zee.artlibrary.federation.grpc.VERSION_BYTES
import io.github.mr3zee.artlibrary.federation.grpc.split
import io.github.mr3zee.artlibrary.federation.grpc.toShared
import io.github.mr3zee.artlibrary.federation.remote.shownName
import io.github.mr3zee.artlibrary.federation.v1.SharedBookFormat
import io.github.mr3zee.artlibrary.federation.v1.SharedBuiltInStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedCart
import io.github.mr3zee.artlibrary.federation.v1.SharedCover
import io.github.mr3zee.artlibrary.federation.v1.SharedCustomStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedEdition
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionKey
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionSource
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedItemReads
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryBatch
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedRead
import io.github.mr3zee.artlibrary.federation.v1.SharedShelf
import io.github.mr3zee.artlibrary.federation.v1.SharedStatus
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.federation.v1.presence
import io.github.mr3zee.artlibrary.library.v1.BookFormat
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.GetSharedLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.ItemStatus
import io.github.mr3zee.artlibrary.library.v1.SharedItem as LibraryItem
import io.github.mr3zee.artlibrary.library.v1.SharedRead as LibraryRead
import io.github.mr3zee.artlibrary.library.v1.presence
import java.nio.ByteBuffer
import java.security.MessageDigest
import kotlinx.io.bytestring.ByteString
import kotlinx.io.readByteArray
import kotlinx.rpc.grpc.marshaller.GrpcMarshaller
import kotlinx.rpc.grpc.marshaller.grpcMarshallerOf
import kotlinx.rpc.internal.utils.ExperimentalRpcApi

/** The limits of `artlibrary.federation.v1`. They count only the visible data. */
private const val MAX_SHELVES = 500
private const val MAX_ITEMS = 20_000
private const val MAX_STATUSES = 100
private const val MAX_READS = 1_000

/** The limit of the contract without some space: a room for another instance can have more messages, see [split]. */
internal const val MAX_ROOM_BYTES = 64L * 1024 * 1024 - 32 * 1024
private const val MAX_BATCH_BYTES = 1024 * 1024

/** More than the tag and the length of an item in a batch, or of a batch in a message. */
private const val FRAME_BYTES = 8

/** More than a message with `more_reads` needs next to the reads: the frames and an ID of 36 characters. */
private const val READS_FRAME_BYTES = 128
internal const val VERSION_BYTES = 16

/** The measured memory of the objects of one item and of one read, without their texts. */
private const val ITEM_OBJECT_BYTES = 2L * 1024
private const val READ_OBJECT_BYTES = 400L

/**
 * The complete answer for a visitor.
 *
 * @property memoryBytes the memory that the answer needs until its last message leaves, as an estimate
 */
internal class Room(val header: SharedLibraryHeader, val batches: List<SharedLibraryBatch>, val memoryBytes: Long)

/**
 * Adds the editions to a visible library. An item in [missingEditions] is absent everywhere, as a hidden item.
 *
 * @param ownerName the user name of the owner, for a display name without a visible character
 * @param editions has each other edition of the library by its ID
 * @return `null` when the room breaks a limit of the contract
 */
internal fun buildRoom(
    shared: GetSharedLibraryResponse,
    ownerName: String,
    editions: Map<String, Edition>,
    missingEditions: Set<String>,
): Room? {
    val library = shared.library
    val shown = library.items.filter { it.editionId !in missingEditions }
    val usedStatuses = shown.mapNotNull { (it.status.kind as? ItemStatus.Kind.CustomStatusId)?.value }.toSet()
    val statuses = library.customStatuses.filter { it.id in usedStatuses }
    if (library.shelves.size > MAX_SHELVES || shown.size > MAX_ITEMS || statuses.size > MAX_STATUSES ||
        shown.any { it.reads.size > MAX_READS }
    ) return null

    val ids = shown.mapTo(HashSet()) { it.id }
    val items = shown.map { it.toShared(editions.getValue(it.editionId).toShared()) }
    fun header(version: ByteString) = SharedLibraryHeader {
        ownerDisplayName = shownName(library.ownerDisplayName, ownerName)
        shelves = library.shelves.map { shelf ->
            SharedShelf {
                id = shelf.id
                name = shelf.name
                itemIds = shelf.itemIds.filter(ids::contains)
            }
        }
        if (library.presence.hasCart) cart = SharedCart { itemIds = library.cart.itemIds.filter(ids::contains) }
        customStatuses = statuses.map { status ->
            SharedCustomStatus {
                id = status.id
                name = status.name
                color = status.color
            }
        }
        itemCount = items.size
        this.version = version
    }
    // The hash has exactly the data that the friend gets. So an item without an edition changes nothing.
    val version = VersionHash()
    version.add(headerMarshaller.toBytes(header(ByteString())))
    items.forEach { version.add(itemMarshaller.toBytes(it)) }
    return packRoom(header(version.finish()), items)
}

/** Puts the items into batches. Returns `null` when the room is larger than the limit of the contract. */
internal fun packRoom(header: SharedLibraryHeader, items: List<SharedItem>): Room? {
    val batches = mutableListOf<SharedLibraryBatch>()
    val current = mutableListOf<SharedItem>()
    var batchBytes = FRAME_BYTES
    var roomBytes = headerMarshaller.toBytes(header).size.toLong() + FRAME_BYTES
    fun finishBatch() {
        val batch = current.toList()
        batches += SharedLibraryBatch { this.items = batch }
        roomBytes += batchBytes
        current.clear()
        batchBytes = FRAME_BYTES
    }
    for (item in items) {
        val bytes = itemMarshaller.toBytes(item).size + FRAME_BYTES
        if (current.isNotEmpty() && batchBytes + bytes > MAX_BATCH_BYTES) finishBatch()
        current += item
        batchBytes += bytes
        if (roomBytes + batchBytes > MAX_ROOM_BYTES) return null
    }
    if (current.isNotEmpty()) finishBatch()
    val objectBytes = items.size * ITEM_OBJECT_BYTES + items.sumOf { it.reads.size } * READ_OBJECT_BYTES
    return Room(header, batches, memoryBytes = roomBytes + objectBytes)
}

/**
 * Returns batches that fit into one message between two instances. Only a batch with one large item needs more than one: the reads that don't fit
 * follow in `more_reads`.
 */
internal fun SharedLibraryBatch.split(): List<SharedLibraryBatch> {
    val large = items.singleOrNull()?.takeIf { itemMarshaller.toBytes(it).size + 2 * FRAME_BYTES > MAX_BATCH_BYTES } ?: return listOf(this)
    val parts = mutableListOf<List<SharedRead>>()
    val current = mutableListOf<SharedRead>()
    fun baseBytes() = if (parts.isEmpty()) itemMarshaller.toBytes(large.withReads(emptyList())).size + 2 * FRAME_BYTES else READS_FRAME_BYTES
    var bytes = baseBytes()
    for (read in large.reads) {
        val readBytes = readMarshaller.toBytes(read).size + FRAME_BYTES
        if (current.isNotEmpty() && bytes + readBytes > MAX_BATCH_BYTES) {
            parts += current.toList()
            current.clear()
            bytes = baseBytes()
        }
        current += read
        bytes += readBytes
    }
    parts += current.toList()
    return listOf(SharedLibraryBatch { items = listOf(large.withReads(parts.first())) }) + parts.drop(1).map { reads ->
        SharedLibraryBatch {
            moreReads = listOf(SharedItemReads {
                itemId = large.id
                this.reads = reads
            })
        }
    }
}

private fun SharedItem.withReads(reads: List<SharedRead>) = SharedItem {
    val item = this@withReads
    id = item.id
    edition = item.edition
    if (item.presence.hasStatus) status = item.status
    if (item.presence.hasFormat) format = item.format
    this.reads = reads
}

/** The first 16 bytes of a SHA-256 hash over parts. The length of each part is in the hash too. */
private class VersionHash {
    private val digest = MessageDigest.getInstance("SHA-256")

    fun add(part: ByteArray) {
        digest.update(ByteBuffer.allocate(Int.SIZE_BYTES).putInt(part.size).array())
        digest.update(part)
    }

    fun finish() = ByteString(digest.digest(), 0, VERSION_BYTES)
}

private val headerMarshaller = grpcMarshallerOf<SharedLibraryHeader>()
private val itemMarshaller = grpcMarshallerOf<SharedItem>()
private val readMarshaller = grpcMarshallerOf<SharedRead>()

private fun <T : Any> GrpcMarshaller<T>.toBytes(value: T): ByteArray = encode(value).readByteArray()

private fun LibraryItem.toShared(edition: SharedEdition) = SharedItem {
    val item = this@toShared
    id = item.id
    this.edition = edition
    if (item.presence.hasStatus) item.status.toShared()?.let { status = it }
    if (item.presence.hasFormat) format = when (item.format) {
        BookFormat.PAPER -> SharedBookFormat.PAPER
        BookFormat.EBOOK -> SharedBookFormat.EBOOK
        BookFormat.AUDIOBOOK -> SharedBookFormat.AUDIOBOOK
        BookFormat.UNSPECIFIED, is BookFormat.UNRECOGNIZED -> SharedBookFormat.UNSPECIFIED
    }
    reads = item.reads.map { it.toShared() }
}

private fun ItemStatus.toShared(): SharedStatus? = when (val kind = kind) {
    is ItemStatus.Kind.BuiltIn -> SharedStatus { this.kind = SharedStatus.Kind.BuiltIn(kind.value.toShared()) }
    is ItemStatus.Kind.CustomStatusId -> SharedStatus { this.kind = SharedStatus.Kind.CustomStatusId(kind.value) }
    null -> null
}

private fun BuiltInStatus.toShared(): SharedBuiltInStatus = when (this) {
    BuiltInStatus.UNREAD -> SharedBuiltInStatus.UNREAD
    BuiltInStatus.READING -> SharedBuiltInStatus.READING
    BuiltInStatus.READ -> SharedBuiltInStatus.READ
    BuiltInStatus.POSTPONED -> SharedBuiltInStatus.POSTPONED
    BuiltInStatus.DROPPED -> SharedBuiltInStatus.DROPPED
    BuiltInStatus.UNSPECIFIED, is BuiltInStatus.UNRECOGNIZED -> SharedBuiltInStatus.UNSPECIFIED
}

private fun LibraryRead.toShared() = SharedRead {
    val read = this@toShared
    if (read.presence.hasDate) date = read.date
    if (read.presence.hasRating) rating = read.rating
    if (read.presence.hasReview) review = read.review
}

private fun Edition.toShared() = SharedEdition {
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
