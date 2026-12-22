package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.http.URLDecodeException
import io.ktor.http.decodeURLPart
import io.ktor.server.application.createApplicationPlugin
import io.ktor.server.request.httpMethod
import io.ktor.server.request.path

private val safeMethods = setOf(HttpMethod.Get, HttpMethod.Head)
private val ownSites = setOf("same-origin", "none")

/** Rejects a change that a page of another site sends. A request without `Sec-Fetch-Site` isn't from a new browser. */
internal val CrossSiteProtection = createApplicationPlugin("CrossSiteProtection") {
    onCall { call ->
        if (call.request.httpMethod in safeMethods) return@onCall
        val sites = call.request.headers.getAll("Sec-Fetch-Site").orEmpty()
        if (sites.any { it !in ownSites }) {
            throw ApiException(HttpStatusCode.Forbidden, ApiErrorCode.FORBIDDEN, "Another site sent this request.")
        }
    }
}

/** An answer of the API is never a page, so it can load nothing. */
private const val API_POLICY = "default-src 'none'; frame-ancestors 'none'"

// TODO(WP6): limit the sources of scripts, styles, images, and fonts when the gateway image has the web app.
private const val PAGE_POLICY = "base-uri 'self'; object-src 'none'; frame-ancestors 'none'"

internal val SecurityHeaders = createApplicationPlugin("SecurityHeaders") {
    onCall { call ->
        val policy = if (isApiPath(call.request.path())) API_POLICY else PAGE_POLICY
        call.response.headers.run {
            append("Content-Security-Policy", policy)
            append("Cross-Origin-Opener-Policy", "same-origin")
            append("Cross-Origin-Resource-Policy", "same-origin")
            append("Permissions-Policy", "camera=(), geolocation=(), microphone=()")
            append("Referrer-Policy", "same-origin")
            append("X-Content-Type-Options", "nosniff")
            append("X-Frame-Options", "DENY")
        }
    }
    onCallRespond { call ->
        if (isApiPath(call.request.path()) && HttpHeaders.CacheControl !in call.response.headers) {
            call.response.headers.append(HttpHeaders.CacheControl, "no-store")
        }
    }
}

internal fun isApiPath(path: String): Boolean = firstSegment(path) == "api"

/** Returns the first segment as the routing reads it: without empty segments, and decoded. */
internal fun firstSegment(path: String): String? {
    val segment = path.split('/').firstOrNull { it.isNotEmpty() } ?: return null
    return try {
        segment.decodeURLPart()
    } catch (_: URLDecodeException) {
        // The routing rejects it.
        segment
    }
}
