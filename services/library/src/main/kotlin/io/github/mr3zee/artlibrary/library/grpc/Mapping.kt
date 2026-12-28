package io.github.mr3zee.artlibrary.library.grpc

import com.google.protobuf.kotlin.Timestamp
import com.google.protobuf.kotlin.invoke
import io.github.mr3zee.artlibrary.common.asRefusal
import io.github.mr3zee.artlibrary.domain.BookFormat
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.Copies
import io.github.mr3zee.artlibrary.domain.CoverCrop
import io.github.mr3zee.artlibrary.domain.CoverCrops
import io.github.mr3zee.artlibrary.domain.FrontCrop
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GameCopy
import io.github.mr3zee.artlibrary.domain.GameEdition
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.GameStore
import io.github.mr3zee.artlibrary.domain.Holding
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.ItemStatus
import io.github.mr3zee.artlibrary.domain.OwnPlatform
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.library.ErrorKind
import io.github.mr3zee.artlibrary.library.RequestException
import io.github.mr3zee.artlibrary.library.account.Account
import io.github.mr3zee.artlibrary.library.account.AccountRole
import io.github.mr3zee.artlibrary.library.account.RegistrationMode
import io.github.mr3zee.artlibrary.library.collection.CrossedOutKind
import io.github.mr3zee.artlibrary.library.collection.CrossedOutLine
import io.github.mr3zee.artlibrary.library.collection.CustomStatus
import io.github.mr3zee.artlibrary.library.collection.CutStatus
import io.github.mr3zee.artlibrary.library.collection.Delivery
import io.github.mr3zee.artlibrary.library.collection.DeliveryLine
import io.github.mr3zee.artlibrary.library.collection.DeliveryLineState
import io.github.mr3zee.artlibrary.library.collection.Item
import io.github.mr3zee.artlibrary.library.collection.LibraryChange
import io.github.mr3zee.artlibrary.library.collection.OldShelf
import io.github.mr3zee.artlibrary.library.collection.Opinion
import io.github.mr3zee.artlibrary.library.collection.OpinionValues
import io.github.mr3zee.artlibrary.library.collection.Place
import io.github.mr3zee.artlibrary.library.collection.Pose
import io.github.mr3zee.artlibrary.library.collection.Experience
import io.github.mr3zee.artlibrary.library.collection.ExperienceValues
import io.github.mr3zee.artlibrary.library.collection.LineChange
import io.github.mr3zee.artlibrary.library.collection.LineOutcome
import io.github.mr3zee.artlibrary.library.collection.SeasonProgress
import io.github.mr3zee.artlibrary.library.collection.Shelf
import io.github.mr3zee.artlibrary.library.collection.Target
import io.github.mr3zee.artlibrary.library.collection.TargetPlace
import io.github.mr3zee.artlibrary.library.collection.TargetTray
import io.github.mr3zee.artlibrary.library.collection.WingState
import io.github.mr3zee.artlibrary.library.invalid
import io.github.mr3zee.artlibrary.library.v1.Account as ProtoAccount
import io.github.mr3zee.artlibrary.library.v1.AccountRole as ProtoAccountRole
import io.github.mr3zee.artlibrary.library.v1.AccountState
import io.github.mr3zee.artlibrary.library.v1.BookFormat as ProtoBookFormat
import io.github.mr3zee.artlibrary.library.v1.BuiltInStatus as ProtoBuiltInStatus
import io.github.mr3zee.artlibrary.library.v1.Cart
import io.github.mr3zee.artlibrary.library.v1.Copies as ProtoCopies
import io.github.mr3zee.artlibrary.library.v1.CoverCrop as ProtoCoverCrop
import io.github.mr3zee.artlibrary.library.v1.CoverCrops as ProtoCoverCrops
import io.github.mr3zee.artlibrary.library.v1.FrontCrop as ProtoFrontCrop
import io.github.mr3zee.artlibrary.library.v1.Crate
import io.github.mr3zee.artlibrary.library.v1.CratedItem
import io.github.mr3zee.artlibrary.library.v1.CrossedOutKind as ProtoCrossedOutKind
import io.github.mr3zee.artlibrary.library.v1.CrossedOutLine as ProtoCrossedOutLine
import io.github.mr3zee.artlibrary.library.v1.CustomStatus as ProtoCustomStatus
import io.github.mr3zee.artlibrary.library.v1.CustomStatuses
import io.github.mr3zee.artlibrary.library.v1.CutStatus as ProtoCutStatus
import io.github.mr3zee.artlibrary.library.v1.CutStatuses
import io.github.mr3zee.artlibrary.library.v1.Delivery as ProtoDelivery
import io.github.mr3zee.artlibrary.library.v1.DeliveryLine as ProtoDeliveryLine
import io.github.mr3zee.artlibrary.library.v1.DeliveryLineChange
import io.github.mr3zee.artlibrary.library.v1.DeliveryLineResult
import io.github.mr3zee.artlibrary.library.v1.DeliveryLineState as ProtoDeliveryLineState
import io.github.mr3zee.artlibrary.library.v1.DeliveryOrder
import io.github.mr3zee.artlibrary.library.v1.GameCopy as ProtoGameCopy
import io.github.mr3zee.artlibrary.library.v1.Holding as ProtoHolding
import io.github.mr3zee.artlibrary.library.v1.InCrate
import io.github.mr3zee.artlibrary.library.v1.Item as ProtoItem
import io.github.mr3zee.artlibrary.library.v1.ItemKind as ProtoItemKind
import io.github.mr3zee.artlibrary.library.v1.ItemStatus as ProtoItemStatus
import io.github.mr3zee.artlibrary.library.v1.LibraryChange as ProtoLibraryChange
import io.github.mr3zee.artlibrary.library.v1.OldShelf as ProtoOldShelf
import io.github.mr3zee.artlibrary.library.v1.OldShelves
import io.github.mr3zee.artlibrary.library.v1.OnCart
import io.github.mr3zee.artlibrary.library.v1.OpenedWing
import io.github.mr3zee.artlibrary.library.v1.Opinion as ProtoOpinion
import io.github.mr3zee.artlibrary.library.v1.OwnPlatform as ProtoOwnPlatform
import io.github.mr3zee.artlibrary.library.v1.Place as ProtoPlace
import io.github.mr3zee.artlibrary.library.v1.PlayExtent as ProtoPlayExtent
import io.github.mr3zee.artlibrary.library.v1.Pose as ProtoPose
import io.github.mr3zee.artlibrary.library.v1.Experience as ProtoExperience
import io.github.mr3zee.artlibrary.library.v1.ExperienceContent
import io.github.mr3zee.artlibrary.library.v1.RegistrationMode as ProtoRegistrationMode
import io.github.mr3zee.artlibrary.library.v1.SeasonProgress as ProtoSeasonProgress
import io.github.mr3zee.artlibrary.library.v1.Shelf as ProtoShelf
import io.github.mr3zee.artlibrary.library.v1.ShelfOrder
import io.github.mr3zee.artlibrary.library.v1.Target as ProtoTarget
import io.github.mr3zee.artlibrary.library.v1.Tray as ProtoTray
import io.github.mr3zee.artlibrary.library.v1.Venue as ProtoVenue
import io.github.mr3zee.artlibrary.library.v1.VideoMedium as ProtoVideoMedium
import io.github.mr3zee.artlibrary.library.v1.Wing as ProtoWing
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import kotlin.time.Instant
import kotlin.uuid.Uuid
import kotlinx.rpc.grpc.GrpcStatusCode

/** Runs one call. A [RequestException] becomes its gRPC status, with its refusal. */
internal suspend fun <T> answer(call: suspend () -> T): T = try {
    call()
} catch (e: RequestException) {
    throw e.kind.toStatusCode().asRefusal(e.message, e.refusal)
}

private fun ErrorKind.toStatusCode(): GrpcStatusCode = when (this) {
    ErrorKind.INVALID_VALUE -> GrpcStatusCode.INVALID_ARGUMENT
    ErrorKind.UNAUTHENTICATED -> GrpcStatusCode.UNAUTHENTICATED
    ErrorKind.FORBIDDEN -> GrpcStatusCode.PERMISSION_DENIED
    ErrorKind.NOT_FOUND -> GrpcStatusCode.NOT_FOUND
    ErrorKind.ALREADY_EXISTS -> GrpcStatusCode.ALREADY_EXISTS
    ErrorKind.WRONG_STATE -> GrpcStatusCode.FAILED_PRECONDITION
    ErrorKind.CHANGED_ELSEWHERE -> GrpcStatusCode.ABORTED
    ErrorKind.LIMIT_REACHED -> GrpcStatusCode.RESOURCE_EXHAUSTED
}

// Requests. A message without a required part is INVALID_ARGUMENT.

/** @param canBeCrate only a line of a delivery can go into the crate with a target */
internal fun ProtoTarget.toCore(canBeCrate: Boolean = false) = Target(
    place = when (val kind = place.kind) {
        is ProtoPlace.Kind.Cart -> TargetPlace.Cart
        is ProtoPlace.Kind.ShelfId -> TargetPlace.OnShelf(kind.value)
        is ProtoPlace.Kind.Crate -> if (canBeCrate) TargetPlace.Crate else invalid("The crate isn't a target. PutInCrate puts an item into it.")
        null -> invalid("The target has no place.")
    },
    index = index,
    pose = if (presence.hasPose) pose.toCore() else null,
    tray = if (presence.hasTray) tray.toCore() else null,
)

private fun ProtoTray.toCore() = TargetTray(number, if (presence.hasOpened) opened else null, crossingItemIds)

private fun ProtoPose.toCore(): Pose = when (val kind = kind) {
    is ProtoPose.Kind.Standing -> Pose.Standing
    is ProtoPose.Kind.NewStack -> Pose.NewStack
    is ProtoPose.Kind.StackOfItemId -> Pose.InStackOf(kind.value)
    is ProtoPose.Kind.FaceOut -> Pose.FaceOut
    null -> invalid("The pose is empty.")
}

internal fun DeliveryLineChange.toCore(): LineChange = when (val kind = kind) {
    is DeliveryLineChange.Kind.CorrectedText -> LineChange.Correction(lineId, kind.value)
    is DeliveryLineChange.Kind.Result -> LineChange.Result(lineId, kind.value.text, kind.value.toOutcome())
    null -> invalid("The change of the line is empty.")
}

private fun DeliveryLineResult.toOutcome(): LineOutcome = when (val outcome = outcome) {
    is DeliveryLineResult.Outcome.Found -> LineOutcome.Found(outcome.value.kind.toCore(), outcome.value.recordId)
    is DeliveryLineResult.Outcome.NotFound -> LineOutcome.NotFound
    is DeliveryLineResult.Outcome.NotAvailable -> LineOutcome.NotAvailable
    null -> invalid("The result has no outcome.")
}

internal fun ProtoWing.toCore(): Wing = toCoreOrNull() ?: invalid("The wing is unknown.")

internal fun ProtoWing.toCoreOrNull(): Wing? = when (this) {
    ProtoWing.BOOKS -> Wing.BOOKS
    ProtoWing.VIDEO -> Wing.VIDEO
    ProtoWing.GAMES -> Wing.GAMES
    ProtoWing.UNSPECIFIED, is ProtoWing.UNRECOGNIZED -> null
}

internal fun ProtoItemKind.toCore(): ItemKind = toCoreOrNull() ?: invalid("The kind is unknown.")

internal fun ProtoItemKind.toCoreOrNull(): ItemKind? = when (this) {
    ProtoItemKind.BOOK -> ItemKind.BOOK
    ProtoItemKind.FILM -> ItemKind.FILM
    ProtoItemKind.SERIES -> ItemKind.SERIES
    ProtoItemKind.GAME -> ItemKind.GAME
    ProtoItemKind.UNSPECIFIED, is ProtoItemKind.UNRECOGNIZED -> null
}

internal fun ProtoItemStatus.toCore(): ItemStatus = when (val kind = kind) {
    is ProtoItemStatus.Kind.BuiltIn -> ItemStatus.BuiltIn(kind.value.toCore())
    is ProtoItemStatus.Kind.CustomStatusId -> ItemStatus.Custom(kind.value)
    null -> invalid("The status is missing.")
}

internal fun ProtoBuiltInStatus.toCore(): BuiltInStatus = when (this) {
    ProtoBuiltInStatus.NOT_STARTED -> BuiltInStatus.NOT_STARTED
    ProtoBuiltInStatus.IN_PROGRESS -> BuiltInStatus.IN_PROGRESS
    ProtoBuiltInStatus.FINISHED -> BuiltInStatus.FINISHED
    ProtoBuiltInStatus.POSTPONED -> BuiltInStatus.POSTPONED
    ProtoBuiltInStatus.DROPPED -> BuiltInStatus.DROPPED
    ProtoBuiltInStatus.WAITING -> BuiltInStatus.WAITING
    ProtoBuiltInStatus.ENDLESS -> BuiltInStatus.ENDLESS
    ProtoBuiltInStatus.UNSPECIFIED, is ProtoBuiltInStatus.UNRECOGNIZED -> invalid("The status is unknown.")
}

internal fun ProtoBookFormat.toCore(): BookFormat = when (this) {
    ProtoBookFormat.PAPER -> BookFormat.PAPER
    ProtoBookFormat.EBOOK -> BookFormat.EBOOK
    ProtoBookFormat.AUDIOBOOK -> BookFormat.AUDIOBOOK
    ProtoBookFormat.UNSPECIFIED, is ProtoBookFormat.UNRECOGNIZED -> invalid("The format is unknown.")
}

internal fun ExperienceContent.toCore() = ExperienceValues(
    date = if (presence.hasDate) date else null,
    ratingQuarters = if (presence.hasRatingQuarters) ratingQuarters else null,
    review = if (presence.hasReview) review else null,
    venue = if (presence.hasVenue) venue.toCore() else null,
    extent = if (presence.hasExtent) extent.toCore() else null,
    minutes = if (presence.hasMinutes) minutes else null,
)

private fun ProtoVenue.toCore(): Venue = when (this) {
    ProtoVenue.CINEMA -> Venue.CINEMA
    ProtoVenue.HOME -> Venue.HOME
    ProtoVenue.ELSEWHERE -> Venue.ELSEWHERE
    ProtoVenue.UNSPECIFIED, is ProtoVenue.UNRECOGNIZED -> invalid("The venue is unknown.")
}

private fun ProtoPlayExtent.toCore(): PlayExtent = when (this) {
    ProtoPlayExtent.STORY -> PlayExtent.STORY
    ProtoPlayExtent.EVERYTHING -> PlayExtent.EVERYTHING
    ProtoPlayExtent.UNSPECIFIED, is ProtoPlayExtent.UNRECOGNIZED -> invalid("The extent is unknown.")
}

internal fun ProtoCopies.toCore() = Copies(
    edition = if (presence.hasEdition) edition.toCore() else null,
    holdings = holdings.map { it.toCore() },
)

private fun ProtoHolding.toCore(): Holding = when (val kind = kind) {
    is ProtoHolding.Kind.Video -> Holding.Video(kind.value.toCore())
    is ProtoHolding.Kind.Game -> Holding.Game(kind.value.toCore())
    null -> invalid("The copy is empty.")
}

private fun ProtoVideoMedium.toCore(): VideoMedium = when (this) {
    ProtoVideoMedium.VHS -> VideoMedium.VHS
    ProtoVideoMedium.DVD -> VideoMedium.DVD
    ProtoVideoMedium.BLU_RAY -> VideoMedium.BLU_RAY
    ProtoVideoMedium.UHD_BLU_RAY -> VideoMedium.UHD_BLU_RAY
    ProtoVideoMedium.DIGITAL -> VideoMedium.DIGITAL
    ProtoVideoMedium.UNSPECIFIED, is ProtoVideoMedium.UNRECOGNIZED -> invalid("The medium is unknown.")
}

internal fun ProtoGameCopy.toCore() = GameCopy(
    edition = GameEdition(
        platform = GamePlatform.entries.named(platform) ?: invalid("The platform is unknown."),
        case = GameCase.entries.named(caseFamily) ?: invalid("The case is unknown."),
        ownPlatform = if (presence.hasOwnPlatform) OwnPlatform(ownPlatform.name, ownPlatform.code) else null,
    ),
    store = if (presence.hasStore) GameStore.entries.named(store) ?: invalid("The store is unknown.") else null,
)

private fun <T : Enum<T>> List<T>.named(name: String): T? = find { it.name == name }

internal fun ProtoCoverCrops.toCore() = CoverCrops(
    coverKey,
    standing = if (presence.hasStanding) standing.toCore() else null,
    lying = if (presence.hasLying) lying.toCore() else null,
    poster = if (presence.hasPoster) poster.toCore() else null,
    front = if (presence.hasFront) front.run { FrontCrop(middleX, middleY, size) } else null,
)

private fun ProtoCoverCrop.toCore() = CoverCrop(left = left, top = top, height = height)

internal fun ProtoOpinion.toCore() = OpinionValues(
    ratingQuarters = if (presence.hasRatingQuarters) ratingQuarters else null,
    review = if (presence.hasReview) review else null,
)

// Responses.

/** @param isForOwner nobody else sees the use of a password link */
internal fun Account.toProto(isForOwner: Boolean = false) = ProtoAccount {
    id = this@toProto.id.toString()
    userName = this@toProto.userName
    displayName = this@toProto.displayName
    role = when (this@toProto.role) {
        AccountRole.MEMBER -> ProtoAccountRole.MEMBER
        AccountRole.ADMINISTRATOR -> ProtoAccountRole.ADMINISTRATOR
    }
    state = if (this@toProto.isOff) AccountState.OFF else AccountState.ACTIVE
    if (isForOwner) {
        this@toProto.passwordLinkUsedAt?.let { passwordLinkUsedAt = it.toProto() }
        this@toProto.lastPasswordLinkUseAt?.let { lastPasswordLinkUseAt = it.toProto() }
    }
}

internal fun ProtoRegistrationMode.toCore(): RegistrationMode = when (this) {
    ProtoRegistrationMode.OPEN -> RegistrationMode.OPEN
    ProtoRegistrationMode.INVITE -> RegistrationMode.INVITE
    ProtoRegistrationMode.CLOSED -> RegistrationMode.CLOSED
    ProtoRegistrationMode.UNSPECIFIED, is ProtoRegistrationMode.UNRECOGNIZED -> invalid("The registration mode is unknown.")
}

internal fun RegistrationMode.toProto(): ProtoRegistrationMode = when (this) {
    RegistrationMode.OPEN -> ProtoRegistrationMode.OPEN
    RegistrationMode.INVITE -> ProtoRegistrationMode.INVITE
    RegistrationMode.CLOSED -> ProtoRegistrationMode.CLOSED
}

internal fun Wing.toProto(): ProtoWing = when (this) {
    Wing.BOOKS -> ProtoWing.BOOKS
    Wing.VIDEO -> ProtoWing.VIDEO
    Wing.GAMES -> ProtoWing.GAMES
}

internal fun ItemKind.toProto(): ProtoItemKind = when (this) {
    ItemKind.BOOK -> ProtoItemKind.BOOK
    ItemKind.FILM -> ProtoItemKind.FILM
    ItemKind.SERIES -> ProtoItemKind.SERIES
    ItemKind.GAME -> ProtoItemKind.GAME
}

internal fun WingState.toProto() = OpenedWing {
    val state = this@toProto
    wing = state.wing.toProto()
    shared = state.isShared
}

internal fun LibraryChange.toProto() = ProtoLibraryChange {
    val change = this@toProto
    items = change.items.map { it.toProto() }
    removedItemIds = change.removedItemIds.toTexts()
    shelves = change.shelves.map { it.toProto() }
    change.shelfOrder?.let { shelfOrder = ShelfOrder { shelfIds = it.toTexts() } }
    change.cart?.let { cart = it.toCart(change.cartTrays.orEmpty()) }
    change.customStatuses?.let { customStatuses = it.toProto() }
    revision = change.revision
    change.crate?.let { crate = it.toCrate() }
    change.oldShelves?.let { oldShelves = it.toOldShelves() }
    change.cutStatuses?.let { cutStatuses = it.toCutStatuses() }
    wing = change.wing.toProto()
    deliveries = change.deliveries.map { it.toProto() }
    change.deliveryOrder?.let { deliveryOrder = DeliveryOrder { deliveryIds = it.toTexts() } }
}

internal fun Delivery.toProto() = ProtoDelivery {
    val delivery = this@toProto
    id = delivery.id.toString()
    ready = delivery.ready
    createdAt = delivery.createdAt.toProto()
    lines = delivery.lines.map { it.toProto() }
}

private fun DeliveryLine.toProto() = ProtoDeliveryLine {
    val line = this@toProto
    id = line.id.toString()
    text = line.text
    state = when (line.state) {
        DeliveryLineState.OPEN -> ProtoDeliveryLineState.OPEN
        DeliveryLineState.FOUND -> ProtoDeliveryLineState.FOUND
        DeliveryLineState.NOT_FOUND -> ProtoDeliveryLineState.NOT_FOUND
        DeliveryLineState.NOT_AVAILABLE -> ProtoDeliveryLineState.NOT_AVAILABLE
        DeliveryLineState.STOPPED -> ProtoDeliveryLineState.STOPPED
        DeliveryLineState.TWICE -> ProtoDeliveryLineState.TWICE
        DeliveryLineState.TAKEN -> ProtoDeliveryLineState.TAKEN
    }
    line.kind?.let { kind = it.toProto() }
    line.recordId?.let { recordId = it.toString() }
    line.itemId?.let { itemId = it.toString() }
}

internal fun Item.toProto() = ProtoItem {
    val item = this@toProto
    id = item.id.toString()
    kind = item.kind.toProto()
    recordId = item.recordId.toString()
    place = item.place.toProto()
    item.status?.let { status = it.toProto() }
    item.format?.let { format = it.toProto() }
    experiences = item.experiences.map { it.toProto() }
    addedAt = item.addedAt.toProto()
    hidden = item.hidden
    item.opinion?.let { opinion = it.toProto() }
    item.privateNotes?.let { privateNotes = it }
    crossedOut = item.crossedOut.map { it.toProto() }
    item.stackId?.let { stackId = it.toString() }
    faceOut = item.faceOut
    item.edition?.let { edition = it.toProto() }
    holdings = item.holdings.map { it.toProto() }
    seasons = item.seasons.map { it.toProto() }
    item.totalMinutes?.let { totalMinutes = it }
    item.coverCrops?.let { coverCrops = it.toProto() }
}

private fun SeasonProgress.toProto() = ProtoSeasonProgress {
    val progress = this@toProto
    season = progress.season
    episodes = progress.episodes
    progress.opinion?.let { opinion = it.toProto() }
    progress.privateNotes?.let { privateNotes = it }
}

internal fun Holding.toProto() = ProtoHolding {
    kind = when (val holding = this@toProto) {
        is Holding.Video -> ProtoHolding.Kind.Video(holding.medium.toProto())
        is Holding.Game -> ProtoHolding.Kind.Game(holding.copy.toProto())
    }
}

private fun VideoMedium.toProto(): ProtoVideoMedium = when (this) {
    VideoMedium.VHS -> ProtoVideoMedium.VHS
    VideoMedium.DVD -> ProtoVideoMedium.DVD
    VideoMedium.BLU_RAY -> ProtoVideoMedium.BLU_RAY
    VideoMedium.UHD_BLU_RAY -> ProtoVideoMedium.UHD_BLU_RAY
    VideoMedium.DIGITAL -> ProtoVideoMedium.DIGITAL
}

internal fun GameCopy.toProto() = ProtoGameCopy {
    val copy = this@toProto
    platform = copy.edition.platform.name
    caseFamily = copy.edition.case.name
    copy.store?.let { store = it.name }
    copy.edition.ownPlatform?.let { own ->
        ownPlatform = ProtoOwnPlatform {
            name = own.name
            code = own.code
        }
    }
}

internal fun CoverCrops.toProto() = ProtoCoverCrops {
    val crops = this@toProto
    coverKey = crops.coverKey
    crops.standing?.let { standing = it.toProto() }
    crops.lying?.let { lying = it.toProto() }
    crops.poster?.let { poster = it.toProto() }
    crops.front?.let { front = ProtoFrontCrop { middleX = it.middleX; middleY = it.middleY; size = it.size } }
}

private fun CoverCrop.toProto() = ProtoCoverCrop {
    left = this@toProto.left
    top = this@toProto.top
    height = this@toProto.height
}

internal fun Venue.toProto(): ProtoVenue = when (this) {
    Venue.CINEMA -> ProtoVenue.CINEMA
    Venue.HOME -> ProtoVenue.HOME
    Venue.ELSEWHERE -> ProtoVenue.ELSEWHERE
}

internal fun PlayExtent.toProto(): ProtoPlayExtent = when (this) {
    PlayExtent.STORY -> ProtoPlayExtent.STORY
    PlayExtent.EVERYTHING -> ProtoPlayExtent.EVERYTHING
}

private fun CrossedOutLine.toProto() = ProtoCrossedOutLine {
    val line = this@toProto
    id = line.id.toString()
    kind = when (line.kind) {
        CrossedOutKind.EXPERIENCE -> ProtoCrossedOutKind.EXPERIENCE
        CrossedOutKind.OPINION -> ProtoCrossedOutKind.OPINION
        CrossedOutKind.NOTES -> ProtoCrossedOutKind.NOTES
    }
    line.date?.let { date = it }
    line.ratingQuarters?.let { ratingQuarters = it }
    line.text?.let { text = it }
    experiencesAbove = line.experiencesAbove
    line.season?.let { season = it }
    line.venue?.let { venue = it.toProto() }
    line.extent?.let { extent = it.toProto() }
    line.minutes?.let { minutes = it }
}

private fun Opinion.toProto() = ProtoOpinion {
    val opinion = this@toProto
    opinion.ratingQuarters?.let { ratingQuarters = it }
    opinion.review?.let { review = it }
}

private fun Place.toProto() = ProtoPlace {
    kind = when (val place = this@toProto) {
        Place.Cart -> ProtoPlace.Kind.Cart(OnCart {})
        is Place.OnShelf -> ProtoPlace.Kind.ShelfId(place.shelfId.toString())
        Place.Crate -> ProtoPlace.Kind.Crate(InCrate {})
    }
}

internal fun ItemStatus.toProto() = ProtoItemStatus {
    kind = when (val status = this@toProto) {
        is ItemStatus.BuiltIn -> ProtoItemStatus.Kind.BuiltIn(status.status.toProto())
        is ItemStatus.Custom -> ProtoItemStatus.Kind.CustomStatusId(status.id)
    }
}

private fun BuiltInStatus.toProto(): ProtoBuiltInStatus = when (this) {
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

private fun Experience.toProto() = ProtoExperience {
    val experience = this@toProto
    id = experience.id.toString()
    experience.season?.let { season = it }
    content = ExperienceContent {
        val values = experience.values
        values.date?.let { date = it }
        values.ratingQuarters?.let { ratingQuarters = it }
        values.review?.let { review = it }
        values.venue?.let { venue = it.toProto() }
        values.extent?.let { extent = it.toProto() }
        values.minutes?.let { minutes = it }
    }
}

internal fun Shelf.toProto() = ProtoShelf {
    id = this@toProto.id.toString()
    name = this@toProto.name
    itemIds = this@toProto.itemIds.toTexts()
    handItemIds = this@toProto.handOrder.toTexts()
}

internal fun List<Item>.toCrate() = Crate {
    items = this@toCrate.map { cratedItem ->
        CratedItem {
            item = cratedItem.toProto()
            cratedItem.cratedFrom?.let { old ->
                from = ProtoTarget {
                    place = old.place.toProto()
                    index = old.index
                }
            }
        }
    }
}

internal fun List<OldShelf>.toOldShelves() = OldShelves {
    shelves = this@toOldShelves.map { shelf ->
        ProtoOldShelf {
            id = shelf.id.toString()
            name = shelf.name
            itemIds = shelf.itemIds.toTexts()
            index = shelf.index
        }
    }
}

internal fun List<CutStatus>.toCutStatuses() = CutStatuses {
    statuses = this@toCutStatuses.map { cut ->
        ProtoCutStatus {
            id = cut.id.toString()
            name = cut.name
            color = cut.color
            itemIds = cut.itemIds.toTexts()
        }
    }
}

/** @param numbers the tray of each item, in the same order */
internal fun List<Uuid>.toCart(numbers: List<Int>) = Cart {
    itemIds = this@toCart.toTexts()
    trays = numbers
}

internal fun List<CustomStatus>.toProto() = CustomStatuses {
    statuses = this@toProto.map { it.toProto() }
}

internal fun CustomStatus.toProto() = ProtoCustomStatus {
    id = this@toProto.id.toString()
    name = this@toProto.name
    color = this@toProto.color
}

internal fun Instant.toProto() = Timestamp {
    seconds = epochSeconds
    nanos = nanosecondsOfSecond
}

private fun List<Uuid>.toTexts(): List<String> = map { it.toString() }
