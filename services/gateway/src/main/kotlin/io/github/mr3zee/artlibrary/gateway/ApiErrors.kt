package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.gateway.auth.SessionCookie
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.serialization.kotlinx.json.json
import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.install
import io.ktor.server.http.content.HttpStatusCodeContent
import io.ktor.server.plugins.BadRequestException
import io.ktor.server.plugins.PayloadTooLargeException
import io.ktor.server.plugins.UnsupportedMediaTypeException
import io.ktor.server.plugins.contentnegotiation.ContentNegotiation
import io.ktor.server.plugins.statuspages.StatusPages
import io.ktor.server.request.ContentTransformationException
import io.ktor.server.request.httpMethod
import io.ktor.server.response.respond
import io.ktor.server.routing.RoutingRoot
import io.ktor.util.AttributeKey
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.Json
import org.slf4j.LoggerFactory
import java.io.IOException

private val log = LoggerFactory.getLogger("io.github.mr3zee.artlibrary.gateway.ApiErrors")

/**
 * Ends the request with an error response.
 *
 * @param message for `curl` and for the log. The app makes its sentence from the other values.
 */
internal class ApiException(
    val status: HttpStatusCode,
    val code: ApiErrorCode,
    message: String,
    cause: Throwable? = null,
    val reason: ApiErrorReason? = null,
    val values: ApiErrorValues? = null,
) : Exception(message, cause) {
    override val message: String = message
}

internal val apiJson = Json {
    encodeDefaults = true
    // `null` for a property with a default value is the same as an absent property.
    coerceInputValues = true
}

/** Makes every error response a JSON [ApiError]. An error that ends the session also deletes [cookie]. */
internal fun Application.installApiErrors(cookie: SessionCookie) {
    monitor.subscribe(RoutingRoot.RoutingCallStarted) { it.attributes.put(routeKey, it.route.parent.toString()) }
    install(ContentNegotiation) { json(apiJson) }
    install(StatusPages) {
        exception<ApiException> { call, e ->
            if (call.response.isCommitted) call.failBrokenAnswer(e)
            // A friend who is offline isn't a failure of this instance. With a cause, a service failed.
            val isFriendOffline = e.code == ApiErrorCode.FRIEND_OFFLINE && e.cause == null
            if (e.status.value >= 500 && !isFriendOffline) {
                log.warn("{} failed: {}", call.loggedRequest(), e.status, e)
            }
            if (e.code == ApiErrorCode.UNAUTHENTICATED && cookie.isIn(call)) cookie.delete(call)
            call.respond(e.status, ApiError(e.code, e.message, e.reason, e.values))
        }
        exception<BadRequestException> { call, e ->
            // The JSON reader wraps the exception of a body that is too large.
            if (generateSequence<Throwable>(e) { it.cause }.any { it is PayloadTooLargeException }) {
                call.respondPayloadTooLarge()
            } else {
                call.respondError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
            }
        }
        exception<PayloadTooLargeException> { call, _ -> call.respondPayloadTooLarge() }
        exception<ContentTransformationException> { call, _ -> call.respondUnsupportedMediaType() }
        exception<UnsupportedMediaTypeException> { call, _ -> call.respondUnsupportedMediaType() }
        exception<Throwable> { call, e ->
            if (e is CancellationException || e is BrokenAnswerException) throw e
            if (call.response.isCommitted) call.failBrokenAnswer(e)
            log.error("{} failed", call.loggedRequest(), e)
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

/** The response stopped in the middle, and the log has the reason. `limitRequestTime` ends the exception. */
internal class BrokenAnswerException(cause: Throwable) : Exception(cause)

/**
 * Logs a failure after the start of the response. Ktor must not see the exception, because it logs the complete path.
 * `protectBodiesInParts` closes the connection, because the body of the response isn't complete.
 */
internal fun ApplicationCall.failBrokenAnswer(e: Throwable): Nothing {
    // With an IOException, the browser closed the connection.
    if (e !is IOException) {
        if (e is ApiException) log.warn("{} stopped in the middle of the answer", loggedRequest(), e)
        else log.error("{} stopped in the middle of the answer", loggedRequest(), e)
    }
    throw BrokenAnswerException(e)
}

private val routeKey = AttributeKey<String>("RouteTemplate")

/**
 * The method and the template of the route, for example `GET /api/v1/covers/{key}`. The path itself has IDs, and an ID with
 * the time shows for example a visit (P-049). The browser selects the method, so an unknown one doesn't appear.
 */
internal fun ApplicationCall.loggedRequest(): String {
    val method = request.httpMethod.takeIf { it in HttpMethod.DefaultMethods }?.value ?: "Another method"
    return "$method ${attributes.getOrNull(routeKey) ?: "without a route"}"
}

private suspend fun ApplicationCall.respondUnsupportedMediaType() =
    respondError(HttpStatusCode.UnsupportedMediaType, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE)

private val largeBodyKey = AttributeKey<ApiError>("AnswerToALargeBody")

/** A body over the limit of the route gets the answer [error]. Without this call, the answer has only the general code. */
internal fun ApplicationCall.answerLargeBodyWith(error: ApiError) = attributes.put(largeBodyKey, error)

private suspend fun ApplicationCall.respondPayloadTooLarge() = respond(
    HttpStatusCode.PayloadTooLarge,
    attributes.getOrNull(largeBodyKey) ?: ApiError(ApiErrorCode.PAYLOAD_TOO_LARGE, defaultMessage(ApiErrorCode.PAYLOAD_TOO_LARGE)),
)

private suspend fun ApplicationCall.respondError(status: HttpStatusCode, code: ApiErrorCode) =
    respond(status, ApiError(code, defaultMessage(code)))

/** The text for `curl` and for the log when the code that reports the error has no better text. */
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
    ApiErrorCode.EDITION_NOT_FOUND -> "This edition doesn't exist."
    ApiErrorCode.PAYLOAD_TOO_LARGE -> "The request is too large."
    ApiErrorCode.INVALID_CREDENTIALS -> "The user name or the password is wrong."
    ApiErrorCode.WRONG_PASSWORD -> "The current password is wrong."
    ApiErrorCode.USER_NAME_TAKEN -> "Another account has this user name."
    ApiErrorCode.REGISTRATION_CLOSED -> "This instance doesn't accept new accounts."
    ApiErrorCode.INVALID_INVITE -> "The invite code isn't valid. Ask for a new code."
    ApiErrorCode.INVALID_PASSWORD_LINK -> "This link isn't valid any more. Ask your administrator for a new one."
    ApiErrorCode.INVALID_COVER -> "The file isn't a valid image."
    ApiErrorCode.COVER_NOT_FOUND -> "The cover doesn't exist. Upload it again."
    ApiErrorCode.PLATFORM_CODE_USED -> "Another platform of yours has this code."
    ApiErrorCode.EXPORT_TOO_LARGE -> "Your pictures are too large for one copy."
    ApiErrorCode.WINGS_CHANGED -> "Your rooms changed. Try again."
    ApiErrorCode.ALREADY_IN_LIBRARY -> "You have this book already."
    ApiErrorCode.ITEM_HAS_READS -> "This book has a read, a rating, or a review, so it can't move to the cart."
    ApiErrorCode.ITEM_NOT_IN_LIBRARY -> "This book is on the cart. Move it to a shelf first."
    ApiErrorCode.ITEM_NOT_NEW -> "Only a new item on the cart can go away at once. Put this one into the crate."
    ApiErrorCode.SHELF_CHANGED -> "The books on the shelf changed. Try again."
    ApiErrorCode.SHELF_NOT_DELETABLE -> "This shelf can't be deleted."
    ApiErrorCode.CUSTOM_STATUS_LIMIT -> "You have the maximum number of your own statuses. Delete one first."
    ApiErrorCode.CRATE_CHANGED -> "The books in the crate changed. Look at them before you try again."
    ApiErrorCode.CRATE_FULL -> "The crate is full. Empty it, or take a book out."
    ApiErrorCode.DELIVERY_CHANGED -> "The delivery changed. Look at it before you try again."
    ApiErrorCode.DELIVERY_SEARCHING -> "The search for this delivery isn't complete."
    ApiErrorCode.DELIVERY_FULL -> "Your deliveries have no space for this list. Unpack one first."
    ApiErrorCode.ITEM_CHANGED -> "This changed on another device. Look at it before you try again."
    ApiErrorCode.OLD_SHELVES_CHANGED -> "The labels on the ring changed. Look at them before you try again."
    ApiErrorCode.OLD_SHELF_LIMIT -> "The ring is full. Throw an old label away first."
    ApiErrorCode.CUT_STATUSES_CHANGED -> "The cut ribbons changed. Look at them before you try again."
    ApiErrorCode.CUT_STATUS_LIMIT -> "You have the maximum number of cut ribbons. Throw one away first."
    ApiErrorCode.CROSSED_OUT_LIMIT -> "The card has too many crossed-out lines. Rub one of them out first."
    ApiErrorCode.INVALID_ADDRESS -> "This isn't a valid address of a friend."
    ApiErrorCode.ALREADY_FRIENDS -> "You are friends already."
    ApiErrorCode.ADDRESS_BLOCKED -> "You block this address. Remove the block first."
    ApiErrorCode.FEDERATION_NOT_ALLOWED -> "Your administrator doesn't allow contact with this library."
    ApiErrorCode.LOCK_CHANGED -> "The lock changed again. Compare the new key before you continue."
    ApiErrorCode.INVITE_USED -> "Somebody used this invite link already, so you can't revoke it."
    ApiErrorCode.SOURCE_NOT_CONFIGURED -> "This instance doesn't use this book source."
    ApiErrorCode.NOT_FRIENDS -> "This door doesn't open."
    ApiErrorCode.FRIEND_PAUSED -> "This library isn't open at the moment."
    ApiErrorCode.FRIEND_OFFLINE -> "Nobody answers the door. Try again later."
    ApiErrorCode.FRIEND_INCOMPATIBLE -> "This library speaks an older language. Its administrator must update it."
    ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE -> "This library is too large for a visit."
    ApiErrorCode.FRIEND_LIBRARY_CHANGED -> "This library changed during the visit. Open it again."
    ApiErrorCode.FRIEND_LOCK_CHECK -> "This library has a new lock. We check it now. Try again in some hours."
    ApiErrorCode.INTERNAL, ApiErrorCode.UNKNOWN -> "The server has an internal error."
}
