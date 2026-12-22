package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.ktor.http.HttpStatusCode
import io.ktor.serialization.kotlinx.json.json
import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.install
import io.ktor.server.application.log
import io.ktor.server.http.content.HttpStatusCodeContent
import io.ktor.server.plugins.BadRequestException
import io.ktor.server.plugins.UnsupportedMediaTypeException
import io.ktor.server.plugins.contentnegotiation.ContentNegotiation
import io.ktor.server.plugins.statuspages.StatusPages
import io.ktor.server.request.ContentTransformationException
import io.ktor.server.response.respond
import kotlinx.coroutines.CancellationException

/** Ends the request with an error response. */
internal class ApiException(
    val status: HttpStatusCode,
    val code: ApiErrorCode,
    message: String,
    cause: Throwable? = null,
) : Exception(message, cause) {
    override val message: String = message
}

/** Makes every error response a JSON [ApiError]. */
internal fun Application.installApiErrors() {
    install(ContentNegotiation) { json() }
    install(StatusPages) {
        exception<ApiException> { call, e -> call.respond(e.status, ApiError(e.code, e.message)) }
        exception<BadRequestException> { call, _ ->
            call.respondError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        }
        exception<ContentTransformationException> { call, _ -> call.respondUnsupportedMediaType() }
        exception<UnsupportedMediaTypeException> { call, _ -> call.respondUnsupportedMediaType() }
        exception<Throwable> { call, e ->
            if (e is CancellationException) throw e
            call.application.log.error("Unexpected error", e)
            call.respondError(HttpStatusCode.InternalServerError, ApiErrorCode.INTERNAL)
        }

        // Ktor answers a request without a matching route with a bare status code.
        // A response with a body comes from a route and stays as it is.
        status(HttpStatusCode.NotFound) {
            if (content is HttpStatusCodeContent) call.respondError(it, ApiErrorCode.NOT_FOUND)
        }
        status(HttpStatusCode.MethodNotAllowed) {
            if (content is HttpStatusCodeContent) call.respondError(it, ApiErrorCode.METHOD_NOT_ALLOWED)
        }
        status(HttpStatusCode.UnsupportedMediaType) {
            if (content is HttpStatusCodeContent) call.respondUnsupportedMediaType()
        }
    }
}

private suspend fun ApplicationCall.respondUnsupportedMediaType() =
    respondError(HttpStatusCode.UnsupportedMediaType, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE)

private suspend fun ApplicationCall.respondError(status: HttpStatusCode, code: ApiErrorCode) =
    respond(status, ApiError(code, defaultMessage(code)))

/** The text for the user when the code that reports the error has no better text. */
internal fun defaultMessage(code: ApiErrorCode): String = when (code) {
    ApiErrorCode.BAD_REQUEST -> "The request isn't valid."
    ApiErrorCode.UNAUTHENTICATED -> "Sign in first."
    ApiErrorCode.FORBIDDEN -> "You don't have access."
    ApiErrorCode.NOT_FOUND -> "This doesn't exist."
    ApiErrorCode.METHOD_NOT_ALLOWED -> "This address doesn't support the HTTP method."
    ApiErrorCode.CONFLICT -> "The change conflicts with the current data."
    ApiErrorCode.UNSUPPORTED_MEDIA_TYPE -> "The server doesn't support this content type."
    ApiErrorCode.TOO_MANY_REQUESTS -> "Too many requests. Try again later."
    ApiErrorCode.SERVICE_UNAVAILABLE -> "A part of the library isn't available. Try again later."
    ApiErrorCode.INVALID_ISBN -> "The ISBN isn't valid."
    ApiErrorCode.EDITION_NOT_FOUND -> "No edition has this ISBN."
    ApiErrorCode.INTERNAL, ApiErrorCode.UNKNOWN -> "The server has an internal error."
}
