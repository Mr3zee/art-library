package io.github.mr3zee.artlibrary.federation.remote

import io.github.mr3zee.artlibrary.common.cleanLines
import io.github.mr3zee.artlibrary.common.cleanName
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.GameStore
import io.github.mr3zee.artlibrary.domain.CHOSEN_CROP_SIZE
import io.github.mr3zee.artlibrary.domain.ItemFact
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.VisitLimits
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.federation.v1.Wing as ProtoWing
import io.github.mr3zee.artlibrary.domain.wingOf
import io.github.mr3zee.artlibrary.federation.grpc.LibraryPage
import io.github.mr3zee.artlibrary.federation.grpc.VERSION_BYTES
import io.github.mr3zee.artlibrary.federation.grpc.VisibleStacks
import io.github.mr3zee.artlibrary.federation.grpc.bytesOf
import io.github.mr3zee.artlibrary.federation.grpc.kind
import io.github.mr3zee.artlibrary.federation.grpc.parseBytes
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.SharedBookFormat
import io.github.mr3zee.artlibrary.federation.v1.SharedBuiltInStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedCart
import io.github.mr3zee.artlibrary.federation.v1.SharedCopy
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverCrop
import io.github.mr3zee.artlibrary.federation.v1.SharedFrontCrop
import io.github.mr3zee.artlibrary.federation.v1.SharedCustomStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedGameCopy
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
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
 * @property kindOfLastItem its kind, or `null` for an item that the visitor doesn't get
 * @property pages the number of pages before
 * @property size their size by the rules of [VisitLimits]
 * @property isOnShownItem the first item of the next page can lie on the last one of this page, see [VisibleStacks]
 * @property token the token of the other instance
 */
internal data class RemotePlace(
    val version: ByteString,
    val itemCount: Int,
    val cartStart: Int,
    val sentItems: Int,
    val lastItem: String,
    val readsOfLastItem: Int,
    val kindOfLastItem: ItemKind?,
    val pages: Int,
    val size: Long,
    val isOnShownItem: Boolean,
    val token: ByteString,
) {
    fun toBytes(): ByteArray = bytesOf {
        write(version.toByteArray())
        writeInt(itemCount)
        writeInt(cartStart)
        writeInt(sentItems)
        writeUTF(lastItem)
        writeInt(readsOfLastItem)
        writeUTF(kindOfLastItem?.name.orEmpty())
        writeInt(pages)
        writeLong(size)
        writeBoolean(isOnShownItem)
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
                kindOfLastItem = readUTF().ifEmpty { null }?.let(ItemKind::valueOf),
                pages = readInt(),
                size = readLong(),
                isOnShownItem = readBoolean(),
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
private const val MAX_REVIEW = 10_000
private const val MAX_COPIES = 50
private const val MAX_SEASONS = 1_000
private const val CROP_UNITS = 10_000
private val OWN_CODE_LENGTH = 2..3
internal val SEASON_NUMBERS = 0..9_999
internal val EPISODES = 0..10_000
private val MINUTES = 0..6_000_000
private val TRAYS = 0 until MAX_ITEMS
private val RATING_QUARTERS = 4..40
internal val COVER_SIDE = 1..2_000

private val ID = Regex("[A-Za-z0-9-]{1,36}")
internal val COLOR = Regex("#[0-9a-f]{6}")
private val DATE = Regex("([0-9]{4})(?:-([0-9]{2})(?:-([0-9]{2}))?)?")

internal const val NO_NAME = "Untitled"
internal const val NO_COLOR = "#808080"

internal fun isSharedId(text: String): Boolean = ID.matches(text)

/**
 * Checks one page of another instance, which can be hostile. The list of the errors and of the fallbacks is at `ReadSharedLibraryResponse` in
 * the contract.
 *
 * @param asked the wing in the request, with the wings that this instance has
 * @param place the place in the request, or `null` for the first page
 * @param knownVersion the value in the request
 * @param ownerName the user name of the owner, for a display name without a visible character
 * @return `null` for an error in the structure. Then no part of the answer is usable.
 */
internal fun readRemotePage(
    messages: List<ReadSharedLibraryResponse>,
    asked: AskedWing,
    place: RemotePlace?,
    knownVersion: ByteString?,
    ownerName: String,
): RemotePage? {
    val parts = messages.mapNotNull { it.part }
    val start = (parts.firstOrNull() as? ReadSharedLibraryResponse.Part.Start)?.value ?: return null
    val batches = parts.drop(1).map { (it as? ReadSharedLibraryResponse.Part.Batch)?.value ?: return null }
    if (start.wing != asked.wing || start.version.size != VERSION_BYTES) return null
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
    if (header != null && !(header.isValid() && header.showsOnly(asked.wing))) return null

    val itemCount = header?.itemCount ?: checkNotNull(place).itemCount
    val cartStart = place?.cartStart ?: (itemCount - (header?.cart?.itemCount ?: 0))
    val content = PageContent(place, asked)
    if (!batches.all(content::add)) return null
    val sentItems = start.firstItem + content.items.size
    if (sentItems > itemCount || token == null && sentItems < itemCount || !content.hasContent && (itemCount > 0 || token != null)) return null
    val stacks = VisibleStacks(isOnShownItem = place?.isOnShownItem ?: false)
    val page = LibraryPage(
        version = start.version,
        header = header?.cleaned(asked, ownerName),
        firstItem = start.firstItem,
        continuedItem = place?.lastItem,
        continuedReads = content.continuedReads.map { it.cleaned(place?.kindOfLastItem) },
        items = content.knownItems(stacks, isOnCart = { index -> start.firstItem + index >= cartStart }),
        hasNext = token != null,
        unknownItems = content.unknownItems,
    )
    val pages = (place?.pages ?: 0) + 1
    val size = (place?.size ?: 0) + page.visitSize
    if (size > VisitLimits.maxSize(itemCount)) return RemotePage.TooLarge
    if (token != null && !VisitLimits.allowsNextPage(pages, size)) return null
    val next = token?.let {
        RemotePlace(
            start.version, itemCount, cartStart, sentItems, content.lastItem, content.readsOfLastItem, content.kindOfLastItem, pages, size,
            stacks.isOnShownItem, it,
        )
    }
    return RemotePage.Open(page, next)
}

/** The items of one page with all their reads. */
private class PageContent(private val place: RemotePlace?, private val asked: AskedWing) {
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
     * The places of the items without a [knownRecord]. Such an item counts for the structure, as the other instance counted it, and nothing else of it goes
     * on. Nobody shows or logs how many there are.
     */
    val unknownItems: List<Int> get() = items.indices.filter { items[it].first.knownRecord() == null }

    val kindOfLastItem: ItemKind? get() = if (items.isEmpty()) place?.kindOfLastItem else items.last().first.knownRecord()?.kind

    /** Returns `null` for a kind that this release doesn't know, and for one that the wing of the request doesn't have. */
    private fun SharedItem.knownRecord(): SharedItem.Record? = record?.takeIf { asked.has(it.kind) }

    /** The items with a known kind, with clean texts and only known values. */
    fun knownItems(stacks: VisibleStacks, isOnCart: (index: Int) -> Boolean): List<SharedItem> = items.mapIndexedNotNull { index, (item, reads) ->
        val record = item.knownRecord()
        if (record == null) {
            stacks.leaveOut(item.pose.cleaned())
            null
        } else item.cleaned(record, stacks.show(item.pose.cleaned()), isOnCart(index), reads)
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

/** A wing that isn't in the list of the owner has no content. So the list alone tells the visitor whether the room is there. */
private fun SharedLibraryHeader.showsOnly(asked: ProtoWing): Boolean =
    asked in wings || shelves.isEmpty() && customStatuses.isEmpty() && !presence.hasCart && itemCount == 0

/** Returns `null` when an ID isn't valid or exists two times. */
private fun <T> List<T>.uniqueIds(id: (T) -> String): Set<String>? =
    map(id).takeIf { ids -> ids.all(::isSharedId) }?.toSet()?.takeIf { it.size == size }

private fun SharedLibraryHeader.cleaned(asked: AskedWing, ownerName: String) = SharedLibraryHeader {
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
    wings = header.wings.filter(asked::knows).distinct()
}

/** Keeps only the facts that the kind of the [knownRecord] has. */
private fun SharedItem.cleaned(knownRecord: SharedItem.Record, shownPose: SharedPose, isOnCart: Boolean, allReads: List<SharedRead>) = SharedItem {
    val item = this@cleaned
    val kind = knownRecord.kind
    id = item.id
    record = knownRecord.cleaned()
    pose = shownPose
    if (item.presence.hasStatus && !isOnCart) item.status.takeIf { it.isStatusOf(kind) }?.let { status = it }
    if (item.presence.hasFormat && ItemFact.FORMAT.isOf(kind) && item.format != SharedBookFormat.UNSPECIFIED && item.format !is SharedBookFormat.UNRECOGNIZED) {
        format = item.format
    }
    reads = allReads.map { it.cleaned(kind) }
    if (item.presence.hasOpinion && !isOnCart) item.opinion.cleaned()?.let { opinion = it }
    if (item.presence.hasMainCopy && ItemFact.EDITION.isOf(kind)) item.mainCopy.cleaned()?.let { mainCopy = it }
    copies = item.copies.take(MAX_COPIES).mapNotNull { it.cleaned(kind) }
    if (!isOnCart && ItemFact.SEASON.isOf(kind)) seasons = item.seasons.take(MAX_SEASONS).mapNotNull { it.cleaned() }.distinctBy { it.season }.sortedBy { it.season }
    if (item.presence.hasTotalMinutes && ItemFact.MINUTES.isOf(kind) && !isOnCart && item.totalMinutes in MINUTES) totalMinutes = item.totalMinutes
    if (item.presence.hasStandingCrop) item.standingCrop.takeIf { it.isValid() }?.let { standingCrop = it }
    if (item.presence.hasLyingCrop) item.lyingCrop.takeIf { it.isValid() }?.let { lyingCrop = it }
    if (item.presence.hasPosterCrop && ItemFact.POSTER_CROP.isOf(kind)) item.posterCrop.takeIf { it.isValid() && it.height in CHOSEN_CROP_SIZE }?.let { posterCrop = it }
    if (item.presence.hasFrontCrop && ItemFact.FRONT_CROP.isOf(kind)) item.frontCrop.takeIf { it.isValid() }?.let { frontCrop = it }
    if (item.presence.hasTray && isOnCart && item.tray in TRAYS) tray = item.tray
}

private fun SharedPose.cleaned(): SharedPose = when (this) {
    SharedPose.FACE_OUT, SharedPose.LYING, SharedPose.ON_ITEM_BEFORE -> this
    SharedPose.STANDING, SharedPose.UNSPECIFIED, is SharedPose.UNRECOGNIZED -> SharedPose.STANDING
}

/** Returns `null` for a copy of an unknown kind, and for one that an item of the kind can't have. */
private fun SharedCopy.cleaned(kindOfItem: ItemKind): SharedCopy? = when (val copy = kind) {
    is SharedCopy.Kind.Game -> copy.value.cleaned()?.takeIf { kindOfItem == ItemKind.GAME }?.let { SharedCopy { kind = SharedCopy.Kind.Game(it) } }
    is SharedCopy.Kind.Video -> when (copy.value) {
        SharedVideoMedium.UNSPECIFIED, is SharedVideoMedium.UNRECOGNIZED -> null
        else -> if (wingOf(kindOfItem) == Wing.VIDEO) SharedCopy { kind = copy } else null
    }
    null -> null
}

/** Returns `null` for an unknown platform or case. */
private fun SharedGameCopy.cleaned(): SharedGameCopy? {
    val copy = this
    if (GamePlatform.entries.none { it.name == copy.platform } || GameCase.entries.none { it.name == copy.caseFamily }) return null
    return SharedGameCopy {
        platform = copy.platform
        caseFamily = copy.caseFamily
        if (copy.presence.hasStore && copy.platform == GamePlatform.PC.name && GameStore.entries.any { it.name == copy.store }) store = copy.store
        if (copy.presence.hasOwnPlatform && copy.platform == GamePlatform.OTHER.name) copy.ownPlatform.cleaned()?.let { ownPlatform = it }
    }
}

private fun SharedOwnPlatform.cleaned(): SharedOwnPlatform? {
    val shownName = line(name, MAX_NAME) ?: return null
    if (code.length !in OWN_CODE_LENGTH || !code.all(Char::isLetterOrDigit)) return null
    return SharedOwnPlatform {
        name = shownName
        code = this@cleaned.code
    }
}

/** Returns `null` for a season without a valid number or without a visible value. */
private fun SharedSeason.cleaned(): SharedSeason? {
    val shown = if (presence.hasOpinion) opinion.cleaned() else null
    if (season !in SEASON_NUMBERS || episodes !in EPISODES || episodes == 0 && shown == null) return null
    return SharedSeason {
        season = this@cleaned.season
        episodes = this@cleaned.episodes
        shown?.let { opinion = it }
    }
}

private fun SharedFrontCrop.isValid(): Boolean = middleX in 0..CROP_UNITS && middleY in 0..CROP_UNITS && size in CHOSEN_CROP_SIZE

private fun SharedCoverCrop.isValid(): Boolean = left in 0..CROP_UNITS && top in 0..CROP_UNITS && height in 1..CROP_UNITS - top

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

private fun SharedStatus.isStatusOf(kindOfItem: ItemKind): Boolean = when (val status = kind) {
    is SharedStatus.Kind.CustomStatusId -> isSharedId(status.value)
    is SharedStatus.Kind.BuiltIn -> when (status.value) {
        SharedBuiltInStatus.WAITING -> kindOfItem == ItemKind.SERIES
        SharedBuiltInStatus.ENDLESS -> kindOfItem == ItemKind.GAME
        SharedBuiltInStatus.UNSPECIFIED, is SharedBuiltInStatus.UNRECOGNIZED -> false
        else -> true
    }
    null -> false
}

/** @param kind the kind of the item, or `null` for an item that the visitor doesn't get */
private fun SharedRead.cleaned(kind: ItemKind?) = SharedRead {
    val read = this@cleaned
    fun canHave(fact: ItemFact) = kind != null && fact.isOf(kind)
    if (read.presence.hasDate && isDate(read.date)) date = read.date
    if (read.presence.hasRatingQuarters && read.ratingQuarters in RATING_QUARTERS) ratingQuarters = read.ratingQuarters
    if (read.presence.hasReview) cut(cleanLines(read.review), MAX_REVIEW)?.let { review = it }
    if (read.presence.hasSeason && canHave(ItemFact.SEASON) && read.season in SEASON_NUMBERS) season = read.season
    if (read.presence.hasVenue && canHave(ItemFact.VENUE) && read.venue != SharedVenue.UNSPECIFIED && read.venue !is SharedVenue.UNRECOGNIZED) venue = read.venue
    if (read.presence.hasExtent && canHave(ItemFact.EXTENT) && read.extent != SharedPlayExtent.UNSPECIFIED && read.extent !is SharedPlayExtent.UNRECOGNIZED) extent = read.extent
    if (read.presence.hasMinutes && canHave(ItemFact.MINUTES) && read.minutes in MINUTES) minutes = read.minutes
}

internal fun isDate(text: String): Boolean {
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
internal fun line(text: String, maxLength: Int): String? = cut(cleanName(text), maxLength)

/** Counts characters and not UTF-16 units, so it never cuts one in half. */
private fun cut(text: String, maxLength: Int): String? {
    if (text.length <= maxLength || text.codePointCount(0, text.length) <= maxLength) return text.ifEmpty { null }
    return text.substring(0, text.offsetByCodePoints(0, maxLength)).trimEnd().ifEmpty { null }
}
