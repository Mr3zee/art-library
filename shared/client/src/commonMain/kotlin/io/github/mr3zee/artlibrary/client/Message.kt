package io.github.mr3zee.artlibrary.client

/**
 * A text for the user: the name of a message in `shared/messages`, and its parameters. The app writes the sentence in its own language, so no
 * code compares or joins sentences. `ClientMessages` has a function for each message, and nothing else makes one. So a text of a server never
 * becomes a message.
 *
 * @property args each value is a `String` or an `Int`
 */
data class Message(val id: String, val args: Map<String, Any>) {
    internal constructor(id: String, vararg args: Pair<String, Any>) : this(id, args.toMap())
}
