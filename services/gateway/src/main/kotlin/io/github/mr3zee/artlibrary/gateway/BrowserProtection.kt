package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.gateway.friends.INSTANCE_DOCUMENT_PATH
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

/**
 * The page of the web app loads everything from the gateway, with these exceptions:
 * - The app puts the variables of the design in a `<style>` element. No element needs a `style` attribute in HTML,
 *   because React sets styles from the script.
 * - The app draws the textures to `blob:` images, and their sources are `data:` images.
 */
private val PAGE_POLICY = listOf(
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "style-src-attr 'none'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
).joinToString("; ")

internal val SecurityHeaders = createApplicationPlugin("SecurityHeaders") {
    onCall { call ->
        val policy = if (isDataPath(call.request.path())) API_POLICY else PAGE_POLICY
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
        if (isDataPath(call.request.path()) && HttpHeaders.CacheControl !in call.response.headers) {
            call.response.headers.append(HttpHeaders.CacheControl, "no-store")
        }
    }
}

private fun isDataPath(path: String): Boolean = isApiPath(path) || path == INSTANCE_DOCUMENT_PATH

internal fun isApiPath(path: String): Boolean = firstSegment(path) == "api"

/** Returns the first segment as the routing reads it. */
internal fun firstSegment(path: String): String? = pathSegments(path).firstOrNull()

/** Returns the segments as the routing reads them: without empty segments, and decoded. */
internal fun pathSegments(path: String): List<String> = path.split('/').filter { it.isNotEmpty() }.map { segment ->
    try {
        segment.decodeURLPart()
    } catch (_: URLDecodeException) {
        // The routing rejects it.
        segment
    }
}
