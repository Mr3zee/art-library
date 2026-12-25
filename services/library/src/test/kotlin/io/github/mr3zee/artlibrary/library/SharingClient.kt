package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.library.v1.CustomStatus
import io.github.mr3zee.artlibrary.library.v1.GetLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemsRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemsResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharedOutlineRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedOutlineResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharingCounterRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.ItemStatus
import io.github.mr3zee.artlibrary.library.v1.LibraryChange
import io.github.mr3zee.artlibrary.library.v1.RemoveFriendsLetterRequest
import io.github.mr3zee.artlibrary.library.v1.SetItemHiddenRequest
import io.github.mr3zee.artlibrary.library.v1.SharedItem
import io.github.mr3zee.artlibrary.library.v1.SharedOpinion
import io.github.mr3zee.artlibrary.library.v1.SharedOutline
import io.github.mr3zee.artlibrary.library.v1.SharedRead
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.library.v1.SharingSettings
import io.github.mr3zee.artlibrary.library.v1.SharingSwitches
import io.github.mr3zee.artlibrary.library.v1.UpdateSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.uuid.Uuid
import kotlinx.io.bytestring.ByteString
import kotlinx.io.readByteArray
import kotlinx.rpc.grpc.marshaller.grpcMarshallerOf
import kotlinx.rpc.internal.utils.ExperimentalRpcApi

fun switches(ratings: Boolean = true, dates: Boolean = true, reviews: Boolean = true, wishlist: Boolean = true) =
    SharingSwitches {
        showRatings = ratings
        showDates = dates
        showReviews = reviews
        showWishlist = wishlist
    }

/** The sharing calls for one account and one wing. */
class SharingCalls(private val service: SharingService, private val account: String, private val ownWing: Wing = Wing.BOOKS) {
    suspend fun settings(): SharingSettings =
        service.getSharingSettings(GetSharingSettingsRequest { accountId = account }).settings

    suspend fun setSwitches(value: SharingSwitches): SharingSettings =
        service.updateSharingSettings(UpdateSharingSettingsRequest {
            accountId = account
            switches = value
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
        })

    suspend fun items(after: String? = null, reads: Int? = null): GetSharedItemsResponse =
        service.getSharedItems(GetSharedItemsRequest {
            accountId = account
            wing = ownWing
            after?.let { afterItemId = it }
            reads?.let { readsOfItem = it }
        })

    /** Reads the outline and all items, as the `federation` service does. It starts again after a change. */
    suspend fun visit(): Visit {
        while (true) return readVisit() ?: continue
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

    /**
     * The bytes of each answer that a friend's visit can depend on: the outline, all parts of the items, the item of each cover, and the
     * settings. The counter is not in them, because it never leaves the instance.
     */
    @OptIn(ExperimentalRpcApi::class)
    suspend fun answers(): List<ByteString> {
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
            parts += items(last?.id, reads)
        }
        val counter = counter()
        assertEquals(setOf(counter), (parts.map { it.sharingCounter } + outline.sharingCounter).toSet())
        return buildList {
            add(ByteString(grpcMarshallerOf<SharedOutline>().encode(outline.outline).readByteArray()))
            add(outline.version)
            add(ByteString(grpcMarshallerOf<SharingSettings>().encode(settings()).readByteArray()))
            for (part in parts) {
                part.items.mapTo(this) { ByteString(grpcMarshallerOf<SharedItem>().encode(it).readByteArray()) }
                part.continuedReads.mapTo(this) { ByteString(grpcMarshallerOf<SharedRead>().encode(it).readByteArray()) }
                add(ByteString("${part.items.size} ${part.continuedReads.size} ${part.hasMoreReads} ${part.unknownItem}".encodeToByteArray()))
                for (item in part.items) add(ByteString(record(item.id).encodeToByteArray()))
            }
        }
    }

    suspend fun record(item: String): String = service.getSharedItem(GetSharedItemRequest {
        accountId = account
        itemId = item
    }).recordId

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
    val ids = ArrayDeque(items.map { it.id })
    fun take(count: Int) = List(count) { ids.removeFirst() }
    val shelves = outline.shelves.map { SharedLibrary.Shelf(it.id, it.name, take(it.itemCount)) }
    val cart = if (outline.presence.hasCartItemCount) SharedLibrary.Cart(take(outline.cartItemCount)) else null
    assertEquals(0, ids.size)
    return SharedLibrary(outline.ownerDisplayName, shelves, cart, outline.customStatuses, items)
}

private fun SharedItem.withMoreReads(more: List<SharedRead>) = SharedItem {
    val item = this@withMoreReads
    id = item.id
    recordId = item.recordId
    if (item.presence.hasStatus) status = item.status
    if (item.presence.hasFormat) format = item.format
    reads = item.reads + more
    if (item.presence.hasOpinion) opinion = item.opinion
}

/** The filter of `Library.visible` in `shared/client`, written a second time for the messages of the service. */
fun GetLibraryResponse.visible(ownerName: String, switches: SharingSwitches): SharedLibrary {
    val visible = items.filter { !it.hidden }.associate { item ->
        item.id to SharedItem {
            id = item.id
            recordId = item.recordId
            if (item.presence.hasStatus) status = item.status
            if (item.presence.hasFormat) format = item.format
            // A line of a season looks like a line of the complete series, so friends don't get it before step M6.
            reads = item.experiences.filter { !it.presence.hasSeason }.map { read ->
                val content = read.content
                SharedRead {
                    if (switches.showDates && content.presence.hasDate) date = content.date
                    if (switches.showRatings && content.presence.hasRatingQuarters) ratingQuarters = content.ratingQuarters
                    if (switches.showReviews && content.presence.hasReview) review = content.review
                }
            }
            val rating = item.opinion.ratingQuarters.takeIf { switches.showRatings && item.opinion.presence.hasRatingQuarters }
            val text = item.opinion.review.takeIf { switches.showReviews && item.opinion.presence.hasReview }
            if (rating != null || text != null) opinion = SharedOpinion {
                rating?.let { ratingQuarters = it }
                text?.let { review = it }
            }
        }
    }
    val visibleShelves = shelves.map { shelf ->
        SharedLibrary.Shelf(shelf.id, shelf.name, shelf.itemIds.filter { it in visible })
    }
    val visibleCart = if (switches.showWishlist) cart.itemIds.filter { it in visible } else null
    val shown = (visibleShelves.flatMap { it.itemIds } + visibleCart.orEmpty()).map(visible::getValue)
    val used = shown.filter { it.presence.hasStatus }
        .mapNotNull { (it.status.kind as? ItemStatus.Kind.CustomStatusId)?.value }
    return SharedLibrary(
        ownerName, visibleShelves, visibleCart?.let(SharedLibrary::Cart), customStatuses.statuses.filter { it.id in used }, shown,
    )
}
