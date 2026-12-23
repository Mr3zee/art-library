package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.request
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.server.routing.HttpMethodRouteSelector
import io.ktor.server.routing.RoutingNode
import io.ktor.server.routing.getAllRoutes
import io.ktor.server.routing.path
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import io.opentelemetry.api.OpenTelemetry
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class BrowserProtectionTest {
    /** The routes that work without a session. A new route needs a session, unless this list has it. */
    private val open = setOf(
        "GET /api/v1/health", "GET /api/v1/ready", "GET /api/v1/instance", "GET /.well-known/art-library",
        "POST /api/v1/auth/register", "POST /api/v1/auth/login", "POST /api/v1/auth/logout",
    )

    private val unusedBackends =
        Backends(unused(), unused(), unused(), unused(), unused(), unused(), unused(), health = emptyMap())

    /** Each route of the gateway as `METHOD path`. A path parameter has the value `x`. */
    private val routes: List<String> by lazy {
        lateinit var nodes: List<RoutingNode>
        testApplication {
            application {
                gatewayModule(unusedBackends, testConfig, OpenTelemetry.noop())
                nodes = routing {}.getAllRoutes()
            }
            startApplication()
        }
        nodes.map { node ->
            val method = generateSequence(node) { it.parent }.firstNotNullOf { it.selector as? HttpMethodRouteSelector }.method
            "${method.value} ${node.path.replace(Regex("\\{[^}]*}"), "x")}"
        }
    }

    @Test
    fun findsAllRoutes() {
        // The number of rows in the HTTP tables of `docs/architecture.md`, the document of the instance, and the two health
        // routes. The routes of the administrator for the federation don't exist yet.
        assertEquals(50, routes.size, routes.joinToString("\n"))
        assertEquals(emptySet(), open - routes.toSet())
    }

    // The fakes also check that no request reaches a service.
    @Test
    fun rejectsChangesFromOtherSites() = testGateway(accounts = unused()) {
        for (change in routes.filter { !it.startsWith("GET ") }) for (site in listOf("cross-site", "same-site", "new-value")) {
            val (method, path) = change.split(' ')
            val response = client.request(path) {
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
        for (route in routes - open) {
            val (method, path) = route.split(' ')
            val response = client.request(path) { this.method = HttpMethod(method) }
            response.assertError(HttpStatusCode.Unauthorized, ApiErrorCode.UNAUTHENTICATED)
            assertEquals(emptyList(), response.setCookies(), route)
        }
    }

    @Test
    fun setsSecurityHeaders() = testGateway {
        val paths = listOf("/api/v1/health", "/api/v1/nothing", "/api/v1/library") +
            // The routing decodes the path and ignores empty segments.
            listOf("/%61pi/v1/auth/me", "//api/v1/auth/me", "/%61pi/v1/nothing", "/api/v1/%zz")
        for (path in paths) {
            val headers = client.get("http://localhost$path") { header(HttpHeaders.Origin, "https://other.example") }.headers
            assertEquals("nosniff", headers["X-Content-Type-Options"], path)
            assertEquals("DENY", headers["X-Frame-Options"], path)
            assertEquals("default-src 'none'; frame-ancestors 'none'", headers["Content-Security-Policy"], path)
            assertEquals(listOf("no-store"), headers.getAll(HttpHeaders.CacheControl), path)
            assertNull(headers[HttpHeaders.AccessControlAllowOrigin], path)
        }
    }
}
