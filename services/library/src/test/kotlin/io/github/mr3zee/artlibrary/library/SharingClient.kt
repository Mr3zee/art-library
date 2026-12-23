package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.library.v1.GetLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharingCounterRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.ItemStatus
import io.github.mr3zee.artlibrary.library.v1.LibraryChange
import io.github.mr3zee.artlibrary.library.v1.SetItemHiddenRequest
import io.github.mr3zee.artlibrary.library.v1.SharedCart
import io.github.mr3zee.artlibrary.library.v1.SharedItem
import io.github.mr3zee.artlibrary.library.v1.SharedLibrary
import io.github.mr3zee.artlibrary.library.v1.SharedRead
import io.github.mr3zee.artlibrary.library.v1.SharedShelf
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.library.v1.SharingSettings
import io.github.mr3zee.artlibrary.library.v1.SharingSwitches
import io.github.mr3zee.artlibrary.library.v1.UpdateSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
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

/** The sharing calls for one account. */
class SharingCalls(private val service: SharingService, private val account: String) {
    suspend fun settings(): SharingSettings =
        service.getSharingSettings(GetSharingSettingsRequest { accountId = account }).settings

    suspend fun setSwitches(value: SharingSwitches): SharingSettings =
        service.updateSharingSettings(UpdateSharingSettingsRequest {
            accountId = account
            switches = value
        }).settings

    suspend fun setHidden(item: String, value: Boolean = true): LibraryChange =
        service.setItemHidden(SetItemHiddenRequest {
            accountId = account
            itemId = item
            hidden = value
        }).change

    suspend fun visit(): GetSharedLibraryResponse =
        service.getSharedLibrary(GetSharedLibraryRequest { accountId = account })

    suspend fun edition(item: String): String = service.getSharedItem(GetSharedItemRequest {
        accountId = account
        itemId = item
    }).editionId

    suspend fun counter(): Long =
        service.getSharingCounter(GetSharingCounterRequest { accountId = account }).sharingCounter
}

@OptIn(ExperimentalRpcApi::class)
fun SharedLibrary.toBytes(): ByteArray = grpcMarshallerOf<SharedLibrary>().encode(this).readByteArray()

/** The filter of `Library.visible` in `shared/client`, written a second time for the messages of the service. */
fun GetLibraryResponse.visible(ownerName: String, switches: SharingSwitches): SharedLibrary {
    val visible = items.filter { !it.hidden }.associate { item ->
        item.id to SharedItem {
            id = item.id
            editionId = item.editionId
            if (item.presence.hasStatus) status = item.status
            if (item.presence.hasFormat) format = item.format
            reads = item.reads.map { read ->
                val content = read.content
                SharedRead {
                    if (switches.showDates) date = content.date
                    if (switches.showRatings && content.presence.hasRating) rating = content.rating
                    if (switches.showReviews && content.presence.hasReview) review = content.review
                }
            }
        }
    }
    val visibleShelves = shelves.map { shelf ->
        SharedShelf {
            id = shelf.id
            name = shelf.name
            itemIds = shelf.itemIds.filter { it in visible }
        }
    }
    val visibleCart = if (switches.showWishlist) cart.itemIds.filter { it in visible } else null
    val shown = (visibleShelves.flatMap { it.itemIds } + visibleCart.orEmpty()).map(visible::getValue)
    val used = shown.filter { it.presence.hasStatus }
        .mapNotNull { (it.status.kind as? ItemStatus.Kind.CustomStatusId)?.value }
    return SharedLibrary {
        ownerDisplayName = ownerName
        this.shelves = visibleShelves
        visibleCart?.let { ids -> cart = SharedCart { itemIds = ids } }
        customStatuses = this@visible.customStatuses.statuses.filter { it.id in used }
        items = shown
    }
}
