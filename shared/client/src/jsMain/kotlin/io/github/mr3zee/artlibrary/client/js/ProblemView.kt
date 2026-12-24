@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js

import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.MessageProblem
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

/**
 * A message of the catalog. The function `say` of the web app writes its text.
 *
 * @property id the name of the message, or an empty text for a sentence that isn't in the catalog yet
 * @property args an object with a value for each parameter
 */
@JsExport
class MessageView internal constructor(message: Message) {
    val id: String = message.id
    val args: Any = objectOf(message.args)
}

private fun objectOf(values: Map<String, Any>): Any {
    // Kotlin looks for `also` and other extensions of a dynamic value in JavaScript, where they don't exist.
    val all: dynamic = js("({})")
    for ((name, value) in values) all[name] = value
    return all.unsafeCast<Any>()
}

/** A [ProblemView] whose text is a message of the catalog. */
@JsExport
class MessageProblemView internal constructor(problem: MessageProblem) {
    val kind: String = problem.kind.name
    val message: MessageView = MessageView(problem.message)
}

/** One field of a form. [problem] is a text for the user, or `null`. */
@JsExport
class FieldView internal constructor(val field: String, val text: String, val problem: String?)
