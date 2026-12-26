package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.domain.Validation

internal fun fail(status: Int, code: ApiErrorCode, message: String): Nothing =
    throw GatewayException(message, status, ApiError(code, message))

internal fun badRequest(message: String): Nothing = fail(400, ApiErrorCode.BAD_REQUEST, message)

internal fun notFound(message: String): Nothing = fail(404, ApiErrorCode.NOT_FOUND, message)

internal fun conflict(code: ApiErrorCode, message: String): Nothing = fail(409, code, message)

/** The errors of the instance key have a reason, because the administrator must do something else for each one. */
internal fun refuse(reason: ApiErrorReason, message: String): Nothing =
    throw GatewayException(message, 409, ApiError(ApiErrorCode.CONFLICT, message, reason))

internal fun <T : Any> Validation<T>.orBadRequest(): T = when (this) {
    is Validation.Valid -> value
    is Validation.Invalid -> badRequest(message)
}
