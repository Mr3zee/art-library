package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.ktor.http.HttpStatusCode
import io.ktor.serialization.kotlinx.json.json
import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.application.log
import io.ktor.server.plugins.contentnegotiation.ContentNegotiation
import io.ktor.server.plugins.statuspages.StatusPages
import io.ktor.server.response.respond

internal class ApiException(val status: HttpStatusCode, val error: ApiError) : Exception(error.message)

internal fun apiException(status: HttpStatusCode, code: ApiErrorCode, message: String) =
    ApiException(status, ApiError(code, message))

/** Makes every error response a JSON [ApiError]. */
internal fun Application.installApiErrors() {
    install(ContentNegotiation) { json() }
    install(StatusPages) {
        exception<ApiException> { call, e -> call.respond(e.status, e.error) }
        exception<Throwable> { call, e ->
            call.application.log.error("Unexpected error", e)
            call.respond(
                HttpStatusCode.InternalServerError,
                ApiError(ApiErrorCode.INTERNAL, "The server has an internal error."),
            )
        }
        status(HttpStatusCode.NotFound) { call, status ->
            call.respond(status, ApiError(ApiErrorCode.NOT_FOUND, "This address doesn't exist."))
        }
    }
}
