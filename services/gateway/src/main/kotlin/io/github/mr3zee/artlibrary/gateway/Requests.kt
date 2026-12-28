package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.common.toRefusal
import io.github.mr3zee.artlibrary.domain.Validation
import io.ktor.http.BadContentTypeFormatException
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationCall
import io.ktor.server.request.contentType
import io.ktor.server.request.receive
import io.ktor.util.AttributeKey

/** The largest JSON body. The order of a shelf with 25,000 books fits. */
internal const val MAX_JSON_BYTES = 1024L * 1024

private val timeLimitsKey = AttributeKey<TimeLimits>("TimeLimits")

/** The time limits of the application. */
internal var Application.timeLimits: TimeLimits
    get() = attributes[timeLimitsKey]
    set(value) = attributes.put(timeLimitsKey, value)

/** Reads a JSON body. Only `application/json` is valid: a form of another site can't send this content type. */
internal suspend inline fun <reified T : Any> ApplicationCall.receiveJson(): T {
    checkContentType(ContentType.Application.Json)
    return receiveWithin(application.timeLimits.body) { receive<T>() }
}

/** Returns the content type of the body without its parameters. */
internal fun ApplicationCall.checkContentType(vararg allowed: ContentType, reason: ApiErrorReason? = null): ContentType {
    val type = try {
        request.contentType().withoutParameters()
    } catch (_: BadContentTypeFormatException) {
        null
    }
    return type?.takeIf { it in allowed } ?: throw ApiException(
        HttpStatusCode.UnsupportedMediaType,
        ApiErrorCode.UNSUPPORTED_MEDIA_TYPE,
        defaultMessage(ApiErrorCode.UNSUPPORTED_MEDIA_TYPE),
        reason = reason,
    )
}

internal fun badRequest(message: String, reason: ApiErrorReason? = null): Nothing =
    throw ApiException(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST, message, reason = reason)

internal fun notFound(): Nothing =
    throw ApiException(HttpStatusCode.NotFound, ApiErrorCode.NOT_FOUND, defaultMessage(ApiErrorCode.NOT_FOUND))

/**
 * Returns the normalized value.
 *
 * @param code for the error of a wrong value
 */
internal fun <T : Any> Validation<T>.orBadRequest(code: ApiErrorCode = ApiErrorCode.BAD_REQUEST): T = when (this) {
    is Validation.Valid -> value
    is Validation.Invalid -> {
        val refusal = toRefusal()
        throw ApiException(HttpStatusCode.BadRequest, code, toString(), reason = refusal.reason?.toApi(), values = refusal.toApiValues())
    }
}
