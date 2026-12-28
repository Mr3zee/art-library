package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.client.library.ChangeResult

/** The reason why an action failed. The [message] is for the user. */
data class Problem(val kind: ProblemKind, val message: Message)

enum class ProblemKind {
    /** The object doesn't exist, or a search has no result. */
    NOT_FOUND,

    /** A service or the book sources don't work now. Try again later. */
    UNAVAILABLE,

    /** Try again later. The server gives no time. */
    TOO_MANY_REQUESTS,
    NO_CONNECTION,

    /** The session ended. The reader card shows the sign-in form. */
    SIGNED_OUT,

    /** The change can be saved or not. The app didn't find it in the library. */
    UNCONFIRMED,

    /** The request is wrong or conflicts with the current data. */
    REJECTED,
}

/** The same action can work later. After each other problem, a second try fails too. */
internal val ProblemKind.canPass: Boolean
    get() = when (this) {
        ProblemKind.UNAVAILABLE, ProblemKind.TOO_MANY_REQUESTS, ProblemKind.NO_CONNECTION, ProblemKind.UNCONFIRMED -> true
        ProblemKind.NOT_FOUND, ProblemKind.SIGNED_OUT, ProblemKind.REJECTED -> false
    }

internal val Problem.canPass: Boolean get() = kind.canPass

internal fun GatewayException.toProblem(): Problem {
    val status = status
    return when {
        !isSent -> Problem(if (status == null) ProblemKind.NO_CONNECTION else ProblemKind.UNAVAILABLE, refusal)
        status == null -> Problem(ProblemKind.NO_CONNECTION, ClientMessages.problemNoConnection())
        status == 401 && error?.code != ApiErrorCode.INVALID_CREDENTIALS -> Problem(ProblemKind.SIGNED_OUT, ClientMessages.problemSignedOut())
        status == 404 -> Problem(ProblemKind.NOT_FOUND, refusal)
        // With a reason, a limit of the account is reached, for example the one for the cards of a day. Without it, the calls came too fast.
        status == 429 -> Problem(ProblemKind.TOO_MANY_REQUESTS, if (error?.reason == null) ClientMessages.problemPause() else refusal)
        status >= 500 -> Problem(ProblemKind.UNAVAILABLE, ClientMessages.problemUnavailable())
        else -> Problem(ProblemKind.REJECTED, refusal)
    }
}

/** The cause of a failed load, without a code or a technical term. */
internal fun GatewayException.toLoadFailure(): Message {
    val status = status
    return when {
        !isSent -> refusal
        status == null -> ClientMessages.problemNoConnection()
        status == 401 -> ClientMessages.problemSignedOut()
        status == 429 -> ClientMessages.problemNeedsPause()
        // The proxy in front of the library works, and the library behind it doesn't.
        status in 502..504 -> ClientMessages.problemNoAnswer()
        else -> ClientMessages.problemInTrouble()
    }
}

/** Returns `null` for a saved change. */
internal fun ChangeResult.toProblem(): Problem? = when (this) {
    is ChangeResult.Saved -> null
    ChangeResult.Unknown -> Problem(ProblemKind.UNCONFIRMED, ClientMessages.problemUnconfirmed())
    is ChangeResult.Rejected -> when (code) {
        // The library didn't load or the check of the account failed, so the store didn't send the change.
        null -> Problem(ProblemKind.UNAVAILABLE, message)
        ApiErrorCode.UNAUTHENTICATED -> Problem(ProblemKind.SIGNED_OUT, ClientMessages.problemSignedOut())
        ApiErrorCode.NOT_FOUND, ApiErrorCode.EDITION_NOT_FOUND, ApiErrorCode.ITEM_NOT_IN_LIBRARY,
        ApiErrorCode.SHELF_NOT_DELETABLE, ApiErrorCode.OLD_SHELVES_CHANGED, ApiErrorCode.CUT_STATUSES_CHANGED,
        ApiErrorCode.ITEM_CHANGED,
        -> Problem(ProblemKind.NOT_FOUND, ClientMessages.problemChangedElsewhere())

        else -> Problem(ProblemKind.REJECTED, message)
    }
}
