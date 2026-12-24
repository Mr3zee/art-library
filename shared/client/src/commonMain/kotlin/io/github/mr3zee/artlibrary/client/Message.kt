package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiErrorCode

/**
 * A text for the user: the name of a message in `shared/messages`, and its parameters. The app writes the sentence in its own language, so no
 * code compares or joins sentences. `ClientMessages` has a function for each message.
 *
 * @property id empty for a text that isn't in the catalog yet. Then [args] has the complete `text`.
 * @property args each value is a `String` or an `Int`
 */
data class Message(val id: String, val args: Map<String, Any>) {
    internal constructor(id: String, vararg args: Pair<String, Any>) : this(id, args.toMap())

    internal companion object {
        /** A sentence of the server or of [Messages], until each one is in the catalog (D-I18N-1). */
        fun ofText(text: String) = Message("", "text" to text)
    }
}

/** The reason why an action failed, as a message of the catalog. [Problem] is the same with a finished text (D-I18N-1). */
data class MessageProblem(val kind: ProblemKind, val message: Message)

internal fun GatewayException.toMessageProblem(): MessageProblem {
    val problem = toProblem()
    val message = when {
        !isSent -> null
        status == null -> ClientMessages.problemNoConnection()
        status == 401 && error?.code != ApiErrorCode.INVALID_CREDENTIALS -> ClientMessages.problemSignedOut()
        status == 429 -> ClientMessages.problemPause()
        status >= 500 -> ClientMessages.problemUnavailable()
        else -> null
    }
    return MessageProblem(problem.kind, message ?: Message.ofText(problem.text))
}
