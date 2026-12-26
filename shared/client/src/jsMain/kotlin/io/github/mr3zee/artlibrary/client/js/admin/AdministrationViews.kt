@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js.admin

import io.github.mr3zee.artlibrary.client.admin.AdministrationProblem
import io.github.mr3zee.artlibrary.client.admin.StepState

/**
 * See `AdministrationProblem` in `shared/client`. The object in the room has the text.
 *
 * @property kind `NOT_FOUND`, `UNAVAILABLE`, `TOO_MANY_REQUESTS`, `NO_CONNECTION`, `SIGNED_OUT`, `UNCONFIRMED`, or `REJECTED`
 * @property code a value of `ApiErrorCode`, or `null`
 * @property reason a value of `ApiErrorReason`, or `null`
 */
@JsExport
class AdministrationProblemView internal constructor(problem: AdministrationProblem) {
    val kind: String = problem.kind.name
    val code: String? = problem.code?.name
    val reason: String? = problem.reason?.name
}

/**
 * See `StepState` in `shared/client`.
 *
 * @property offered the first motion showed it, and it waits for the second one
 * @property running it has no answer yet
 * @property failed what [problem] is about
 */
@JsExport
class StepView<out Step : Any> internal constructor(
    val offered: Step?,
    val running: Step?,
    val failed: Step?,
    val problem: AdministrationProblemView?,
)

internal fun <Action : Any, Step : Any> StepState<Action>.toView(toStep: (Action) -> Step): StepView<Step> =
    StepView(offered?.let(toStep), running?.let(toStep), failed?.let(toStep), problem?.let(::AdministrationProblemView))
