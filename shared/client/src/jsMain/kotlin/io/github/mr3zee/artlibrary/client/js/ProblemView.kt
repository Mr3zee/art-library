@file:OptIn(ExperimentalJsExport::class)

package io.github.mr3zee.artlibrary.client.js

import io.github.mr3zee.artlibrary.client.Message
import io.github.mr3zee.artlibrary.client.Problem

/**
 * The reason why an action failed.
 *
 * @property kind `NOT_FOUND`, `UNAVAILABLE`, `TOO_MANY_REQUESTS`, `NO_CONNECTION`, `SIGNED_OUT`, `UNCONFIRMED`, or
 * `REJECTED`
 */
@JsExport
class ProblemView internal constructor(problem: Problem) {
    val kind: String = problem.kind.name
    val message: MessageView = MessageView(problem.message)
}

/**
 * A message of the catalog. The function `say` of the web app writes its text.
 *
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

/** One field of a form. [problem] says what is wrong with the text, or it is `null`. */
@JsExport
class FieldView internal constructor(val field: String, val text: String, val problem: MessageView?)
