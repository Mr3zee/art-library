package io.github.mr3zee.artlibrary.client.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.client.ClientMessages
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.Problem
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.toProblem

/** Each reason comes from the data and the rules of the own side (P-046). */
internal fun GatewayException.toFriendProblem(tooMany: Message = ClientMessages.problemPause()): Problem = when (error?.code) {
    ApiErrorCode.INVALID_ADDRESS -> Problem(ProblemKind.REJECTED, ClientMessages.friendsWrongAddress())
    ApiErrorCode.ALREADY_FRIENDS -> Problem(ProblemKind.REJECTED, ClientMessages.friendsAlready())
    ApiErrorCode.ADDRESS_BLOCKED -> Problem(ProblemKind.REJECTED, ClientMessages.friendsBlocked())
    ApiErrorCode.FEDERATION_NOT_ALLOWED -> Problem(ProblemKind.REJECTED, ClientMessages.friendsNoContact())
    ApiErrorCode.LOCK_CHANGED -> Problem(ProblemKind.REJECTED, ClientMessages.friendsLockChanged())
    ApiErrorCode.TOO_MANY_REQUESTS -> Problem(ProblemKind.TOO_MANY_REQUESTS, tooMany)
    else -> if (isResultUnknown) Problem(ProblemKind.UNCONFIRMED, ClientMessages.friendsUnconfirmed()) else toProblem()
}

/** The object of the action is gone already, so the new state is the whole answer. */
internal val GatewayException.isGone: Boolean get() = error?.code == ApiErrorCode.NOT_FOUND
