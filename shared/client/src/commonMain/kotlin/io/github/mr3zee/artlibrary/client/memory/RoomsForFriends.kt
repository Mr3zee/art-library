package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.friends.VisitedCover
import io.github.mr3zee.artlibrary.api.friends.VisitedEdition
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedLibrary
import io.github.mr3zee.artlibrary.api.friends.VisitedMedia
import io.github.mr3zee.artlibrary.api.friends.VisitedOpinion
import io.github.mr3zee.artlibrary.api.friends.VisitedPose
import io.github.mr3zee.artlibrary.api.friends.VisitedRead
import io.github.mr3zee.artlibrary.api.friends.VisitedRecord
import io.github.mr3zee.artlibrary.api.friends.VisitedSeason
import io.github.mr3zee.artlibrary.api.friends.VisitedSourceKey
import io.github.mr3zee.artlibrary.api.library.Copies
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.SeasonProgress
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.cropsOf
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.client.library.trays
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing

/** The rooms that a user shows to friends, in the order of the user. */
internal class RoomsForFriends(private val ownerDisplayName: String, private val rooms: List<VisitedLibrary>) {
    /** Without the rooms that the instance of the visitor doesn't have. */
    fun only(wings: Set<Wing>) = RoomsForFriends(ownerDisplayName, rooms.filter { it.wing in wings })

    /** Each room that isn't there is the same empty one. Nothing tells why it isn't there. */
    fun room(wing: Wing): VisitedLibrary {
        val room = rooms.find { it.wing == wing } ?: VisitedLibrary(ownerDisplayName, wing, wings = emptyList(), shelves = emptyList(), items = emptyList())
        return room.copy(ownerDisplayName = ownerDisplayName, wings = rooms.map { it.wing })
    }
}

/** Returns the rooms of [owner] as each friend sees them. "Hidden data" in `docs/federation.md` has the rules. */
internal fun MemoryState.roomsForFriends(owner: MemoryAccount, friends: MemoryFriends): RoomsForFriends {
    val switches = friends.switches[owner.account.id] ?: SharingSwitches.DEFAULT
    // Until the owner confirmed "What friends see", friends see no room. After it, they see each shared one.
    val shown = if (friends.isReviewed(owner.account.id)) owner.wings.filter { it.isShared } else emptyList()
    return RoomsForFriends(owner.account.displayName, shown.map { it.library.visible(owner.account.displayName, switches, ::visitedRecord) })
}

/** @property cover the friend never gets its key */
internal class RecordForFriend(val shown: VisitedRecord, val cover: RecordCover?)

/** Returns `null` for an item without a record in the catalog. */
internal fun MemoryState.visitedRecord(item: LibraryItem): RecordForFriend? =
    if (item.kind == ItemKind.BOOK) editions[item.recordId]?.edition?.let { RecordForFriend(it.toVisited(), it.cover) }
    else records[item.recordId]?.let { RecordForFriend(it.toVisited(), it.cover) }

/** An item without a record in the catalog is absent everywhere, as a hidden item. */
internal fun Library.visible(ownerName: String, switches: SharingSwitches, record: (LibraryItem) -> RecordForFriend?): VisitedLibrary {
    val trays = trays.orEmpty()
    val visibleItems = items.filter { !it.hidden }.mapNotNull { item -> record(item)?.let { item.id to item.toVisited(it, switches).copy(tray = trays[item.id]) } }.toMap()
    val visibleShelves = shelves.map { shelf -> shelf.copy(itemIds = shelf.itemIds.filter(visibleItems::containsKey)) }
    val visibleCart = if (switches.showWishlist) cart.filter(visibleItems::containsKey) else null
    // The order of the visible lists. The order of the stored items can show that the owner moved a hidden item.
    val shown = (visibleShelves.map { it.itemIds } + listOf(visibleCart.orEmpty())).flatMap { ids ->
        val list = ids.map(::item)
        ids.zip(list.poses()) { id, pose -> visibleItems.getValue(id).copy(pose = pose) }
    }
    val usedStatuses = shown.mapNotNull { (it.status as? StatusRef.Custom)?.statusId }.toSet()
    return VisitedLibrary(ownerName, wing, wings = listOf(wing), visibleShelves, visibleCart, shown, customStatuses.filter { it.id in usedStatuses })
}

/** The poses of the visible items of one list. A friend gets no ID of a stack. */
private fun List<LibraryItem>.poses(): List<VisitedPose> = mapIndexed { index, item ->
    when {
        item.faceOut -> VisitedPose.FACE_OUT
        item.stackId == null -> VisitedPose.STANDING
        item.stackId == getOrNull(index - 1)?.stackId -> VisitedPose.ON_ITEM_BEFORE
        else -> VisitedPose.LYING
    }
}

/** The switch of each fact is the one of `VisibleFacts` in the `library` service. */
private fun LibraryItem.toVisited(record: RecordForFriend, switches: SharingSwitches) = VisitedItem(
    id = id,
    record = record.shown,
    status = status,
    format = format,
    reads = reads.map { it.toVisited(switches) },
    opinion = opinion?.toVisited(switches),
    standingCrop = cropsOf(record.cover)?.standing,
    lyingCrop = cropsOf(record.cover)?.lying,
    posterCrop = cropsOf(record.cover)?.poster,
    frontCrop = cropsOf(record.cover)?.front,
    copies = Copies(edition, holdings),
    seasons = if (switches.showProgress) seasons.mapNotNull { it.toVisited(switches) } else emptyList(),
    ownTotalMinutes = ownTotalMinutes.takeIf { switches.showProgress },
)

private fun Experience.toVisited(switches: SharingSwitches) = VisitedRead(
    date = date.takeIf { switches.showDates },
    ratingQuarters = ratingQuarters.takeIf { switches.showRatings },
    review = review.takeIf { switches.showReviews },
    season = season,
    venue = venue.takeIf { switches.showDates },
    extent = extent.takeIf { switches.showProgress },
    minutes = minutes.takeIf { switches.showProgress },
)

/** Without a visible value, nothing shows that the opinion exists. */
private fun Opinion.toVisited(switches: SharingSwitches): VisitedOpinion? =
    VisitedOpinion(ratingQuarters.takeIf { switches.showRatings }, review.takeIf { switches.showReviews }).takeIf { it != VisitedOpinion() }

/** Without a visible value, nothing shows that the owner started the season. */
private fun SeasonProgress.toVisited(switches: SharingSwitches): VisitedSeason? =
    VisitedSeason(season, episodes, opinion?.toVisited(switches)).takeIf { it != VisitedSeason(season) }

internal fun BookEdition.toVisited() = VisitedEdition(
    title = title,
    subtitle = subtitle,
    authors = authors,
    publisher = publisher,
    publishDate = publishDate,
    pageCount = pageCount,
    language = language,
    heightMm = heightMm,
    widthMm = widthMm,
    thicknessMm = thicknessMm,
    isbn13 = isbn13,
    cover = cover?.toVisited(),
    sourceKey = if (source == BookSource.MANUAL) null else VisitedSourceKey(source, sourceKey),
)

/** A friend gets the facts that the room draws. The original title, the publishers, and the editions of a game aren't among them. */
private fun StoredRecord.toVisited() = VisitedMedia(
    title = data.title,
    year = data.year,
    cover = cover?.toVisited(),
    details = when (val details = toApi().details) {
        is RecordDetails.Film, is RecordDetails.Series -> details
        is RecordDetails.Game -> RecordDetails.Game(developers = details.developers)
    },
)

/** There is no server, so the addresses are the ones of the image. The gateway has a route for each friend. */
private fun RecordCover.toVisited() = VisitedCover(width, height, dominantColors, smallUrl, mediumUrl, largeUrl = coverUrl)
