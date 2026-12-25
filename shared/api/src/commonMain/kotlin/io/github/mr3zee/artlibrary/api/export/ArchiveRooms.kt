package io.github.mr3zee.artlibrary.api.export

import io.github.mr3zee.artlibrary.api.library.CoverCrop
import io.github.mr3zee.artlibrary.api.library.CratedBook
import io.github.mr3zee.artlibrary.api.library.CrossedOutKind
import io.github.mr3zee.artlibrary.api.library.CrossedOutLine
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.Holding
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.SeasonProgress
import io.github.mr3zee.artlibrary.api.library.StatusRef

internal fun Library.toArchive(records: List<ArchiveRecord>) = ArchiveRoom(
    wing = wing,
    shelves = shelves.map { ArchiveShelf(it.id, it.name, it.itemIds, it.handOrder) },
    wishlist = cart,
    crate = crate.map { it.toArchive() },
    ownStatuses = customStatuses.map { ArchiveStatus(it.id, it.name, it.color) },
    oldShelves = oldShelves.map { ArchiveOldShelf(it.id, it.name, it.itemIds, it.index) },
    cutStatuses = cutStatuses.map { ArchiveCutStatus(it.id, it.name, it.color, it.itemIds) },
    items = allItems.map { it.toArchive() },
    records = records,
)

/** Also the ones in the crate. */
internal val Library.allItems: List<LibraryItem> get() = items + crate.map { it.item }

private fun CratedBook.toArchive(): ArchiveCrated {
    val old = from
    return ArchiveCrated(
        item = item.id,
        fromWishlist = old?.place == ItemPlace.Cart,
        fromShelf = (old?.place as? ItemPlace.OnShelf)?.shelfId,
        fromIndex = old?.index,
    )
}

private fun LibraryItem.toArchive() = ArchiveItem(
    id = id,
    kind = kind,
    record = recordId,
    addedAt = addedAt,
    hiddenFromFriends = hidden,
    status = (status as? StatusRef.BuiltIn)?.status,
    ownStatus = (status as? StatusRef.Custom)?.statusId,
    format = format,
    history = reads.map { it.toArchive() },
    notFinished = opinion?.toArchive(),
    privateNotes = privateNotes,
    crossedOut = crossedOut.map { it.toArchive() },
    stack = stackId,
    faceOut = faceOut,
    copyOnShelf = edition?.toArchive(),
    copies = holdings.map { it.toArchive() },
    seasons = seasons.map { it.toArchive() },
    totalMinutes = ownTotalMinutes,
    standingCrop = standingCrop?.toArchive(),
    lyingCrop = lyingCrop?.toArchive(),
)

private fun Experience.toArchive() = ArchiveExperience(date, ratingQuarters, review, season, venue, extent, minutes)

private fun Opinion.toArchive() = ArchiveOpinion(ratingQuarters, review)

private fun CrossedOutLine.toArchive() = ArchiveCrossedOut(
    kind = when (kind) {
        CrossedOutKind.READ -> ArchiveLineKind.HISTORY
        CrossedOutKind.OPINION -> ArchiveLineKind.NOT_FINISHED
        CrossedOutKind.NOTES -> ArchiveLineKind.PRIVATE_NOTES
    },
    date = date,
    ratingQuarters = ratingQuarters,
    text = text,
    season = season,
    venue = venue,
    extent = extent,
    minutes = minutes,
    linesAbove = readsAbove,
)

private fun Holding.toArchive(): ArchiveCopy = when (this) {
    is Holding.Video -> ArchiveCopy(medium = medium)
    is Holding.Game -> copy.toArchive()
}

private fun SeasonProgress.toArchive() = ArchiveSeasonProgress(season, episodes, opinion?.toArchive(), privateNotes)

private fun CoverCrop.toArchive() = ArchiveCrop(left, top, height)
