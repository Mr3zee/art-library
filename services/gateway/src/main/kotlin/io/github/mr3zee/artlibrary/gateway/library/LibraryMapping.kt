package io.github.mr3zee.artlibrary.gateway.library

import com.google.protobuf.kotlin.toInstant
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.library.CratedBook
import io.github.mr3zee.artlibrary.api.library.CrossedOutKind
import io.github.mr3zee.artlibrary.api.library.CrossedOutLine
import io.github.mr3zee.artlibrary.api.library.CustomStatus
import io.github.mr3zee.artlibrary.api.library.CutStatus
import io.github.mr3zee.artlibrary.api.library.OldShelf
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemPose
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.api.library.ItemTray
import io.github.mr3zee.artlibrary.api.library.LibraryChange
import io.github.mr3zee.artlibrary.api.library.LibraryItem
import io.github.mr3zee.artlibrary.api.library.Opinion
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.api.library.StatusRef
import io.github.mr3zee.artlibrary.api.library.Wings
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.validateIndex
import io.github.mr3zee.artlibrary.domain.validatePrivateNotes
import io.github.mr3zee.artlibrary.domain.validateReview
import io.github.mr3zee.artlibrary.gateway.badRequest
import io.github.mr3zee.artlibrary.gateway.orBadRequest
import io.github.mr3zee.artlibrary.library.v1.Crate
import io.github.mr3zee.artlibrary.library.v1.CutStatuses
import io.github.mr3zee.artlibrary.library.v1.ItemKind as ProtoItemKind
import io.github.mr3zee.artlibrary.library.v1.OldShelves
import io.github.mr3zee.artlibrary.library.v1.Item
import io.github.mr3zee.artlibrary.library.v1.ItemStatus
import io.github.mr3zee.artlibrary.library.v1.OnCart
import io.github.mr3zee.artlibrary.library.v1.OpenedWing
import io.github.mr3zee.artlibrary.library.v1.Place
import io.github.mr3zee.artlibrary.library.v1.Pose
import io.github.mr3zee.artlibrary.library.v1.FaceOut
import io.github.mr3zee.artlibrary.library.v1.NewStack
import io.github.mr3zee.artlibrary.library.v1.Standing
import io.github.mr3zee.artlibrary.library.v1.Target
import io.github.mr3zee.artlibrary.library.v1.Tray
import io.github.mr3zee.artlibrary.library.v1.Wing as ProtoWing
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import io.github.mr3zee.artlibrary.library.v1.BookFormat as ProtoBookFormat
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus as ProtoBuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.CrossedOutKind as ProtoCrossedOutKind
import io.github.mr3zee.artlibrary.library.v1.CrossedOutLine as ProtoCrossedOutLine
import io.github.mr3zee.artlibrary.library.v1.CustomStatus as ProtoCustomStatus
import io.github.mr3zee.artlibrary.library.v1.InCrate
import io.github.mr3zee.artlibrary.library.v1.LibraryChange as ProtoLibraryChange
import io.github.mr3zee.artlibrary.library.v1.Opinion as ProtoOpinion
import io.github.mr3zee.artlibrary.library.v1.Shelf as ProtoShelf

internal fun Wing.toProto(): ProtoWing = when (this) {
    Wing.BOOKS -> ProtoWing.BOOKS
    Wing.VIDEO -> ProtoWing.VIDEO
    Wing.GAMES -> ProtoWing.GAMES
}

internal fun ProtoWing.toApi(): Wing = when (this) {
    ProtoWing.BOOKS -> Wing.BOOKS
    ProtoWing.VIDEO -> Wing.VIDEO
    ProtoWing.GAMES -> Wing.GAMES
    ProtoWing.UNSPECIFIED, is ProtoWing.UNRECOGNIZED -> error("The library returned the wing $this.")
}

internal fun wings(opened: List<OpenedWing>, openable: List<ProtoWing>) = Wings(opened.map { it.wing.toApi() }, openable.map { it.toApi() })

/** The catalog has another type for the kinds of its records. */
internal fun ItemKind.toLibraryProto(): ProtoItemKind = when (this) {
    ItemKind.BOOK -> ProtoItemKind.BOOK
    ItemKind.FILM -> ProtoItemKind.FILM
    ItemKind.SERIES -> ProtoItemKind.SERIES
    ItemKind.GAME -> ProtoItemKind.GAME
}

internal fun ProtoItemKind.toApi(): ItemKind = when (this) {
    ProtoItemKind.BOOK -> ItemKind.BOOK
    ProtoItemKind.FILM -> ItemKind.FILM
    ProtoItemKind.SERIES -> ItemKind.SERIES
    ProtoItemKind.GAME -> ItemKind.GAME
    ProtoItemKind.UNSPECIFIED, is ProtoItemKind.UNRECOGNIZED -> error("The library returned an item of the kind $this.")
}

internal fun ProtoLibraryChange.toApi() = LibraryChange(
    wing = wing.toApi(),
    revision = revision,
    items = items.map { it.toApi() },
    removedItemIds = removedItemIds,
    shelves = shelves.map { it.toApi() },
    shelfOrder = if (presence.hasShelfOrder) shelfOrder.shelfIds else null,
    cart = if (presence.hasCart) cart.itemIds else null,
    cartTrays = if (presence.hasCart) cart.trays else null,
    customStatuses = if (presence.hasCustomStatuses) customStatuses.statuses.map { it.toApi() } else null,
    crate = if (presence.hasCrate) crate.toApi() else null,
    oldShelves = if (presence.hasOldShelves) oldShelves.toApi() else null,
    cutStatuses = if (presence.hasCutStatuses) cutStatuses.toApi() else null,
    deliveries = deliveries.map { it.toApi() },
    deliveryOrder = if (presence.hasDeliveryOrder) deliveryOrder.deliveryIds else null,
)

internal fun OldShelves.toApi(): List<OldShelf> = shelves.map { OldShelf(it.id, it.name, it.itemIds, it.index) }

internal fun CutStatuses.toApi(): List<CutStatus> = statuses.map { CutStatus(it.id, it.name, it.color, it.itemIds) }

internal fun Crate.toApi(): List<CratedBook> = items.map { crated ->
    CratedBook(
        item = crated.item.toApi(),
        from = if (crated.presence.hasFrom) ItemTarget(crated.from.place.toApi(), crated.from.index) else null,
    )
}

internal fun ProtoShelf.toApi() = Shelf(id, name, itemIds, handItemIds)

internal fun ProtoCustomStatus.toApi() = CustomStatus(id, name, color)

internal fun Item.toApi() = LibraryItem(
    id = id,
    kind = kind.toApi(),
    recordId = recordId,
    place = place.toApi(),
    status = if (presence.hasStatus) status.toApi() else null,
    format = if (presence.hasFormat) format.toApi() else null,
    reads = experiences.map { it.toApi() },
    addedAt = addedAt.toInstant(),
    hidden = hidden,
    opinion = if (presence.hasOpinion) opinion.toApi() else null,
    privateNotes = if (presence.hasPrivateNotes) privateNotes else null,
    crossedOut = crossedOut.map { it.toApi() },
    stackId = stackId.takeIf { presence.hasStackId },
    faceOut = faceOut,
    edition = if (presence.hasEdition) edition.toApi() else null,
    holdings = holdings.map { it.toApi() },
    seasons = seasons.map { it.toApi() },
    ownTotalMinutes = totalMinutes.takeIf { presence.hasTotalMinutes },
    coverCrops = if (presence.hasCoverCrops) coverCrops.toApi() else null,
)

private fun ProtoCrossedOutLine.toApi() = CrossedOutLine(
    id = id,
    kind = when (kind) {
        ProtoCrossedOutKind.EXPERIENCE -> CrossedOutKind.READ
        ProtoCrossedOutKind.OPINION -> CrossedOutKind.OPINION
        ProtoCrossedOutKind.NOTES -> CrossedOutKind.NOTES
        ProtoCrossedOutKind.UNSPECIFIED, is ProtoCrossedOutKind.UNRECOGNIZED -> error("The library returned a crossed-out line of the kind $kind.")
    },
    date = date.takeIf { presence.hasDate },
    ratingQuarters = ratingQuarters.takeIf { presence.hasRatingQuarters },
    text = text.takeIf { presence.hasText },
    readsAbove = experiencesAbove,
    season = season.takeIf { presence.hasSeason },
    venue = if (presence.hasVenue) venue.toApi() else null,
    extent = if (presence.hasExtent) extent.toApi() else null,
    minutes = minutes.takeIf { presence.hasMinutes },
)

internal fun ProtoOpinion.toApi() = Opinion(
    ratingQuarters = ratingQuarters.takeIf { presence.hasRatingQuarters },
    review = review.takeIf { presence.hasReview },
)

private fun Place.toApi(): ItemPlace = when (val kind = kind) {
    is Place.Kind.Cart -> ItemPlace.Cart
    is Place.Kind.ShelfId -> ItemPlace.OnShelf(kind.value)
    is Place.Kind.Crate -> ItemPlace.Crate
    null -> error("The library returned an item without a place.")
}

private fun ItemStatus.toApi(): StatusRef = when (val kind = kind) {
    is ItemStatus.Kind.BuiltIn -> StatusRef.BuiltIn(kind.value.toApi())
    is ItemStatus.Kind.CustomStatusId -> StatusRef.Custom(kind.value)
    null -> error("The library returned an item with an empty status.")
}

internal fun ProtoBuiltInStatus.toApi(): BuiltInStatus = when (this) {
    ProtoBuiltInStatus.NOT_STARTED -> BuiltInStatus.NOT_STARTED
    ProtoBuiltInStatus.IN_PROGRESS -> BuiltInStatus.IN_PROGRESS
    ProtoBuiltInStatus.FINISHED -> BuiltInStatus.FINISHED
    ProtoBuiltInStatus.POSTPONED -> BuiltInStatus.POSTPONED
    ProtoBuiltInStatus.DROPPED -> BuiltInStatus.DROPPED
    ProtoBuiltInStatus.WAITING -> BuiltInStatus.WAITING
    ProtoBuiltInStatus.ENDLESS -> BuiltInStatus.ENDLESS
    ProtoBuiltInStatus.UNSPECIFIED, is ProtoBuiltInStatus.UNRECOGNIZED -> error("The library returned the status $this.")
}

internal fun ProtoBookFormat.toApi(): BookFormat = when (this) {
    ProtoBookFormat.PAPER -> BookFormat.PAPER
    ProtoBookFormat.EBOOK -> BookFormat.EBOOK
    ProtoBookFormat.AUDIOBOOK -> BookFormat.AUDIOBOOK
    ProtoBookFormat.UNSPECIFIED, is ProtoBookFormat.UNRECOGNIZED -> error("The library returned the format $this.")
}

internal fun BuiltInStatus.toProto(): ProtoBuiltInStatus = when (this) {
    BuiltInStatus.NOT_STARTED -> ProtoBuiltInStatus.NOT_STARTED
    BuiltInStatus.IN_PROGRESS -> ProtoBuiltInStatus.IN_PROGRESS
    BuiltInStatus.FINISHED -> ProtoBuiltInStatus.FINISHED
    BuiltInStatus.POSTPONED -> ProtoBuiltInStatus.POSTPONED
    BuiltInStatus.DROPPED -> ProtoBuiltInStatus.DROPPED
    BuiltInStatus.WAITING -> ProtoBuiltInStatus.WAITING
    BuiltInStatus.ENDLESS -> ProtoBuiltInStatus.ENDLESS
}

internal fun BookFormat.toProto(): ProtoBookFormat = when (this) {
    BookFormat.PAPER -> ProtoBookFormat.PAPER
    BookFormat.EBOOK -> ProtoBookFormat.EBOOK
    BookFormat.AUDIOBOOK -> ProtoBookFormat.AUDIOBOOK
}

internal fun StatusRef.toProto(): ItemStatus {
    val protoKind = when (this) {
        is StatusRef.BuiltIn -> ItemStatus.Kind.BuiltIn(status.toProto())
        is StatusRef.Custom -> ItemStatus.Kind.CustomStatusId(statusId)
    }
    return ItemStatus { kind = protoKind }
}

/**
 * Checks the index and the pose.
 *
 * @param canBeCrate only a waiting thing of a delivery can go straight into the crate
 */
internal fun ItemTarget.toProto(canBeCrate: Boolean = false): Target {
    val validIndex = validPosition(index)
    val protoPose = pose?.toProto()
    if (protoPose != null && place !is ItemPlace.OnShelf) badRequest("Only an item on a shelf stands or lies.")
    val protoTray = tray?.toProto()
    if (protoTray != null && place != ItemPlace.Cart) badRequest("Only an item on the wishlist has a tray.", ApiErrorReason.WRONG_TRAY)
    val protoKind = when (val place = place) {
        ItemPlace.Cart -> Place.Kind.Cart(OnCart {})
        is ItemPlace.OnShelf -> Place.Kind.ShelfId(place.shelfId)
        ItemPlace.Crate -> if (canBeCrate) Place.Kind.Crate(InCrate {}) else badRequest("The crate isn't a place for this request.")
    }
    return Target {
        place = Place { kind = protoKind }
        index = validIndex
        protoPose?.let { pose = it }
        protoTray?.let { tray = it }
    }
}

private fun ItemTray.toProto(): Tray {
    val target = this
    return Tray {
        number = validPosition(target.number)
        target.opened?.let { opened = it }
        crossingItemIds = target.crossingItemIds
    }
}

private fun ItemPose.toProto() = Pose {
    kind = when (val pose = this@toProto) {
        ItemPose.Standing -> Pose.Kind.Standing(Standing {})
        ItemPose.NewStack -> Pose.Kind.NewStack(NewStack {})
        is ItemPose.StackOf -> Pose.Kind.StackOfItemId(pose.itemId)
        ItemPose.FaceOut -> Pose.Kind.FaceOut(FaceOut {})
    }
}

/** Checks only that [index] isn't negative, because the gateway doesn't have the size of the list. */
internal fun validPosition(index: Int): Int = validateIndex(index, size = Int.MAX_VALUE).orBadRequest()

/** Checks and normalizes the values. */
internal fun OpinionRequest.toProto(): ProtoOpinion {
    val validRating = ratingQuarters?.let { Rating.ofQuarters(it).orBadRequest().quarters }
    val validReview = validateReview(review).orBadRequest()
    return ProtoOpinion {
        validRating?.let { ratingQuarters = it }
        if (validReview.isNotEmpty()) review = validReview
    }
}

/** For the opinion that the user saw. The library only compares it, so a wrong value isn't an error. */
internal fun Opinion.toProto(): ProtoOpinion {
    val shown = this
    return ProtoOpinion {
        shown.ratingQuarters?.let { ratingQuarters = it }
        shown.review?.let { review = it }
    }
}

/** Checks and normalizes the text. Returns `null` when the item has no notes after the request. */
internal fun PrivateNotesRequest.toProto(): String? = validatePrivateNotes(text).orBadRequest().ifEmpty { null }
