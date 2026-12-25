package io.github.mr3zee.artlibrary.client.admin

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.ProblemKind
import io.github.mr3zee.artlibrary.client.toProblem

/**
 * Why a call of the administration failed. It has no text: the object in the room has a text for each value.
 *
 * @property kind [ProblemKind.UNCONFIRMED] means that nobody knows if the change is stored. The app loaded the data again, and it never sends the change again.
 * @property code more exact than [kind], or `null` without an answer of the server
 * @property reason only for a refused change of the instance key, and `null` for a reason that this app doesn't know
 */
data class AdministrationProblem(val kind: ProblemKind, val code: ApiErrorCode? = null, val reason: ApiErrorReason? = null)

/** For a call that changes nothing. */
internal fun GatewayException.toLoadProblem() = AdministrationProblem(toProblem().kind, error?.code, error?.reason)

internal fun GatewayException.toChangeProblem(): AdministrationProblem =
    if (isResultUnknown) AdministrationProblem(ProblemKind.UNCONFIRMED, error?.code) else toLoadProblem()
