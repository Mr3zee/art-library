package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.client.library.ChangeResult

/** The reason why an action failed. The [text] is for the user. */
data class Problem(val kind: ProblemKind, val text: String)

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
        !isSent -> Problem(if (status == null) ProblemKind.NO_CONNECTION else ProblemKind.UNAVAILABLE, message)
        status == null -> Problem(ProblemKind.NO_CONNECTION, Messages.NO_CONNECTION)
        status == 401 && error?.code != ApiErrorCode.INVALID_CREDENTIALS -> Problem(ProblemKind.SIGNED_OUT, Messages.SIGNED_OUT)
        status == 404 -> Problem(ProblemKind.NOT_FOUND, message)
        status == 429 -> Problem(ProblemKind.TOO_MANY_REQUESTS, Messages.TOO_MANY_REQUESTS)
        status >= 500 -> Problem(ProblemKind.UNAVAILABLE, Messages.UNAVAILABLE)
        else -> Problem(ProblemKind.REJECTED, message)
    }
}

/** The cause of a failed load, without a code or a technical term. */
internal fun GatewayException.toLoadFailure(): String {
    val status = status
    return when {
        !isSent -> message
        status == null -> Messages.NO_CONNECTION
        status == 401 -> Messages.SIGNED_OUT
        status == 429 -> Messages.NEEDS_PAUSE
        // The proxy in front of the library works, and the library behind it doesn't.
        status in 502..504 -> Messages.NO_ANSWER
        else -> Messages.IN_TROUBLE
    }
}

/** Returns `null` for a saved change. */
internal fun ChangeResult.toProblem(): Problem? = when (this) {
    is ChangeResult.Saved -> null
    is ChangeResult.Unknown -> Problem(ProblemKind.UNCONFIRMED, Messages.UNCONFIRMED)
    is ChangeResult.Rejected -> when (code) {
        // The library didn't load or the check of the account failed, so the store didn't send the change.
        null -> Problem(ProblemKind.UNAVAILABLE, message)
        ApiErrorCode.UNAUTHENTICATED -> Problem(ProblemKind.SIGNED_OUT, Messages.SIGNED_OUT)
        ApiErrorCode.NOT_FOUND, ApiErrorCode.EDITION_NOT_FOUND, ApiErrorCode.ITEM_NOT_IN_LIBRARY,
        ApiErrorCode.SHELF_NOT_DELETABLE, ApiErrorCode.OLD_SHELVES_CHANGED, ApiErrorCode.CUT_STATUSES_CHANGED,
        ApiErrorCode.ITEM_CHANGED,
        -> Problem(ProblemKind.NOT_FOUND, Messages.CHANGED_ELSEWHERE)

        else -> Problem(ProblemKind.REJECTED, message)
    }
}
