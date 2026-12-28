package io.github.mr3zee.artlibrary.library.grpc

import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.library.collection.Libraries
import io.github.mr3zee.artlibrary.library.invalid
import io.github.mr3zee.artlibrary.library.sharing.SharedItem
import io.github.mr3zee.artlibrary.library.sharing.SharedOpinion
import io.github.mr3zee.artlibrary.library.sharing.SharedOutline
import io.github.mr3zee.artlibrary.library.sharing.SharedPose
import io.github.mr3zee.artlibrary.library.sharing.SharedRead
import io.github.mr3zee.artlibrary.library.sharing.SharedSeason
import io.github.mr3zee.artlibrary.library.sharing.Sharing
import io.github.mr3zee.artlibrary.library.sharing.SharingSettings
import io.github.mr3zee.artlibrary.library.sharing.SharingSwitches
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemsRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedItemsResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharedOutlineRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharedOutlineResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharingCounterRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharingCounterResponse
import io.github.mr3zee.artlibrary.library.v1.GetSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.GetSharingSettingsResponse
import io.github.mr3zee.artlibrary.library.v1.RemoveFriendsLetterRequest
import io.github.mr3zee.artlibrary.library.v1.RemoveFriendsLetterResponse
import io.github.mr3zee.artlibrary.library.v1.SetItemHiddenRequest
import io.github.mr3zee.artlibrary.library.v1.SetItemHiddenResponse
import io.github.mr3zee.artlibrary.library.v1.SetWingSharedRequest
import io.github.mr3zee.artlibrary.library.v1.SetWingSharedResponse
import io.github.mr3zee.artlibrary.library.v1.SharedShelf
import io.github.mr3zee.artlibrary.library.v1.SharingService
import io.github.mr3zee.artlibrary.library.v1.UpdateSharingSettingsRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateSharingSettingsResponse
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import java.security.MessageDigest
import kotlinx.io.bytestring.ByteString
import kotlinx.io.readByteArray
import kotlinx.rpc.grpc.marshaller.grpcMarshallerOf
import kotlinx.rpc.internal.utils.ExperimentalRpcApi
import io.github.mr3zee.artlibrary.library.v1.ItemKind as ProtoItemKind
import io.github.mr3zee.artlibrary.library.v1.SharedItem as ProtoSharedItem
import io.github.mr3zee.artlibrary.library.v1.SharedOpinion as ProtoSharedOpinion
import io.github.mr3zee.artlibrary.library.v1.SharedOutline as ProtoSharedOutline
import io.github.mr3zee.artlibrary.library.v1.SharedPose as ProtoSharedPose
import io.github.mr3zee.artlibrary.library.v1.SharedRead as ProtoSharedRead
import io.github.mr3zee.artlibrary.library.v1.SharedSeason as ProtoSharedSeason
import io.github.mr3zee.artlibrary.library.v1.SharingSettings as ProtoSharingSettings
import io.github.mr3zee.artlibrary.library.v1.SharingSwitches as ProtoSharingSwitches

internal class SharingServiceImpl(private val libraries: Libraries, private val sharing: Sharing) : SharingService {
    override suspend fun getSharingSettings(message: GetSharingSettingsRequest): GetSharingSettingsResponse = answer {
        val stored = sharing.settings(message.accountId)
        GetSharingSettingsResponse { settings = stored.toProto() }
    }

    override suspend fun updateSharingSettings(message: UpdateSharingSettingsRequest): UpdateSharingSettingsResponse =
        answer {
            if (!message.presence.hasSwitches) invalid("The switches are missing.")
            val updated = sharing.updateSettings(message.accountId, message.switches.toCore())
            UpdateSharingSettingsResponse { settings = updated.toProto() }
        }

    override suspend fun setWingShared(message: SetWingSharedRequest): SetWingSharedResponse = answer {
        val updated = sharing.setWingShared(message.accountId, message.wing.toCore(), message.shared)
        SetWingSharedResponse { settings = updated.toProto() }
    }

    override suspend fun removeFriendsLetter(message: RemoveFriendsLetterRequest): RemoveFriendsLetterResponse = answer {
        val updated = sharing.removeFriendsLetter(message.accountId)
        RemoveFriendsLetterResponse { settings = updated.toProto() }
    }

    override suspend fun setItemHidden(message: SetItemHiddenRequest): SetItemHiddenResponse = answer {
        val changed = libraries.setHidden(message.accountId, message.itemId, message.hidden)
        SetItemHiddenResponse { change = changed.toProto() }
    }

    override suspend fun getSharedOutline(message: GetSharedOutlineRequest): GetSharedOutlineResponse = answer {
        val snapshot = sharing.sharedOutline(message.accountId, message.wing.toCoreOrNull(), message.knownKinds.toKinds())
        val visible = snapshot.content.toProto()
        GetSharedOutlineResponse {
            outline = visible
            version = ByteString(MessageDigest.getInstance("SHA-256").digest(visible.toBytes()).copyOf(VERSION_BYTES))
            sharingCounter = snapshot.sharingCounter
        }
    }

    override suspend fun getSharedItems(message: GetSharedItemsRequest): GetSharedItemsResponse = answer {
        val snapshot = sharing.sharedItems(
            message.accountId,
            message.wing.toCoreOrNull(),
            message.knownKinds.toKinds(),
            afterItem = if (message.presence.hasAfterItemId) message.afterItemId else null,
            readsOfItem = if (message.presence.hasReadsOfItem) message.readsOfItem.coerceAtLeast(0) else null,
        )
        GetSharedItemsResponse {
            sharingCounter = snapshot.sharingCounter
            val part = snapshot.content
            if (part == null) unknownItem = true else {
                continuedReads = part.continuedReads.map { it.toProto() }
                items = part.items.map { it.toProto() }
                hasMoreReads = part.hasMoreReads
            }
        }
    }

    override suspend fun getSharedItem(message: GetSharedItemRequest): GetSharedItemResponse = answer {
        val record = sharing.sharedRecord(message.accountId, message.itemId)
        GetSharedItemResponse {
            recordId = record.id.toString()
            kind = record.kind.toProto()
        }
    }

    override suspend fun getSharingCounter(message: GetSharingCounterRequest): GetSharingCounterResponse = answer {
        val counter = sharing.counter(message.accountId, message.wing.toCoreOrNull())
        GetSharingCounterResponse { sharingCounter = counter }
    }

    private companion object {
        const val VERSION_BYTES = 16
    }
}

@OptIn(ExperimentalRpcApi::class)
private fun ProtoSharedOutline.toBytes(): ByteArray =
    grpcMarshallerOf<ProtoSharedOutline>().encode(this).readByteArray()

/** Leaves out the kinds that this release doesn't know. No item has one. */
private fun List<ProtoItemKind>.toKinds(): Set<ItemKind> = mapNotNullTo(mutableSetOf()) { it.toCoreOrNull() }

private fun ProtoSharingSwitches.toCore() = SharingSwitches(
    showRatings = showRatings,
    showDates = showDates,
    showReviews = showReviews,
    showWishlist = showWishlist,
    showProgress = showProgress,
)

private fun SharingSettings.toProto() = ProtoSharingSettings {
    val settings = this@toProto
    switches = ProtoSharingSwitches {
        showRatings = settings.switches.showRatings
        showDates = settings.switches.showDates
        showReviews = settings.switches.showReviews
        showWishlist = settings.switches.showWishlist
        showProgress = settings.switches.showProgress
    }
    reviewedByOwner = settings.isReviewed
    wings = settings.wings.map { it.toProto() }
    reviewCount = settings.reviewCount
    friendsLetter = settings.hasFriendsLetter
}

private fun SharedOutline.toProto() = ProtoSharedOutline {
    val outline = this@toProto
    ownerDisplayName = outline.ownerDisplayName
    sharedWings = outline.sharedWings.map { it.toProto() }
    shelves = outline.shelves.map { shelf ->
        SharedShelf {
            id = shelf.id.toString()
            name = shelf.name
            itemCount = shelf.itemCount
        }
    }
    outline.cartItemCount?.let { cartItemCount = it }
    customStatuses = outline.customStatuses.map { it.toProto() }
    recordIds = ByteString(outline.recordIds)
    customStatusNumbers = ByteString(outline.customStatusNumbers)
    itemHashes = ByteString(outline.itemHashes)
    poses = ByteString(ByteArray(outline.poses.size) { outline.poses[it].toProto().number.toByte() })
}

private fun SharedItem.toProto() = ProtoSharedItem {
    val item = this@toProto
    id = item.id.toString()
    recordId = item.recordId.toString()
    item.status?.let { status = it.toProto() }
    item.format?.let { format = it.toProto() }
    reads = item.reads.map { it.toProto() }
    item.opinion?.let { opinion = it.toProto() }
    kind = item.kind.toProto()
    pose = item.pose.toProto()
    item.edition?.let { edition = it.toProto() }
    copies = item.copies.map { it.toProto() }
    seasons = item.seasons.map { it.toProto() }
    item.totalMinutes?.let { totalMinutes = it }
    item.standingCrop?.let { standingCrop = it.toProto() }
    item.lyingCrop?.let { lyingCrop = it.toProto() }
    item.tray?.let { tray = it }
}

private fun SharedPose.toProto(): ProtoSharedPose = when (this) {
    SharedPose.STANDING -> ProtoSharedPose.STANDING
    SharedPose.FACE_OUT -> ProtoSharedPose.FACE_OUT
    SharedPose.LYING -> ProtoSharedPose.LYING
    SharedPose.ON_ITEM_BEFORE -> ProtoSharedPose.ON_ITEM_BEFORE
}

private fun SharedSeason.toProto() = ProtoSharedSeason {
    val shared = this@toProto
    season = shared.season
    episodes = shared.episodes
    shared.opinion?.let { opinion = it.toProto() }
}

private fun SharedOpinion.toProto() = ProtoSharedOpinion {
    val opinion = this@toProto
    opinion.ratingQuarters?.let { ratingQuarters = it }
    opinion.review?.let { review = it }
}

private fun SharedRead.toProto() = ProtoSharedRead {
    val read = this@toProto
    read.date?.let { date = it }
    read.ratingQuarters?.let { ratingQuarters = it }
    read.review?.let { review = it }
    read.season?.let { season = it }
    read.venue?.let { venue = it.toProto() }
    read.extent?.let { extent = it.toProto() }
    read.minutes?.let { minutes = it }
}
