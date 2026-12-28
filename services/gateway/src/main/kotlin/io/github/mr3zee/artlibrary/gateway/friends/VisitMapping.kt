package io.github.mr3zee.artlibrary.gateway.friends

import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.friends.VisitedCover
import io.github.mr3zee.artlibrary.api.friends.VisitedEdition
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedMedia
import io.github.mr3zee.artlibrary.api.friends.VisitedOpinion
import io.github.mr3zee.artlibrary.api.friends.VisitedPose
import io.github.mr3zee.artlibrary.api.friends.VisitedRead
import io.github.mr3zee.artlibrary.api.friends.VisitedRoom
import io.github.mr3zee.artlibrary.api.friends.VisitedSeason
import io.github.mr3zee.artlibrary.api.friends.VisitedShelf
import io.github.mr3zee.artlibrary.api.friends.VisitedSourceKey
import io.github.mr3zee.artlibrary.api.library.Copies
import io.github.mr3zee.artlibrary.api.library.CoverCrop
import io.github.mr3zee.artlibrary.api.library.FrontCrop
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.Holding
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.api.records.RecordDetails
import io.github.mr3zee.artlibrary.api.records.Season
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.GameStore
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.federation.v1.SharedBookFormat
import io.github.mr3zee.artlibrary.federation.v1.SharedBuiltInStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedCopy
import io.github.mr3zee.artlibrary.federation.v1.SharedCover
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverCrop
import io.github.mr3zee.artlibrary.federation.v1.SharedEdition
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionKey
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionSource
import io.github.mr3zee.artlibrary.federation.v1.SharedFilm
import io.github.mr3zee.artlibrary.federation.v1.SharedGameCopy
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedOpinion
import io.github.mr3zee.artlibrary.federation.v1.SharedPlayExtent
import io.github.mr3zee.artlibrary.federation.v1.SharedPose
import io.github.mr3zee.artlibrary.federation.v1.SharedRead
import io.github.mr3zee.artlibrary.federation.v1.SharedSeries
import io.github.mr3zee.artlibrary.federation.v1.SharedSeriesSeason
import io.github.mr3zee.artlibrary.federation.v1.SharedStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedVenue
import io.github.mr3zee.artlibrary.federation.v1.SharedVideoMedium
import io.github.mr3zee.artlibrary.federation.v1.SharedWork
import io.github.mr3zee.artlibrary.federation.v1.Wing as SharedWing
import io.github.mr3zee.artlibrary.federation.v1.presence
import io.ktor.http.encodeURLPathPart

internal fun SharedLibraryHeader.toApi() = VisitedRoom(
    ownerDisplayName = ownerDisplayName,
    wings = wings.mapNotNull { wing -> Wing.entries.find { it.toShared() == wing } },
    shelves = shelves.map { VisitedShelf(it.id, it.name, it.itemCount) },
    cartItemCount = if (presence.hasCart) cart.itemCount else null,
    itemCount = itemCount,
    customStatuses = customStatuses.map { CustomStatus(it.id, it.name, it.color) },
)

internal fun Wing.toShared(): SharedWing = when (this) {
    Wing.BOOKS -> SharedWing.BOOKS
    Wing.VIDEO -> SharedWing.VIDEO
    Wing.GAMES -> SharedWing.GAMES
}

/** @param friendId the friend of the visitor, for the addresses of the covers */
internal fun SharedItem.toApi(friendId: String) = VisitedItem(
    id = id,
    record = when (val record = record) {
        is SharedItem.Record.Edition -> record.value.toApi(coverUrl(friendId, itemId = id))
        is SharedItem.Record.Film -> record.value.toApi(coverUrl(friendId, itemId = id))
        is SharedItem.Record.Series -> record.value.toApi(coverUrl(friendId, itemId = id))
        is SharedItem.Record.Game -> record.value.work.toApi(coverUrl(friendId, itemId = id)) { RecordDetails.Game(developers = it) }
        null -> error("`federation` sent an item without a known kind.")
    },
    status = if (presence.hasStatus) status.toApi() else null,
    format = if (presence.hasFormat) format.toApi() else null,
    reads = reads.map { it.toApi() },
    opinion = if (presence.hasOpinion) opinion.toApi() else null,
    pose = pose.toApi(),
    standingCrop = if (presence.hasStandingCrop) standingCrop.toApi() else null,
    lyingCrop = if (presence.hasLyingCrop) lyingCrop.toApi() else null,
    posterCrop = if (presence.hasPosterCrop) posterCrop.toApi() else null,
    frontCrop = if (presence.hasFrontCrop) frontCrop.run { FrontCrop(middleX, middleY, size) } else null,
    tray = if (presence.hasTray) tray else null,
    copies = Copies(if (presence.hasMainCopy) mainCopy.toApi() else null, copies.map { it.toApi() }),
    seasons = seasons.map { VisitedSeason(it.season, it.episodes, if (it.presence.hasOpinion) it.opinion.toApi() else null) },
    ownTotalMinutes = totalMinutes.takeIf { presence.hasTotalMinutes },
)

// `federation` checked each value, so an unknown one here is an error of this instance.

private fun SharedCopy.toApi(): Holding = when (val kind = kind) {
    is SharedCopy.Kind.Video -> Holding.Video(kind.value.toApi())
    is SharedCopy.Kind.Game -> Holding.Game(kind.value.toApi())
    null -> error("`federation` sent an empty copy.")
}

private fun SharedGameCopy.toApi() = GameCopy(
    GameEdition(
        GamePlatform.valueOf(platform),
        GameCase.valueOf(caseFamily),
        if (presence.hasOwnPlatform) OwnPlatform(ownPlatform.name, ownPlatform.code) else null,
    ),
    if (presence.hasStore) GameStore.valueOf(store) else null,
)

private fun SharedVideoMedium.toApi(): VideoMedium = when (this) {
    SharedVideoMedium.VHS -> VideoMedium.VHS
    SharedVideoMedium.DVD -> VideoMedium.DVD
    SharedVideoMedium.BLU_RAY -> VideoMedium.BLU_RAY
    SharedVideoMedium.UHD_BLU_RAY -> VideoMedium.UHD_BLU_RAY
    SharedVideoMedium.DIGITAL -> VideoMedium.DIGITAL
    SharedVideoMedium.UNSPECIFIED, is SharedVideoMedium.UNRECOGNIZED -> error("`federation` sent the medium $this.")
}

private fun SharedPose.toApi(): VisitedPose = when (this) {
    SharedPose.FACE_OUT -> VisitedPose.FACE_OUT
    SharedPose.LYING -> VisitedPose.LYING
    SharedPose.ON_ITEM_BEFORE -> VisitedPose.ON_ITEM_BEFORE
    SharedPose.STANDING, SharedPose.UNSPECIFIED, is SharedPose.UNRECOGNIZED -> VisitedPose.STANDING
}

private fun SharedCoverCrop.toApi() = CoverCrop(left, top, height)

private fun SharedOpinion.toApi() = VisitedOpinion(
    ratingQuarters = ratingQuarters.takeIf { presence.hasRatingQuarters },
    review = review.takeIf { presence.hasReview },
)

/** The address checks the friendship in each request. The cover in the own catalog has another address, and no check. */
private fun coverUrl(friendId: String, itemId: String): String =
    "/api/v1/friends/${friendId.encodeURLPathPart()}/items/${itemId.encodeURLPathPart()}/cover"

internal fun SharedRead.toApi() = VisitedRead(
    date = date.takeIf { presence.hasDate },
    ratingQuarters = ratingQuarters.takeIf { presence.hasRatingQuarters },
    review = review.takeIf { presence.hasReview },
    season = season.takeIf { presence.hasSeason },
    venue = if (presence.hasVenue) venue.toApi() else null,
    extent = if (presence.hasExtent) extent.toApi() else null,
    minutes = minutes.takeIf { presence.hasMinutes },
)

private fun SharedVenue.toApi(): Venue = when (this) {
    SharedVenue.CINEMA -> Venue.CINEMA
    SharedVenue.HOME -> Venue.HOME
    SharedVenue.ELSEWHERE -> Venue.ELSEWHERE
    SharedVenue.UNSPECIFIED, is SharedVenue.UNRECOGNIZED -> error("`federation` sent the venue $this.")
}

private fun SharedPlayExtent.toApi(): PlayExtent = when (this) {
    SharedPlayExtent.STORY -> PlayExtent.STORY
    SharedPlayExtent.EVERYTHING -> PlayExtent.EVERYTHING
    SharedPlayExtent.UNSPECIFIED, is SharedPlayExtent.UNRECOGNIZED -> error("`federation` sent the extent $this.")
}

/** Returns `null` for a status of a newer instance. The room then shows no ribbon. */
private fun SharedStatus.toApi(): StatusRef? = when (val kind = kind) {
    is SharedStatus.Kind.BuiltIn -> kind.value.toApi()?.let(StatusRef::BuiltIn)
    is SharedStatus.Kind.CustomStatusId -> StatusRef.Custom(kind.value)
    null -> null
}

private fun SharedBuiltInStatus.toApi(): BuiltInStatus? = when (this) {
    SharedBuiltInStatus.NOT_STARTED -> BuiltInStatus.NOT_STARTED
    SharedBuiltInStatus.IN_PROGRESS -> BuiltInStatus.IN_PROGRESS
    SharedBuiltInStatus.FINISHED -> BuiltInStatus.FINISHED
    SharedBuiltInStatus.POSTPONED -> BuiltInStatus.POSTPONED
    SharedBuiltInStatus.DROPPED -> BuiltInStatus.DROPPED
    SharedBuiltInStatus.WAITING -> BuiltInStatus.WAITING
    SharedBuiltInStatus.ENDLESS -> BuiltInStatus.ENDLESS
    SharedBuiltInStatus.UNSPECIFIED, is SharedBuiltInStatus.UNRECOGNIZED -> null
}

private fun SharedBookFormat.toApi(): BookFormat? = when (this) {
    SharedBookFormat.PAPER -> BookFormat.PAPER
    SharedBookFormat.EBOOK -> BookFormat.EBOOK
    SharedBookFormat.AUDIOBOOK -> BookFormat.AUDIOBOOK
    SharedBookFormat.UNSPECIFIED, is SharedBookFormat.UNRECOGNIZED -> null
}

private fun SharedEdition.toApi(coverUrl: String) = VisitedEdition(
    title = title,
    subtitle = subtitle.takeIf { presence.hasSubtitle },
    authors = authors,
    publisher = publisher.takeIf { presence.hasPublisher },
    publishDate = publishDate.takeIf { presence.hasPublishDate },
    pageCount = pageCount.takeIf { presence.hasPageCount },
    language = language.takeIf { presence.hasLanguage },
    heightMm = heightMm.takeIf { presence.hasHeightMm },
    widthMm = widthMm.takeIf { presence.hasWidthMm },
    thicknessMm = thicknessMm.takeIf { presence.hasThicknessMm },
    isbn13 = isbn13.takeIf { presence.hasIsbn13 },
    cover = if (presence.hasCover) cover.toApi(coverUrl) else null,
    sourceKey = if (presence.hasSourceKey) sourceKey.toApi() else null,
)

private fun SharedFilm.toApi(coverUrl: String) =
    work.toApi(coverUrl) { directors -> RecordDetails.Film(directors, runtimeMinutes.takeIf { presence.hasRuntimeMinutes }) }

private fun SharedSeries.toApi(coverUrl: String) = work.toApi(coverUrl) { creators -> RecordDetails.Series(creators, seasons.map { it.toApi() }) }

private fun SharedSeriesSeason.toApi() = Season(
    number = number,
    name = name.takeIf { presence.hasName },
    episodes = episodes.takeIf { presence.hasEpisodes },
    year = year.takeIf { presence.hasYear },
)

private fun SharedWork.toApi(coverUrl: String, details: (people: List<String>) -> RecordDetails) = VisitedMedia(
    title = title,
    year = year.takeIf { presence.hasYear },
    cover = if (presence.hasCover) cover.toApi(coverUrl) else null,
    details = details(people),
)

private fun SharedCover.toApi(url: String) = VisitedCover(
    width = width,
    height = height,
    dominantColors = dominantColors,
    smallUrl = "$url?size=small",
    mediumUrl = "$url?size=medium",
    largeUrl = url,
)

/** Returns `null` for a source that this instance doesn't know. The edition is then one without a key. */
private fun SharedEditionKey.toApi(): VisitedSourceKey? = when (source) {
    SharedEditionSource.OPEN_LIBRARY -> VisitedSourceKey(BookSource.OPEN_LIBRARY, key)
    SharedEditionSource.GOOGLE_BOOKS -> VisitedSourceKey(BookSource.GOOGLE_BOOKS, key)
    SharedEditionSource.UNSPECIFIED, is SharedEditionSource.UNRECOGNIZED -> null
}
