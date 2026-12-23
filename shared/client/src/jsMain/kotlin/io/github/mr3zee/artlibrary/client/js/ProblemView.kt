@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js

import io.github.mr3zee.artlibrary.client.Problem

/**
 * The reason why an action failed.
 *
 * @property kind `NOT_FOUND`, `UNAVAILABLE`, `TOO_MANY_REQUESTS`, `NO_CONNECTION`, `SIGNED_OUT`, `UNCONFIRMED`, or
 * `REJECTED`
 * @property text for the user
 */
@JsExport
class ProblemView internal constructor(problem: Problem) {
    val kind: String = problem.kind.name
    val text: String = problem.text
}

/** One field of a form. [problem] is a text for the user, or `null`. */
@JsExport
class FieldView internal constructor(val field: String, val text: String, val problem: String?)
