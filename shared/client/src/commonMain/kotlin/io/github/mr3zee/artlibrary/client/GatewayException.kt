package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiError

/**
 * A call to the gateway failed. The [message] is text for the user.
 *
 * After a call that changes data, first check [isResultUnknown]: the change can be stored although the call failed.
 *
 * @property status the HTTP status, or `null` when the client got no response
 * @property isSent false: the client didn't send the change, because a check before it failed
 * @property error the error from the gateway, or `null` when the response has no readable error body
 */
class GatewayException internal constructor(
    override val message: String,
    val status: Int? = null,
    val error: ApiError? = null,
    cause: Throwable? = null,
    internal val isSent: Boolean = true,
) : Exception(message, cause) {
    /**
     * True: the gateway can have stored the change. Load the data again, and don't send the change again
     * automatically.
     *
     * Only a [status] from 400 to 499 means that the call changed nothing. Without a status, the client got no
     * complete response. With a status from 200 to 299, the client can't read the response.
     */
    val isResultUnknown: Boolean get() = isSent && status !in 400..499
}
