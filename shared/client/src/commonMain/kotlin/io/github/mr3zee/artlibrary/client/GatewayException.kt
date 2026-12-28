package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiError

/**
 * A call to the gateway failed. The [message] is for a developer: it can have the text of a server, so never show it to the user. [toProblem]
 * makes the message for the user.
 *
 * After a call that changes data, first check [isResultUnknown]: the change can be stored although the call failed.
 *
 * @property status the HTTP status, or `null` when the client got no response
 * @property error the error from the gateway, or `null` when the response has no readable error body
 * @property isSent false: the client didn't send the change, because a check before it failed
 * @property reason the message for the user, when the client itself found the problem. A refusal of the server has [error].
 */
class GatewayException internal constructor(
    override val message: String,
    val status: Int? = null,
    val error: ApiError? = null,
    cause: Throwable? = null,
    internal val isSent: Boolean = true,
    internal val reason: Message? = null,
) : Exception(message, cause) {
    /** The message for a refusal. It never has the text of the server. */
    internal val refusal: Message get() = reason ?: error.toMessage()

    /**
     * True: the gateway can have stored the change. Load the data again, and don't send the change again
     * automatically.
     *
     * Only a [status] from 400 to 499 means that the call changed nothing. Without a status, the client got no
     * complete response. With a status from 200 to 299, the client can't read the response.
     */
    val isResultUnknown: Boolean get() = isSent && status !in 400..499
}
