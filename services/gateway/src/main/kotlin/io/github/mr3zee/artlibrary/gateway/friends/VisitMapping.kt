package io.github.mr3zee.artlibrary.gateway.friends

import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.friends.VisitedCover
import io.github.mr3zee.artlibrary.api.friends.VisitedEdition
import io.github.mr3zee.artlibrary.api.friends.VisitedItem
import io.github.mr3zee.artlibrary.api.friends.VisitedOpinion
import io.github.mr3zee.artlibrary.api.friends.VisitedPose
import io.github.mr3zee.artlibrary.api.friends.VisitedRead
import io.github.mr3zee.artlibrary.api.friends.VisitedRoom
import io.github.mr3zee.artlibrary.api.friends.VisitedShelf
import io.github.mr3zee.artlibrary.api.friends.VisitedSourceKey
import io.github.mr3zee.artlibrary.api.library.CoverCrop
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedBookFormat
import io.github.mr3zee.artlibrary.federation.v1.SharedBuiltInStatus
import io.github.mr3zee.artlibrary.federation.v1.SharedCover
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverCrop
import io.github.mr3zee.artlibrary.federation.v1.SharedEdition
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionKey
import io.github.mr3zee.artlibrary.federation.v1.SharedEditionSource
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedOpinion
import io.github.mr3zee.artlibrary.federation.v1.SharedPose
import io.github.mr3zee.artlibrary.federation.v1.SharedRead
import io.github.mr3zee.artlibrary.federation.v1.SharedStatus
import io.github.mr3zee.artlibrary.federation.v1.presence
import io.ktor.http.encodeURLPathPart

internal fun SharedLibraryHeader.toApi() = VisitedRoom(
    ownerDisplayName = ownerDisplayName,
    shelves = shelves.map { VisitedShelf(it.id, it.name, it.itemCount) },
    cartItemCount = if (presence.hasCart) cart.itemCount else null,
    itemCount = itemCount,
    customStatuses = customStatuses.map { CustomStatus(it.id, it.name, it.color) },
)

/** @param friendId the friend of the visitor, for the addresses of the covers */
internal fun SharedItem.toApi(friendId: String) = VisitedItem(
    id = id,
    edition = when (val record = record) {
        is SharedItem.Record.Edition -> record.value.toApi(coverUrl(friendId, itemId = id))
        null -> error("`federation` sent an item without a known kind.")
    },
    status = if (presence.hasStatus) status.toApi() else null,
    format = if (presence.hasFormat) format.toApi() else null,
    reads = reads.map { it.toApi() },
    opinion = if (presence.hasOpinion) opinion.toApi() else null,
    pose = pose.toApi(),
    standingCrop = if (presence.hasStandingCrop) standingCrop.toApi() else null,
    lyingCrop = if (presence.hasLyingCrop) lyingCrop.toApi() else null,
)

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
)

/** Returns `null` for a status of a newer instance. The room then shows no ribbon. */
private fun SharedStatus.toApi(): StatusRef? = when (val kind = kind) {
    is SharedStatus.Kind.BuiltIn -> kind.value.toApi()?.let(StatusRef::BuiltIn)
    is SharedStatus.Kind.CustomStatusId -> StatusRef.Custom(kind.value)
    null -> null
}

private fun SharedBuiltInStatus.toApi(): BuiltInStatus? = when (this) {
    SharedBuiltInStatus.UNREAD -> BuiltInStatus.NOT_STARTED
    SharedBuiltInStatus.READING -> BuiltInStatus.IN_PROGRESS
    SharedBuiltInStatus.READ -> BuiltInStatus.FINISHED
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
