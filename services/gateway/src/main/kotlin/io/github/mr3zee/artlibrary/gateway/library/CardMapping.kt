package io.github.mr3zee.artlibrary.gateway.library

import io.github.mr3zee.artlibrary.api.library.Copies
import io.github.mr3zee.artlibrary.api.library.CoverCrop
import io.github.mr3zee.artlibrary.api.library.CoverCrops
import io.github.mr3zee.artlibrary.api.library.Experience
import io.github.mr3zee.artlibrary.api.library.FrontCrop
import io.github.mr3zee.artlibrary.api.library.GameCopy
import io.github.mr3zee.artlibrary.api.library.Holding
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.SeasonProgress
import io.github.mr3zee.artlibrary.api.library.toApi
import io.github.mr3zee.artlibrary.api.library.toDomain
import io.github.mr3zee.artlibrary.api.records.GameEdition
import io.github.mr3zee.artlibrary.api.records.OwnPlatform
import io.github.mr3zee.artlibrary.domain.GameCase
import io.github.mr3zee.artlibrary.domain.GamePlatform
import io.github.mr3zee.artlibrary.domain.GameStore
import io.github.mr3zee.artlibrary.domain.PartialDate
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.Rating
import io.github.mr3zee.artlibrary.domain.Venue
import io.github.mr3zee.artlibrary.domain.VideoMedium
import io.github.mr3zee.artlibrary.domain.validateCopies
import io.github.mr3zee.artlibrary.domain.validateCoverCrops
import io.github.mr3zee.artlibrary.domain.validateGameCopy
import io.github.mr3zee.artlibrary.domain.validatePlayMinutes
import io.github.mr3zee.artlibrary.domain.validateReview
import io.github.mr3zee.artlibrary.gateway.orBadRequest
import io.github.mr3zee.artlibrary.library.v1.ExperienceContent
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import io.github.mr3zee.artlibrary.library.v1.Copies as ProtoCopies
import io.github.mr3zee.artlibrary.library.v1.CoverCrop as ProtoCoverCrop
import io.github.mr3zee.artlibrary.library.v1.CoverCrops as ProtoCoverCrops
import io.github.mr3zee.artlibrary.library.v1.Experience as ProtoExperience
import io.github.mr3zee.artlibrary.library.v1.FrontCrop as ProtoFrontCrop
import io.github.mr3zee.artlibrary.library.v1.GameCopy as ProtoGameCopy
import io.github.mr3zee.artlibrary.library.v1.Holding as ProtoHolding
import io.github.mr3zee.artlibrary.library.v1.OwnPlatform as ProtoOwnPlatform
import io.github.mr3zee.artlibrary.library.v1.PlayExtent as ProtoPlayExtent
import io.github.mr3zee.artlibrary.library.v1.SeasonProgress as ProtoSeasonProgress
import io.github.mr3zee.artlibrary.library.v1.Venue as ProtoVenue
import io.github.mr3zee.artlibrary.library.v1.VideoMedium as ProtoVideoMedium

// The lines and the stamps on the card of an item, in the messages of `library` and in the HTTP API.

internal fun ProtoExperience.toApi() = Experience(
    id = id,
    date = content.date.takeIf { content.presence.hasDate },
    ratingQuarters = content.ratingQuarters.takeIf { content.presence.hasRatingQuarters },
    review = content.review.takeIf { content.presence.hasReview },
    season = season.takeIf { presence.hasSeason },
    venue = if (content.presence.hasVenue) content.venue.toApi() else null,
    extent = if (content.presence.hasExtent) content.extent.toApi() else null,
    minutes = content.minutes.takeIf { content.presence.hasMinutes },
)

internal fun ProtoSeasonProgress.toApi() = SeasonProgress(
    season = season,
    episodes = episodes,
    opinion = if (presence.hasOpinion) opinion.toApi() else null,
    privateNotes = privateNotes.takeIf { presence.hasPrivateNotes },
)

internal fun ProtoHolding.toApi(): Holding = when (val kind = kind) {
    is ProtoHolding.Kind.Video -> Holding.Video(kind.value.toApi())
    is ProtoHolding.Kind.Game -> Holding.Game(kind.value.toApi())
    null -> error("The library returned an empty copy.")
}

internal fun ProtoGameCopy.toApi() = GameCopy(
    GameEdition(
        GamePlatform.valueOf(platform),
        GameCase.valueOf(caseFamily),
        if (presence.hasOwnPlatform) OwnPlatform(ownPlatform.name, ownPlatform.code) else null,
    ),
    if (presence.hasStore) GameStore.valueOf(store) else null,
)

internal fun ProtoCoverCrops.toApi() = CoverCrops(
    coverKey,
    standing = if (presence.hasStanding) standing.toApi() else null,
    lying = if (presence.hasLying) lying.toApi() else null,
    poster = if (presence.hasPoster) poster.toApi() else null,
    front = if (presence.hasFront) front.run { FrontCrop(middleX, middleY, size) } else null,
)

private fun ProtoCoverCrop.toApi() = CoverCrop(left, top, height)

internal fun ProtoVenue.toApi(): Venue = when (this) {
    ProtoVenue.CINEMA -> Venue.CINEMA
    ProtoVenue.HOME -> Venue.HOME
    ProtoVenue.ELSEWHERE -> Venue.ELSEWHERE
    ProtoVenue.UNSPECIFIED, is ProtoVenue.UNRECOGNIZED -> error("The library returned the venue $this.")
}

internal fun ProtoPlayExtent.toApi(): PlayExtent = when (this) {
    ProtoPlayExtent.STORY -> PlayExtent.STORY
    ProtoPlayExtent.EVERYTHING -> PlayExtent.EVERYTHING
    ProtoPlayExtent.UNSPECIFIED, is ProtoPlayExtent.UNRECOGNIZED -> error("The library returned the extent $this.")
}

private fun ProtoVideoMedium.toApi(): VideoMedium = when (this) {
    ProtoVideoMedium.VHS -> VideoMedium.VHS
    ProtoVideoMedium.DVD -> VideoMedium.DVD
    ProtoVideoMedium.BLU_RAY -> VideoMedium.BLU_RAY
    ProtoVideoMedium.UHD_BLU_RAY -> VideoMedium.UHD_BLU_RAY
    ProtoVideoMedium.DIGITAL -> VideoMedium.DIGITAL
    ProtoVideoMedium.UNSPECIFIED, is ProtoVideoMedium.UNRECOGNIZED -> error("The library returned the medium $this.")
}

/** Checks and normalizes the values. */
internal fun ReadRequest.toProto(): ExperienceContent {
    minutes?.let { validatePlayMinutes(it).orBadRequest() }
    return copy(
        date = date?.let { PartialDate.parse(it).orBadRequest().toString() },
        ratingQuarters = ratingQuarters?.let { Rating.ofQuarters(it).orBadRequest().quarters },
        review = validateReview(review).orBadRequest().ifEmpty { null },
    ).toUncheckedProto()
}

/** For the values that the user saw. The library only compares them, so a wrong value isn't an error. */
internal fun ReadRequest.toUncheckedProto(): ExperienceContent {
    val values = this
    return ExperienceContent {
        values.date?.let { date = it }
        values.ratingQuarters?.let { ratingQuarters = it }
        values.review?.let { review = it }
        values.venue?.let { venue = it.toProto() }
        values.extent?.let { extent = it.toProto() }
        values.minutes?.let { minutes = it }
    }
}

/** Checks and normalizes the copies. */
internal fun Copies.toProto(): ProtoCopies = validateCopies(toDomain()).orBadRequest().toApi().toUncheckedProto()

/** See the function for [ReadRequest]. */
internal fun Copies.toUncheckedProto(): ProtoCopies {
    val copies = this
    return ProtoCopies {
        copies.edition?.let { edition = it.toUncheckedProto() }
        holdings = copies.holdings.map { it.toProto() }
    }
}

/** Checks and normalizes the copy. */
internal fun GameCopy.toProto(): ProtoGameCopy = validateGameCopy(toDomain()).orBadRequest().toApi().toUncheckedProto()

/** Checks the parts. */
internal fun CoverCrops.toProto(): ProtoCoverCrops {
    val crops = validateCoverCrops(toDomain()).orBadRequest().toApi()
    return ProtoCoverCrops {
        coverKey = crops.coverKey
        crops.standing?.let { standing = it.toUncheckedProto() }
        crops.lying?.let { lying = it.toUncheckedProto() }
        crops.poster?.let { poster = it.toUncheckedProto() }
        crops.front?.let { front = ProtoFrontCrop { middleX = it.middleX; middleY = it.middleY; size = it.size } }
    }
}

private fun CoverCrop.toUncheckedProto() = ProtoCoverCrop {
    left = this@toUncheckedProto.left
    top = this@toUncheckedProto.top
    height = this@toUncheckedProto.height
}

private fun Holding.toProto() = ProtoHolding {
    kind = when (val holding = this@toProto) {
        is Holding.Video -> ProtoHolding.Kind.Video(holding.medium.toProto())
        is Holding.Game -> ProtoHolding.Kind.Game(holding.copy.toUncheckedProto())
    }
}

private fun GameCopy.toUncheckedProto(): ProtoGameCopy {
    val copy = this
    return ProtoGameCopy {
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
}

private fun Venue.toProto(): ProtoVenue = when (this) {
    Venue.CINEMA -> ProtoVenue.CINEMA
    Venue.HOME -> ProtoVenue.HOME
    Venue.ELSEWHERE -> ProtoVenue.ELSEWHERE
}

private fun PlayExtent.toProto(): ProtoPlayExtent = when (this) {
    PlayExtent.STORY -> ProtoPlayExtent.STORY
    PlayExtent.EVERYTHING -> ProtoPlayExtent.EVERYTHING
}

private fun VideoMedium.toProto(): ProtoVideoMedium = when (this) {
    VideoMedium.VHS -> ProtoVideoMedium.VHS
    VideoMedium.DVD -> ProtoVideoMedium.DVD
    VideoMedium.BLU_RAY -> ProtoVideoMedium.BLU_RAY
    VideoMedium.UHD_BLU_RAY -> ProtoVideoMedium.UHD_BLU_RAY
    VideoMedium.DIGITAL -> ProtoVideoMedium.DIGITAL
}
