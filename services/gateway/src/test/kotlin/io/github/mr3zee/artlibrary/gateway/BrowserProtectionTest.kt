package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.request
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class BrowserProtectionTest {
    /** Each route that changes data. */
    private val changes = listOf(
        "POST auth/register", "POST auth/login", "POST auth/logout", "PUT auth/profile", "PUT auth/password",
        "POST auth/invites", "POST library/items", "PUT library/items/i/place", "DELETE library/items/i",
        "PUT library/items/i/status", "PUT library/items/i/format", "POST library/items/i/reads",
        "PUT library/reads/r", "DELETE library/reads/r", "POST library/shelves", "PUT library/shelves/s/name",
        "PUT library/shelves/s/index", "PUT library/shelves/s/items", "DELETE library/shelves/s",
        "POST library/statuses", "PUT library/statuses/s", "DELETE library/statuses/s?replacement=READ",
        "POST books/import", "POST books/manual", "PUT books/manual/e", "POST covers",
    )
    private val reads = listOf("auth/me", "library", "books/lookup?isbn=1", "books/search?query=a", "covers/k")

    // The fakes also check that no request reaches a service.
    @Test
    fun rejectsChangesFromOtherSites() = testGateway(accounts = unused()) {
        for (change in changes) for (site in listOf("cross-site", "same-site", "new-value")) {
            val (method, path) = change.split(' ')
            val response = client.request("/api/v1/$path") {
                this.method = HttpMethod(method)
                signedIn()
                header("Sec-Fetch-Site", site)
            }
            response.assertError(HttpStatusCode.Forbidden, ApiErrorCode.FORBIDDEN)
            assertEquals(emptyList(), response.setCookies(), change)
        }
    }

    @Test
    fun acceptsOwnPagesAndClientsWithoutTheHeader() = testGateway(accounts = unused()) {
        for (site in listOf("same-origin", "none", null)) {
            val response = client.request("/api/v1/auth/logout") {
                method = HttpMethod.Post
                site?.let { header("Sec-Fetch-Site", it) }
            }
            assertEquals(HttpStatusCode.NoContent, response.status)
        }
    }

    @Test
    fun acceptsReadsFromOtherSites() = testGateway {
        assertEquals(
            HttpStatusCode.OK,
            client.get("/api/v1/health") { header("Sec-Fetch-Site", "cross-site") }.status,
        )
    }

    @Test
    fun needsSession() = testGateway(accounts = unused()) {
        val open = setOf("POST auth/register", "POST auth/login", "POST auth/logout")
        for (route in changes - open + reads.map { "GET $it" }) {
            val (method, path) = route.split(' ')
            val response = client.request("/api/v1/$path") { this.method = HttpMethod(method) }
            response.assertError(HttpStatusCode.Unauthorized, ApiErrorCode.UNAUTHENTICATED)
            assertEquals(emptyList(), response.setCookies(), route)
        }
    }

    @Test
    fun setsSecurityHeaders() = testGateway {
        for (path in listOf("/api/v1/health", "/api/v1/nothing", "/api/v1/library")) {
            val headers = client.get(path) { header(HttpHeaders.Origin, "https://other.example") }.headers
            assertEquals("nosniff", headers["X-Content-Type-Options"], path)
            assertEquals("DENY", headers["X-Frame-Options"], path)
            assertEquals("default-src 'none'; frame-ancestors 'none'", headers["Content-Security-Policy"], path)
            assertEquals(listOf("no-store"), headers.getAll(HttpHeaders.CacheControl), path)
            assertNull(headers[HttpHeaders.AccessControlAllowOrigin], path)
        }
    }
}
