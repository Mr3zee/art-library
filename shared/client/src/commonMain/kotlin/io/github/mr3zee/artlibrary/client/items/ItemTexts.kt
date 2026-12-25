package io.github.mr3zee.artlibrary.client.items

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.MessageProblem
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.library.ChangeResult
import io.github.mr3zee.artlibrary.domain.BuiltInStatus
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.domain.PlayExtent
import io.github.mr3zee.artlibrary.domain.ValidationError
import io.github.mr3zee.artlibrary.domain.Venue

/** The name of a status. Only the statuses of `builtInStatusesOf(kind)` have one. */
internal fun nameOf(kind: ItemKind, status: BuiltInStatus): Message = when (kind) {
    ItemKind.FILM -> when (status) {
        BuiltInStatus.NOT_STARTED -> ClientMessages.filmStatusNotStarted()
        BuiltInStatus.IN_PROGRESS -> ClientMessages.filmStatusInProgress()
        BuiltInStatus.FINISHED -> ClientMessages.filmStatusFinished()
        BuiltInStatus.POSTPONED -> ClientMessages.itemStatusPostponed()
        BuiltInStatus.DROPPED -> ClientMessages.itemStatusDropped()
        BuiltInStatus.WAITING, BuiltInStatus.ENDLESS -> error("No film has the status $status.")
    }

    ItemKind.SERIES -> when (status) {
        BuiltInStatus.NOT_STARTED -> ClientMessages.seriesStatusNotStarted()
        BuiltInStatus.IN_PROGRESS -> ClientMessages.seriesStatusInProgress()
        BuiltInStatus.FINISHED -> ClientMessages.seriesStatusFinished()
        BuiltInStatus.POSTPONED -> ClientMessages.itemStatusPostponed()
        BuiltInStatus.DROPPED -> ClientMessages.itemStatusDropped()
        BuiltInStatus.WAITING -> ClientMessages.seriesStatusWaiting()
        BuiltInStatus.ENDLESS -> error("No series has the status $status.")
    }

    ItemKind.GAME -> when (status) {
        BuiltInStatus.NOT_STARTED -> ClientMessages.gameStatusNotStarted()
        BuiltInStatus.IN_PROGRESS -> ClientMessages.gameStatusInProgress()
        BuiltInStatus.FINISHED -> ClientMessages.gameStatusFinished()
        BuiltInStatus.POSTPONED -> ClientMessages.itemStatusPostponed()
        BuiltInStatus.DROPPED -> ClientMessages.itemStatusDropped()
        BuiltInStatus.ENDLESS -> ClientMessages.gameStatusEndless()
        BuiltInStatus.WAITING -> error("No game has the status $status.")
    }

    ItemKind.BOOK -> noWords()
}

internal fun nameOf(venue: Venue): Message = when (venue) {
    Venue.CINEMA -> ClientMessages.itemVenueCinema()
    Venue.HOME -> ClientMessages.itemVenueHome()
    Venue.ELSEWHERE -> ClientMessages.itemVenueElsewhere()
}

internal fun nameOf(extent: PlayExtent): Message = when (extent) {
    PlayExtent.STORY -> ClientMessages.gameStory()
    PlayExtent.EVERYTHING -> ClientMessages.gameEverything()
}

internal fun shelfFirst(kind: ItemKind): Message = when (kind) {
    ItemKind.FILM -> ClientMessages.filmShelfFirst()
    ItemKind.SERIES -> ClientMessages.seriesShelfFirst()
    ItemKind.GAME -> ClientMessages.gameShelfFirst()
    ItemKind.BOOK -> noWords()
}

internal fun cratedElsewhere(kind: ItemKind): Message = when (kind) {
    ItemKind.FILM -> ClientMessages.filmCratedElsewhere()
    ItemKind.SERIES -> ClientMessages.seriesCratedElsewhere()
    ItemKind.GAME -> ClientMessages.gameCratedElsewhere()
    ItemKind.BOOK -> noWords()
}

internal fun cratedWithText(kind: ItemKind): Message = when (kind) {
    ItemKind.FILM -> ClientMessages.filmCratedWithText()
    ItemKind.SERIES -> ClientMessages.seriesCratedWithText()
    ItemKind.GAME -> ClientMessages.gameCratedWithText()
    ItemKind.BOOK -> noWords()
}

internal fun givenAwayElsewhere(kind: ItemKind): Message = when (kind) {
    ItemKind.FILM -> ClientMessages.filmGivenAwayElsewhere()
    ItemKind.SERIES -> ClientMessages.seriesGivenAwayElsewhere()
    ItemKind.GAME -> ClientMessages.gameGivenAwayElsewhere()
    ItemKind.BOOK -> noWords()
}

internal fun wordsOf(kind: ItemKind): CardWords = when (kind) {
    ItemKind.FILM -> CardWords(ClientMessages.itemNotFinished(), ClientMessages.filmFinishedToday())
    ItemKind.SERIES -> CardWords(ClientMessages.itemNotFinished(), ClientMessages.seriesFinishedToday())
    ItemKind.GAME -> CardWords(ClientMessages.itemNotFinished(), ClientMessages.gameFinishedToday())
    ItemKind.BOOK -> noWords()
}

private fun noWords(): Nothing = error("OpenBookViewModel has the words for a book.")

/** The title of the card of a season. Some series count their seasons by the year, so the number gets no marks. */
internal fun seasonTitle(number: Int): Message =
    if (number == SPECIALS) ClientMessages.seriesSpecials() else ClientMessages.seriesSeason(number.toString())

/** The number of the season for the episodes outside of the seasons. */
internal const val SPECIALS = 0

/** The problem with a text on a card. */
internal fun textProblem(error: ValidationError): Message =
    if (error == ValidationError.TOO_LONG) ClientMessages.itemTextTooLong(LibraryLimits.REVIEW_MAX_LENGTH) else ClientMessages.itemTextWrongCharacter()

internal fun ChangeResult.toItemProblem(): MessageProblem = when (this) {
    is ChangeResult.Saved -> error("A saved change has no problem.")
    is ChangeResult.Unknown -> MessageProblem(ProblemKind.UNCONFIRMED, ClientMessages.itemUnconfirmed())
    is ChangeResult.Rejected -> when (code) {
        // The library didn't load, so the store didn't send the change.
        null, ApiErrorCode.SERVICE_UNAVAILABLE, ApiErrorCode.INTERNAL -> MessageProblem(ProblemKind.UNAVAILABLE, ClientMessages.problemUnavailable())
        ApiErrorCode.UNAUTHENTICATED -> MessageProblem(ProblemKind.SIGNED_OUT, ClientMessages.problemSignedOut())
        ApiErrorCode.TOO_MANY_REQUESTS -> MessageProblem(ProblemKind.TOO_MANY_REQUESTS, ClientMessages.problemPause())
        ApiErrorCode.CROSSED_OUT_LIMIT -> MessageProblem(ProblemKind.REJECTED, ClientMessages.itemCardFull())
        ApiErrorCode.CUT_STATUS_LIMIT -> MessageProblem(ProblemKind.REJECTED, ClientMessages.itemRibbonsFull())
        ApiErrorCode.CUSTOM_STATUS_LIMIT -> MessageProblem(ProblemKind.REJECTED, ClientMessages.itemStatusLimit(LibraryLimits.MAX_CUSTOM_STATUSES))
        ApiErrorCode.NOT_FOUND, ApiErrorCode.ITEM_NOT_IN_LIBRARY, ApiErrorCode.ITEM_CHANGED, ApiErrorCode.CUT_STATUSES_CHANGED,
        -> MessageProblem(ProblemKind.NOT_FOUND, ClientMessages.itemChanged())

        else -> MessageProblem(ProblemKind.REJECTED, ClientMessages.itemRefused())
    }
}
