package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.ValidationError

/** The same code, reason, and values as the services give. The suites of `shared/client-testing` compare them. */
internal fun fail(status: Int, code: ApiErrorCode, message: String, reason: ApiErrorReason? = null, values: ApiErrorValues? = null): Nothing =
    throw GatewayException(message, status, ApiError(code, message, reason, values))

internal fun badRequest(message: String, reason: ApiErrorReason? = null): Nothing = fail(400, ApiErrorCode.BAD_REQUEST, message, reason)

internal fun notFound(message: String): Nothing = fail(404, ApiErrorCode.NOT_FOUND, message)

internal fun conflict(code: ApiErrorCode, message: String, reason: ApiErrorReason? = null, values: ApiErrorValues? = null): Nothing =
    fail(409, code, message, reason, values)

/** The errors of the instance key have a reason, because the administrator must do something else for each one. */
internal fun refuse(reason: ApiErrorReason, message: String): Nothing = conflict(ApiErrorCode.CONFLICT, message, reason)

internal fun <T : Any> Validation<T>.orBadRequest(code: ApiErrorCode = ApiErrorCode.BAD_REQUEST): T = when (this) {
    is Validation.Valid -> value
    is Validation.Invalid -> fail(400, code, toString(), error.toReason(), ApiErrorValues(value, min, max))
}

private fun ValidationError.toReason(): ApiErrorReason = when (this) {
    ValidationError.TOO_SHORT -> ApiErrorReason.TOO_SHORT
    ValidationError.TOO_LONG -> ApiErrorReason.TOO_LONG
    ValidationError.WRONG_CHARACTER -> ApiErrorReason.WRONG_CHARACTER
    ValidationError.WRONG_FORMAT -> ApiErrorReason.WRONG_FORMAT
    ValidationError.OUT_OF_RANGE -> ApiErrorReason.OUT_OF_RANGE
    ValidationError.DUPLICATE -> ApiErrorReason.DUPLICATE
    ValidationError.OTHER_INSTANCE -> ApiErrorReason.OTHER_INSTANCE
}
