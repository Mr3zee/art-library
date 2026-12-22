package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiError

/**
 * A call to the gateway failed. The [message] is text for the user.
 *
 * @property status the HTTP status, or `null` when the client got no response
 * @property error the error from the gateway, or `null` when the response has no readable error body
 */
class GatewayException internal constructor(
    override val message: String,
    val status: Int? = null,
    val error: ApiError? = null,
    cause: Throwable? = null,
) : Exception(message, cause)
