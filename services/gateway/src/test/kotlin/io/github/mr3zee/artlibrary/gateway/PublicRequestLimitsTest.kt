package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.common.RequestSource
import io.github.mr3zee.artlibrary.library.v1.AccountRole
import io.github.mr3zee.artlibrary.library.v1.AuthenticateRequest
import io.github.mr3zee.artlibrary.library.v1.AuthenticateResponse
import io.github.mr3zee.artlibrary.library.v1.EndSessionRequest
import io.github.mr3zee.artlibrary.library.v1.EndSessionResponse
import io.github.mr3zee.artlibrary.library.v1.RegisterRequest
import io.github.mr3zee.artlibrary.library.v1.RegisterResponse
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.request
import io.ktor.client.statement.HttpResponse
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes
import kotlin.time.TestTimeSource

class PublicRequestLimitsTest {
    private val time = TestTimeSource()
    private val stranger = RequestSource("stranger", "stranger")

    private fun limits(maxKeys: Int = 10_000) = PublicRequestLimits(time = time, maxKeys = maxKeys)

    private fun PublicRequestLimits.use(source: RequestSource, count: Int) = (1..count).count { tryAcquire(source) }

    private suspend fun PublicRequestLimits.session(token: String, status: HttpStatusCode? = null) =
        limitUnknownSession(stranger, token) {
            if (status != null) throw ApiException(status, ApiErrorCode.UNAUTHENTICATED, "text")
        }

    @Test
    fun limitsRequestsOfOneSource() {
        val limits = limits()
        assertEquals(300, limits.use(stranger, 400))
        assertTrue(limits.tryAcquire(RequestSource("home", "home")))
        time += 200.milliseconds
        assertEquals(1, limits.use(stranger, 2))
        time += 60.minutes
        assertEquals(300, limits.use(stranger, 400))
    }

    @Test
    fun limitsRequestsOfOneSite() {
        val limits = limits()
        assertEquals(1_500, (1..10).sumOf { limits.use(RequestSource("network $it", "site"), 300) })
        assertTrue(limits.tryAcquire(RequestSource("network 1", "other")).not())
        assertTrue(limits.tryAcquire(RequestSource("network 11", "other")))
    }

    @Test
    fun unknownSessionCostsNoCallOverTheLimit() = runBlocking {
        val limits = limits()
        repeat(300) { assertFailsWith<ApiException> { limits.session("wrong $it", HttpStatusCode.Unauthorized) } }
        val error = assertFailsWith<ApiException> { limits.limitUnknownSession(stranger, "wrong") { error("A call") } }
        assertEquals(HttpStatusCode.TooManyRequests to ApiErrorCode.TOO_MANY_REQUESTS, error.status to error.code)
    }

    @Test
    fun validSessionNeverUsesTheLimit() = runBlocking {
        val limits = limits()
        repeat(1_000) { limits.session("valid") }
        // A page with 150 covers, also when each request is the first one of its session.
        (1..150).map { async { limits.session("other $it") } }.awaitAll()
        assertEquals(300, limits.use(stranger, 400))
        // A stranger at the same address reached the limit.
        repeat(1_000) { limits.session("valid") }
    }

    @Test
    fun endedSessionCounts() = runBlocking {
        val limits = limits()
        limits.session("valid")
        assertFailsWith<ApiException> { limits.session("valid", HttpStatusCode.Unauthorized) }
        assertEquals(299, limits.use(stranger, 400))
        assertEquals(HttpStatusCode.TooManyRequests, assertFailsWith<ApiException> { limits.session("valid") }.status)
    }

    @Test
    fun failureOfTheLibraryDoesNotCount() = runBlocking {
        val limits = limits()
        limits.session("valid")
        repeat(10) { assertFailsWith<ApiException> { limits.session("unknown", HttpStatusCode.ServiceUnavailable) } }
        assertFailsWith<ApiException> { limits.session("valid", HttpStatusCode.ServiceUnavailable) }
        assertEquals(300, limits.use(stranger, 400))
        limits.session("valid")
    }

    @Test
    fun memoryHasALimit() = runBlocking {
        val limits = limits(maxKeys = 10)
        repeat(100) {
            limits.tryAcquire(RequestSource("address $it", "site $it"))
            limits.session("token $it")
        }
        assertEquals(30, limits.size)
    }

    /** A stranger at the same address uses up the limit all the time. */
    @Test
    fun strangerDoesNotStopTheSignOut() {
        val ended = mutableListOf<String>()
        val accounts = object : FakeSessions() {
            override suspend fun authenticate(message: AuthenticateRequest) = AuthenticateResponse {
                account = testAccount(AccountRole.MEMBER)
                sessionToken = TOKEN
            }

            override suspend fun register(message: RegisterRequest) = RegisterResponse {
                account = testAccount(AccountRole.MEMBER)
                sessionToken = TOKEN
            }

            override suspend fun endSession(message: EndSessionRequest): EndSessionResponse {
                ended += message.sessionToken
                return EndSessionResponse {}
            }
        }
        val starts = listOf<suspend HttpClient.() -> HttpResponse>(
            { get("/api/v1/auth/me") { signedIn() } },
            { post("/api/v1/auth/login") { json("""{"userName":"ann","password":"correct horse"}""") } },
            { post("/api/v1/auth/register") { json("""{"userName":"ann","password":"correct horse","displayName":"Ann"}""") } },
        )
        for (start in starts) {
            val limits = PublicRequestLimits(burst = 1, perSecond = 0)
            ended.clear()
            testGateway(accounts = accounts, publicRequests = limits) {
                assertEquals(2, client.start().status.value / 100)
                while (limits.tryAcquire(RequestSource.UNKNOWN)) continue
                assertEquals(HttpStatusCode.OK, client.get("/api/v1/auth/me") { signedIn() }.status)
                assertEquals(HttpStatusCode.NoContent, client.post("/api/v1/auth/logout") { signedIn() }.status)
                assertEquals(listOf(TOKEN), ended)
                // The session is over, so its token has no right any more.
                assertEquals(HttpStatusCode.TooManyRequests, client.post("/api/v1/auth/logout") { signedIn() }.status)
                assertEquals(HttpStatusCode.TooManyRequests, client.get("/api/v1/auth/me") { signedIn() }.status)
                assertEquals(HttpStatusCode.TooManyRequests, client.post("/api/v1/auth/logout").status)
                assertEquals(listOf(TOKEN), ended)
            }
        }
    }

    /** Each route without a session must have the limit. The health routes have none, so that a flood can't restart the gateway. */
    @Test
    fun eachPublicRouteHasTheLimit() {
        val routes = gatewayRoutes("x")
        val limited = mutableListOf<String>()
        testGateway(publicRequests = PublicRequestLimits(burst = 0, perSecond = 0)) {
            for (route in routes) {
                val (method, path) = route.split(' ')
                val answer = client.request(path) { this.method = HttpMethod(method) }
                when (answer.status) {
                    HttpStatusCode.TooManyRequests -> {
                        answer.assertError(HttpStatusCode.TooManyRequests, ApiErrorCode.TOO_MANY_REQUESTS, "Too many attempts. Try again later.")
                        limited += route
                    }
                    HttpStatusCode.Unauthorized -> {
                        val withWrongSession = client.request(path) {
                            this.method = HttpMethod(method)
                            sessionCookie("wrong")
                        }
                        withWrongSession.assertError(HttpStatusCode.TooManyRequests, ApiErrorCode.TOO_MANY_REQUESTS)
                    }
                    else -> assertTrue(path in listOf("/api/v1/health", "/api/v1/ready"), "$route: ${answer.status}")
                }
            }
        }
        val expected = setOf(
            "GET /api/v1/instance", "POST /api/v1/auth/register", "POST /api/v1/auth/login", "POST /api/v1/auth/logout",
            "POST /api/v1/auth/password-link", "GET /.well-known/art-library",
        )
        assertEquals(expected, limited.toSet())
        assertFalse(routes.isEmpty())
    }
}
