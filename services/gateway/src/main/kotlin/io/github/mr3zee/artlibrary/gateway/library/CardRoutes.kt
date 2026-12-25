package io.github.mr3zee.artlibrary.gateway.library

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.AddReadResponse
import io.github.mr3zee.artlibrary.api.library.FinishOpinionRequest
import io.github.mr3zee.artlibrary.api.library.OpinionRequest
import io.github.mr3zee.artlibrary.api.library.PrivateNotesRequest
import io.github.mr3zee.artlibrary.api.library.ReadRequest
import io.github.mr3zee.artlibrary.api.library.SetCopiesRequest
import io.github.mr3zee.artlibrary.api.library.SetCoverCropsRequest
import io.github.mr3zee.artlibrary.api.library.SetEpisodesRequest
import io.github.mr3zee.artlibrary.api.library.SetTotalMinutesRequest
import io.github.mr3zee.artlibrary.domain.validateEpisodesSeen
import io.github.mr3zee.artlibrary.domain.validatePlayMinutes
import io.github.mr3zee.artlibrary.domain.validateSeasonNumber
import io.github.mr3zee.artlibrary.gateway.auth.accountId
import io.github.mr3zee.artlibrary.gateway.badRequest
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.github.mr3zee.artlibrary.gateway.orBadRequest
import io.github.mr3zee.artlibrary.gateway.receiveJson
import io.github.mr3zee.artlibrary.library.v1.AddExperienceRequest
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.SetCoverCropsRequest as ProtoSetCoverCropsRequest
import io.github.mr3zee.artlibrary.library.v1.SetEpisodesSeenRequest
import io.github.mr3zee.artlibrary.library.v1.SetHoldingsRequest
import io.github.mr3zee.artlibrary.library.v1.SetOpinionRequest
import io.github.mr3zee.artlibrary.library.v1.SetPrivateNotesRequest
import io.github.mr3zee.artlibrary.library.v1.SetTotalMinutesRequest as ProtoSetTotalMinutesRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.http.HttpStatusCode
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.RoutingContext
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import kotlinx.rpc.grpc.GrpcStatusCode

/** What the user writes on the card of an item, and on the card in the can of each season. */
internal fun Route.cardRoutes(library: LibraryService) {
    writingRoutes(library)
    route("/seasons/{season}") {
        writingRoutes(library)
        episodesRoute(library)
    }
    factRoutes(library)
}

/** The same routes for an item and for one season of a series. */
private fun Route.writingRoutes(library: LibraryService) {
    put("/opinion") {
        val ofSeason = season()
        val request = call.receiveJson<OpinionRequest>()
        val validOpinion = request.toProto()
        respondChange(notInLibrary + noSpaceOnCard) {
            library.setOpinion(
                SetOpinionRequest {
                    accountId = call.accountId
                    itemId = id("itemId")
                    ofSeason?.let { season = it }
                    opinion = validOpinion
                    request.shown?.let { shown = it.toProto() }
                },
            ).change
        }
    }
    put("/private-notes") {
        val ofSeason = season()
        val request = call.receiveJson<PrivateNotesRequest>()
        val validText = request.toProto()
        respondChange(notInLibrary + noSpaceOnCard) {
            library.setPrivateNotes(
                SetPrivateNotesRequest {
                    accountId = call.accountId
                    itemId = id("itemId")
                    ofSeason?.let { season = it }
                    validText?.let { privateNotes = it }
                    request.shown?.let { shown = it }
                },
            ).change
        }
    }
    post("/reads") {
        val ofSeason = season()
        val validContent = call.receiveJson<ReadRequest>().toProto()
        val response = grpcCall(notInLibrary) {
            library.addExperience(
                AddExperienceRequest {
                    accountId = call.accountId
                    itemId = id("itemId")
                    ofSeason?.let { season = it }
                    content = validContent
                },
            )
        }
        call.respond(HttpStatusCode.Created, AddReadResponse(response.experienceId, response.change.toApi()))
    }
    post("/opinion/finish") {
        val ofSeason = season()
        val request = call.receiveJson<FinishOpinionRequest>()
        val validContent = request.content.toProto()
        val response = grpcCall(notInLibrary + noSpaceOnCard) {
            library.addExperience(
                AddExperienceRequest {
                    accountId = call.accountId
                    itemId = id("itemId")
                    ofSeason?.let { season = it }
                    content = validContent
                    endsOpinion = true
                    request.shown?.let { shownOpinion = it.toProto() }
                },
            )
        }
        call.respond(HttpStatusCode.Created, AddReadResponse(response.experienceId, response.change.toApi()))
    }
}

private val changedElsewhere = notInLibrary + mapOf(GrpcStatusCode.ABORTED to ApiErrorCode.ITEM_CHANGED)

private fun Route.episodesRoute(library: LibraryService) = put("/episodes") {
    val ofSeason = checkNotNull(season())
    val request = call.receiveJson<SetEpisodesRequest>()
    val validEpisodes = validateEpisodesSeen(request.episodes).orBadRequest()
    respondChange(changedElsewhere) {
        library.setEpisodesSeen(
            SetEpisodesSeenRequest {
                accountId = call.accountId
                itemId = id("itemId")
                season = ofSeason
                episodes = validEpisodes
                shownEpisodes = request.shown
            },
        ).change
    }
}

private fun Route.factRoutes(library: LibraryService) {
    put("/total-minutes") {
        val request = call.receiveJson<SetTotalMinutesRequest>()
        val validMinutes = request.minutes?.let { validatePlayMinutes(it).orBadRequest() }
        respondChange(changedElsewhere) {
            library.setTotalMinutes(
                ProtoSetTotalMinutesRequest {
                    accountId = call.accountId
                    itemId = id("itemId")
                    validMinutes?.let { totalMinutes = it }
                    request.shown?.let { shownTotalMinutes = it }
                },
            ).change
        }
    }
    put("/copies") {
        val request = call.receiveJson<SetCopiesRequest>()
        val validCopies = request.copies.toProto()
        respondChange(changedElsewhere) {
            library.setHoldings(
                SetHoldingsRequest {
                    accountId = call.accountId
                    itemId = id("itemId")
                    copies = validCopies
                    shown = request.shown.toUncheckedProto()
                },
            ).change
        }
    }
    put("/cover-crops") {
        val request = call.receiveJson<SetCoverCropsRequest>()
        val (validStanding, validLying) = request.standing?.toProto() to request.lying?.toProto()
        respondChange(notInLibrary) {
            library.setCoverCrops(
                ProtoSetCoverCropsRequest {
                    accountId = call.accountId
                    itemId = id("itemId")
                    validStanding?.let { standing = it }
                    validLying?.let { lying = it }
                },
            ).change
        }
    }
}

/** The season in the path. `null` for a route without one. */
private fun RoutingContext.season(): Int? = call.parameters["season"]?.let { text ->
    validateSeasonNumber(text.toIntOrNull() ?: badRequest("The season isn't a number.")).orBadRequest()
}
