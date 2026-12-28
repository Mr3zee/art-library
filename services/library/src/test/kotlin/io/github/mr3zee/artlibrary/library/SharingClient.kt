package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.library.v1.CustomStatus
import io.github.mr3zee.artlibrary.library.v1.GetLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemsRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemsResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharedOutlineRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedOutlineResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharingCounterRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.Item
import io.github.mr3zee.artlibrary.library.v1.ItemKind
import io.github.mr3zee.artlibrary.library.v1.ItemStatus
import io.github.mr3zee.artlibrary.library.v1.LibraryChange
import io.github.mr3zee.artlibrary.library.v1.Opinion
import io.github.mr3zee.artlibrary.library.v1.RemoveFriendsLetterRequest
import io.github.mr3zee.artlibrary.library.v1.SetItemHiddenRequest
import io.github.mr3zee.artlibrary.library.v1.SetWingSharedRequest
import io.github.mr3zee.artlibrary.library.v1.SharedItem
import io.github.mr3zee.artlibrary.library.v1.SharedOpinion
import io.github.mr3zee.artlibrary.library.v1.SharedOutline
import io.github.mr3zee.artlibrary.library.v1.SharedPose
import io.github.mr3zee.artlibrary.library.v1.SharedRead
import io.github.mr3zee.artlibrary.library.v1.SharedSeason
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.library.v1.SharingSettings
import io.github.mr3zee.artlibrary.library.v1.SharingSwitches
import io.github.mr3zee.artlibrary.library.v1.UpdateSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.copy
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.uuid.Uuid
import kotlinx.io.bytestring.ByteString
import kotlinx.io.readByteArray
import kotlinx.rpc.grpc.marshaller.grpcMarshallerOf
import kotlinx.rpc.internal.utils.ExperimentalRpcApi

fun switches(ratings: Boolean = true, dates: Boolean = true, reviews: Boolean = true, wishlist: Boolean = true, progress: Boolean = true) =
    SharingSwitches {
        showRatings = ratings
        showDates = dates
        showReviews = reviews
        showWishlist = wishlist
        showProgress = progress
    }

/** Each combination of the five switches. */
val ALL_SWITCHES: List<SharingSwitches> =
    List(32) { bits -> switches(bits and 1 == 0, bits and 2 == 0, bits and 4 == 0, bits and 8 == 0, bits and 16 == 0) }

val ALL_KINDS = listOf(ItemKind.BOOK, ItemKind.FILM, ItemKind.SERIES, ItemKind.GAME)

/** The sharing calls for one account and one wing. [kinds] are the ones that the app of the friend knows. */
class SharingCalls(
    private val service: SharingService,
    private val account: String,
    private val ownWing: Wing = Wing.BOOKS,
    private val kinds: List<ItemKind> = ALL_KINDS,
) {
    suspend fun settings(): SharingSettings =
        service.getSharingSettings(GetSharingSettingsRequest { accountId = account }).settings

    suspend fun setSwitches(value: SharingSwitches): SharingSettings =
        service.updateSharingSettings(UpdateSharingSettingsRequest {
            accountId = account
            switches = value
        }).settings

    /** The owner confirms "What friends see" and changes no switch. Before it, friends see no wing, so a test about a visit needs it. */
    suspend fun confirm(): SharingSettings = setSwitches(settings().switches)

    /** Opens the wing for friends, or closes it. */
    suspend fun setShared(value: Boolean, wingOfCall: Wing = ownWing): SharingSettings =
        service.setWingShared(SetWingSharedRequest {
            accountId = account
            wing = wingOfCall
            shared = value
        }).settings

    suspend fun removeLetter(): SharingSettings =
        service.removeFriendsLetter(RemoveFriendsLetterRequest { accountId = account }).settings

    suspend fun setHidden(item: String, value: Boolean = true): LibraryChange =
        service.setItemHidden(SetItemHiddenRequest {
            accountId = account
            itemId = item
            hidden = value
        }).change

    suspend fun outline(): GetSharedOutlineResponse =
        service.getSharedOutline(GetSharedOutlineRequest {
            accountId = account
            wing = ownWing
            knownKinds = kinds
        })

    suspend fun items(after: String? = null, reads: Int? = null): GetSharedItemsResponse =
        service.getSharedItems(GetSharedItemsRequest {
            accountId = account
            wing = ownWing
            knownKinds = kinds
            after?.let { afterItemId = it }
            reads?.let { readsOfItem = it }
        })

    /** Reads the outline and all items, as the `federation` service does. It starts again after a change. */
    suspend fun visit(): Visit {
        repeat(1_000) { readVisit()?.let { return it } }
        error("The library changes during each visit.")
    }

    private suspend fun readVisit(): Visit? {
        val outline = outline()
        val items = mutableListOf<SharedItem>()
        var reads: Int? = null
        var pages = 0
        val count = outline.outline.itemHashes.size / 16
        while (items.size < count || reads != null) {
            val part = items(items.lastOrNull()?.id, reads)
            if (part.sharingCounter != outline.sharingCounter) return null
            assertTrue(part.items.isNotEmpty() || part.continuedReads.isNotEmpty(), "A part without content")
            assertTrue(part.items.size <= 500 && part.items.sumOf { it.reads.size } + part.continuedReads.size <= 2_500)
            if (part.continuedReads.isNotEmpty()) items += items.removeLast().withMoreReads(part.continuedReads)
            items += part.items
            reads = if (part.hasMoreReads) items.last().reads.size else null
            pages++
        }
        return Visit(outline, sharedLibrary(outline.outline, items), pages)
    }

    /** [answersForFriends] and the settings of the owner. */
    @OptIn(ExperimentalRpcApi::class)
    suspend fun answers(): List<ByteString> =
        answersForFriends() + ByteString(grpcMarshallerOf<SharingSettings>().encode(settings()).readByteArray())

    /**
     * The bytes of each answer that a friend's visit can depend on: the outline, all parts of the items, and the item of each cover. The counter is not
     * in them, because it never leaves the instance.
     */
    @OptIn(ExperimentalRpcApi::class)
    suspend fun answersForFriends(): List<ByteString> {
        val outline = outline()
        val parts = mutableListOf<GetSharedItemsResponse>()
        val count = outline.outline.itemHashes.size / 16
        while (parts.sumOf { it.items.size } < count || parts.lastOrNull()?.hasMoreReads == true) {
            val last = parts.lastOrNull { it.items.isNotEmpty() }?.items?.last()
            // The reads of the last item can be in several parts.
            val reads = if (parts.lastOrNull()?.hasMoreReads == true) {
                val own = parts.indexOfLast { it.items.isNotEmpty() }
                last!!.reads.size + parts.drop(own + 1).sumOf { it.continuedReads.size }
            } else null
            parts += items(last?.id, reads).also { assertTrue(it.items.isNotEmpty() || it.continuedReads.isNotEmpty(), "A part without content") }
        }
        val counter = counter()
        assertEquals(setOf(counter), (parts.map { it.sharingCounter } + outline.sharingCounter).toSet())
        return buildList {
            add(ByteString(grpcMarshallerOf<SharedOutline>().encode(outline.outline).readByteArray()))
            add(outline.version)
            for (part in parts) {
                part.items.mapTo(this) { ByteString(grpcMarshallerOf<SharedItem>().encode(it).readByteArray()) }
                part.continuedReads.mapTo(this) { ByteString(grpcMarshallerOf<SharedRead>().encode(it).readByteArray()) }
                add(ByteString("${part.items.size} ${part.continuedReads.size} ${part.hasMoreReads} ${part.unknownItem}".encodeToByteArray()))
                for (item in part.items) add(ByteString(record(item.id).encodeToByteArray()))
            }
        }
    }

    suspend fun record(item: String): String = sharedItem(item).recordId

    suspend fun sharedItem(item: String): GetSharedItemResponse = service.getSharedItem(GetSharedItemRequest {
        accountId = account
        itemId = item
    })

    suspend fun counter(): Long =
        service.getSharingCounter(GetSharingCounterRequest {
            accountId = account
            wing = ownWing
        }).sharingCounter
}

/** @property pages the number of calls for the items */
class Visit(val outline: GetSharedOutlineResponse, val library: SharedLibrary, val pages: Int) {
    val version get() = outline.version
    val sharingCounter get() = outline.sharingCounter
}

/** The library that a friend puts together from the outline and the items. */
data class SharedLibrary(
    val ownerDisplayName: String,
    val sharedWings: List<Wing>,
    val shelves: List<Shelf>,
    val cart: Cart?,
    val customStatuses: List<CustomStatus>,
    val items: List<SharedItem>,
) {
    data class Shelf(val id: String, val name: String, val itemIds: List<String>)
    data class Cart(val itemIds: List<String>)

    @OptIn(ExperimentalRpcApi::class)
    val itemBytes: List<ByteString> get() = items.map { ByteString(grpcMarshallerOf<SharedItem>().encode(it).readByteArray()) }
}

private fun sharedLibrary(outline: SharedOutline, items: List<SharedItem>): SharedLibrary {
    val records = outline.recordIds.toByteArray().toList().chunked(16) { Uuid.fromByteArray(it.toByteArray()).toString() }
    assertEquals(items.map { it.recordId }, records)
    val statuses = outline.customStatusNumbers.toByteArray().map { outline.customStatuses.getOrNull(it - 1)?.id }
    assertEquals(items.map { (it.status.kind as? ItemStatus.Kind.CustomStatusId)?.value }, statuses)
    assertEquals(items.map { it.pose.number }, outline.poses.toByteArray().map { it.toInt() })
    val ids = ArrayDeque(items.map { it.id })
    fun take(count: Int) = List(count) { ids.removeFirst() }
    val shelves = outline.shelves.map { SharedLibrary.Shelf(it.id, it.name, take(it.itemCount)) }
    val cart = if (outline.presence.hasCartItemCount) SharedLibrary.Cart(take(outline.cartItemCount)) else null
    assertEquals(0, ids.size)
    return SharedLibrary(outline.ownerDisplayName, outline.sharedWings, shelves, cart, outline.customStatuses, items)
}

private fun SharedItem.withMoreReads(more: List<SharedRead>) = copy { reads = this@withMoreReads.reads + more }

/**
 * The rules for friends, written a second time for the messages of the owner. It must not use code of the service.
 *
 * @param sharedWings the wings that the owner shares, in their order
 */
fun GetLibraryResponse.visible(ownerName: String, switches: SharingSwitches, sharedWings: List<Wing> = listOf(wing)): SharedLibrary {
    val visible = items.filter { !it.hidden }.associateBy { it.id }
    val visibleShelves = shelves.map { shelf ->
        SharedLibrary.Shelf(shelf.id, shelf.name, shelf.itemIds.filter { it in visible })
    }
    val visibleCart = if (switches.showWishlist) cart.itemIds.filter { it in visible } else null
    val trays = cart.itemIds.zip(cart.trays).toMap()
    val shown = (visibleShelves.map { it.itemIds } + listOf(visibleCart.orEmpty())).flatMap { ids ->
        ids.mapIndexed { index, id -> visible.getValue(id).shared(switches, before = ids.getOrNull(index - 1)?.let(visible::getValue), trays[id]) }
    }
    val used = shown.filter { it.presence.hasStatus }
        .mapNotNull { (it.status.kind as? ItemStatus.Kind.CustomStatusId)?.value }
    return SharedLibrary(
        ownerName, sharedWings, visibleShelves, visibleCart?.let(SharedLibrary::Cart), customStatuses.statuses.filter { it.id in used }, shown,
    )
}

private fun Item.shared(switches: SharingSwitches, before: Item?, ownTray: Int?): SharedItem {
    val item = this
    return SharedItem {
        id = item.id
        kind = item.kind
        recordId = item.recordId
        pose = item.poseAfter(before)
        if (item.presence.hasStatus) status = item.status
        if (item.presence.hasFormat) format = item.format
        if (item.presence.hasEdition) edition = item.edition
        copies = item.holdings
        if (item.presence.hasStandingCrop) standingCrop = item.standingCrop
        if (item.presence.hasLyingCrop) lyingCrop = item.lyingCrop
        ownTray?.let { tray = it }
        reads = item.experiences.map { read ->
            val content = read.content
            SharedRead {
                if (read.presence.hasSeason) season = read.season
                if (switches.showDates && content.presence.hasDate) date = content.date
                if (switches.showDates && content.presence.hasVenue) venue = content.venue
                if (switches.showRatings && content.presence.hasRatingQuarters) ratingQuarters = content.ratingQuarters
                if (switches.showReviews && content.presence.hasReview) review = content.review
                if (switches.showProgress && content.presence.hasExtent) extent = content.extent
                if (switches.showProgress && content.presence.hasMinutes) minutes = content.minutes
            }
        }
        (if (item.presence.hasOpinion) item.opinion.shared(switches) else null)?.let { opinion = it }
        if (switches.showProgress && item.presence.hasTotalMinutes) totalMinutes = item.totalMinutes
        if (switches.showProgress) seasons = item.seasons.mapNotNull { own ->
            val shown = if (own.presence.hasOpinion) own.opinion.shared(switches) else null
            if (own.episodes == 0 && shown == null) null else SharedSeason {
                season = own.season
                episodes = own.episodes
                shown?.let { opinion = it }
            }
        }
    }
}

private fun Opinion.shared(switches: SharingSwitches): SharedOpinion? {
    val rating = ratingQuarters.takeIf { switches.showRatings && presence.hasRatingQuarters }
    val text = review.takeIf { switches.showReviews && presence.hasReview }
    return if (rating == null && text == null) null else SharedOpinion {
        rating?.let { ratingQuarters = it }
        text?.let { review = it }
    }
}

/** @param before the visible item before it in the same list */
private fun Item.poseAfter(before: Item?): SharedPose = when {
    faceOut -> SharedPose.FACE_OUT
    !presence.hasStackId -> SharedPose.STANDING
    before != null && before.presence.hasStackId && before.stackId == stackId -> SharedPose.ON_ITEM_BEFORE
    else -> SharedPose.LYING
}
