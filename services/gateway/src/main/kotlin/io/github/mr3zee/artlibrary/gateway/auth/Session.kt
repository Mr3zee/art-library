package io.github.mr3zee.artlibrary.gateway.auth

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.Account
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.gateway.ApiException
import io.github.mr3zee.artlibrary.gateway.defaultMessage
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.github.mr3zee.artlibrary.gateway.limitUnknownSession
import io.github.mr3zee.artlibrary.gateway.source
import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.URLDecodeException
import io.ktor.http.renderSetCookieHeader
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.createRouteScopedPlugin
import io.ktor.server.application.install
import io.ktor.server.routing.Route
import io.ktor.server.routing.RouteSelector
import io.ktor.server.routing.RouteSelectorEvaluation
import io.ktor.server.routing.RoutingResolveContext
import io.ktor.util.AttributeKey
import kotlin.time.Duration
import kotlin.time.Duration.Companion.days

/** The cookie that holds the session token. The rules are in `docs/architecture.md`. */
internal class SessionCookie(private val secure: Boolean) {
    fun isIn(call: ApplicationCall): Boolean = NAME in call.request.cookies.rawCookies

    fun read(call: ApplicationCall): String? = try {
        call.request.cookies[NAME]?.ifEmpty { null }
    } catch (_: URLDecodeException) {
        null
    }

    fun set(call: ApplicationCall, token: String) = append(call, token, maxAge = 30.days)

    fun delete(call: ApplicationCall) = append(call, "", maxAge = Duration.ZERO)

    private fun append(call: ApplicationCall, value: String, maxAge: Duration) {
        val cookie = renderSetCookieHeader(
            name = NAME,
            value = value,
            maxAge = maxAge.inWholeSeconds.toInt(),
            path = "/api",
            secure = secure,
            httpOnly = true,
            extensions = mapOf("SameSite" to "Strict"),
            // `response.cookies` adds an attribute of Ktor with the encoding.
            includeEncoding = false,
        )
        call.response.headers.append(HttpHeaders.SetCookie, cookie)
    }

    companion object {
        const val NAME = "art_library_session"
    }
}

internal class Session(val token: String, val account: Account)

private val sessionKey = AttributeKey<Session>("Session")

/** The session of a request to a route inside [withSession]. */
internal val ApplicationCall.session: Session get() = attributes[sessionKey]

/** The ID of the account that sends the request. Only for a route inside [withSession]. */
internal val ApplicationCall.accountId: String get() = session.account.id

/** Adds routes that need a session. A request without a valid session gets the error `UNAUTHENTICATED`. */
internal fun Route.withSession(accounts: AccountService, cookie: SessionCookie, build: Route.() -> Unit) {
    val route = createChild(SessionRouteSelector())
    route.install(
        createRouteScopedPlugin("Session") {
            onCall { call -> call.attributes.put(sessionKey, call.resolveSession(accounts, cookie.read(call))) }
        },
    )
    route.build()
}

/**
 * Adds routes for administrators. Use it inside [withSession]. `library` returns the role with each session, so a changed role has an
 * effect at once. Each other account gets the same error for each route and each body, before the gateway reads the body.
 */
internal fun Route.withAdministrator(build: Route.() -> Unit) {
    val route = createChild(AdministratorRouteSelector())
    route.install(
        createRouteScopedPlugin("Administrator") {
            onCall { call ->
                if (call.session.account.role != AccountRole.ADMINISTRATOR) {
                    throw ApiException(HttpStatusCode.Forbidden, ApiErrorCode.FORBIDDEN, defaultMessage(ApiErrorCode.FORBIDDEN))
                }
            }
        },
    )
    route.build()
}

private suspend fun ApplicationCall.resolveSession(accounts: AccountService, token: String?): Session {
    if (token == null) {
        throw ApiException(
            HttpStatusCode.Unauthorized,
            ApiErrorCode.UNAUTHENTICATED,
            defaultMessage(ApiErrorCode.UNAUTHENTICATED),
        )
    }
    val response = limitUnknownSession(token) {
        grpcCall {
            accounts.resolveSession(
                ResolveSessionRequest {
                    sessionToken = token
                    source = this@resolveSession.source.toProto()
                },
            )
        }
    }
    return Session(token, response.account.toApi())
}

private class AdministratorRouteSelector : RouteSelector() {
    override suspend fun evaluate(context: RoutingResolveContext, segmentIndex: Int) =
        RouteSelectorEvaluation.Transparent

    override fun toString() = "(administrator)"
}

private class SessionRouteSelector : RouteSelector() {
    override suspend fun evaluate(context: RoutingResolveContext, segmentIndex: Int) =
        RouteSelectorEvaluation.Transparent

    override fun toString() = "(session)"
}
