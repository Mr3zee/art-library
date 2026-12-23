package io.github.mr3zee.artlibrary.gateway.conformance

import ch.qos.logback.classic.Level
import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.api.federation.ProxyState
import io.github.mr3zee.artlibrary.common.TrustedProxies
import io.github.mr3zee.artlibrary.gateway.FakeSessions
import io.github.mr3zee.artlibrary.gateway.GatewayConfig
import io.github.mr3zee.artlibrary.gateway.ProxyCheck
import io.github.mr3zee.artlibrary.gateway.TOKEN
import io.github.mr3zee.artlibrary.gateway.auth.SessionCookie
import io.github.mr3zee.artlibrary.gateway.loggedEvents
import io.github.mr3zee.artlibrary.gateway.testAccount
import io.github.mr3zee.artlibrary.gateway.unused
import io.github.mr3zee.artlibrary.library.v1.AccountRole
import io.github.mr3zee.artlibrary.library.v1.AuthenticateRequest
import io.github.mr3zee.artlibrary.library.v1.AuthenticateResponse
import io.github.mr3zee.artlibrary.library.v1.ChangePasswordRequest
import io.github.mr3zee.artlibrary.library.v1.ChangePasswordResponse
import io.github.mr3zee.artlibrary.library.v1.RegisterRequest
import io.github.mr3zee.artlibrary.library.v1.RegisterResponse
import io.github.mr3zee.artlibrary.library.v1.RequestSource
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionRequest
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionResponse
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.http.encodeURLParameter
import java.net.InetAddress
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpRequest.BodyPublishers
import java.net.http.HttpResponse.BodyHandlers
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.minutes
import kotlin.time.TestTimeSource

private const val CLIENT = "203.0.113.9"

/** The source of a request that comes over a real connection. */
class SourcesTest {
    private class Accounts : FakeSessions() {
        val sources = CopyOnWriteArrayList<Pair<String, String>>()

        private fun add(source: RequestSource) {
            sources += source.address to source.site
        }

        override suspend fun resolveSession(message: ResolveSessionRequest): ResolveSessionResponse {
            add(message.source)
            return super.resolveSession(message)
        }

        override suspend fun register(message: RegisterRequest): RegisterResponse {
            add(message.source)
            return RegisterResponse {
                account = testAccount(AccountRole.MEMBER)
                sessionToken = TOKEN
            }
        }

        override suspend fun authenticate(message: AuthenticateRequest): AuthenticateResponse {
            add(message.source)
            return AuthenticateResponse {
                account = testAccount(AccountRole.MEMBER)
                sessionToken = TOKEN
            }
        }

        override suspend fun changePassword(message: ChangePasswordRequest): ChangePasswordResponse {
            add(message.source)
            return ChangePasswordResponse {}
        }
    }

    private fun proxies(text: String) = GatewayConfig.fromEnvironment(Environment(mapOf("GATEWAY_TRUSTED_PROXIES" to text))).trustedProxies

    /** Sends one request to each route with a password, and returns the sources that the library gets. */
    private fun sources(proxies: TrustedProxies, vararg headers: Pair<String, String>): Set<Pair<String, String>> {
        val accounts = Accounts()
        RunningGateway(unused(), unused(), accounts, trustedProxies = proxies).use { gateway ->
            HttpClient.newHttpClient().use { http ->
                for ((method, path, body) in listOf(
                    Triple("POST", "login", """{"userName":"ann","password":"correct horse"}"""),
                    Triple("POST", "register", """{"userName":"ann","password":"correct horse","displayName":"Ann"}"""),
                    Triple("PUT", "password", """{"currentPassword":"correct horse","newPassword":"new password"}"""),
                )) {
                    val request = HttpRequest.newBuilder(URI("${gateway.url}/api/v1/auth/$path"))
                        .method(method, BodyPublishers.ofString(body))
                        .header("Content-Type", "application/json")
                        .header("Cookie", "${SessionCookie.NAME}=${TOKEN.encodeURLParameter()}")
                    headers.forEach { (name, value) -> request.header(name, value) }
                    val response = http.send(request.build(), BodyHandlers.ofString())
                    assertEquals(2, response.statusCode() / 100, "$path: ${response.body()}")
                }
            }
        }
        // The change of the password also checks the session.
        assertEquals(4, accounts.sources.size)
        return accounts.sources.toSet()
    }

    @Test
    fun withoutConfigurationTheConnectionIsTheSource() {
        assertEquals(setOf(LOOPBACK to LOOPBACK), sources(TrustedProxies.NONE))
        assertEquals(setOf(LOOPBACK to LOOPBACK), sources(TrustedProxies.NONE, "X-Forwarded-For" to CLIENT))
        assertEquals(setOf(LOOPBACK to LOOPBACK), sources(proxies("10.0.0.0/8"), "X-Forwarded-For" to CLIENT))
    }

    @Test
    fun trustedProxyNamesTheSource() {
        assertEquals(setOf(CLIENT to CLIENT), sources(proxies(LOOPBACK), "X-Forwarded-For" to "198.51.100.1, $CLIENT"))
        assertEquals(
            setOf(CLIENT to CLIENT),
            sources(proxies(LOOPBACK), "X-Forwarded-For" to "198.51.100.1", "X-Forwarded-For" to CLIENT),
        )
        assertEquals(
            setOf("2001:db8:1:2:0:0:0:0/64" to "2001:db8:1:0:0:0:0:0/48"),
            sources(proxies(LOOPBACK), "X-Forwarded-For" to "2001:db8:1:2::3"),
        )
    }

    /** Caddy and Traefik send these headers of a stranger without a change. */
    @Test
    fun otherHeadersHaveNoEffect() {
        val headers = arrayOf("Forwarded" to "for=198.51.100.1", "X-Real-IP" to "198.51.100.1", "CF-Connecting-IP" to "198.51.100.1")
        assertEquals(setOf(LOOPBACK to LOOPBACK), sources(proxies(LOOPBACK), *headers))
        assertEquals(setOf(CLIENT to CLIENT), sources(proxies(LOOPBACK), "X-Forwarded-For" to CLIENT, *headers))
    }

    /** Returns the errors about the proxy for three requests with a password. */
    private fun errors(proxies: TrustedProxies, vararg headers: Pair<String, String>): List<String> {
        val events = loggedEvents { sources(proxies, *headers) }.filter { "GATEWAY_TRUSTED_PROXIES" in it.formattedMessage }
        assertTrue(events.all { it.level == Level.ERROR })
        return events.map { it.formattedMessage }
    }

    @Test
    fun reportsProxyThatTheConfigurationDoesNotHave() {
        val message = errors(TrustedProxies.NONE, "X-Forwarded-For" to CLIENT).single()
        assertContains(message, "doesn't have this address")
        assertFalse(CLIENT in message || LOOPBACK in message, message)
        assertEquals(emptyList(), errors(TrustedProxies.NONE))
        assertEquals(emptyList(), errors(proxies(LOOPBACK), "X-Forwarded-For" to CLIENT))
    }

    @Test
    fun reportsProxyThatDoesNotNameItsClient() {
        for (headers in listOf(emptyArray(), arrayOf("X-Forwarded-For" to "$CLIENT:4711"))) {
            val message = errors(proxies(LOOPBACK), *headers).single()
            assertContains(message, "no valid address of its client")
            assertFalse(CLIENT in message || LOOPBACK in message, message)
        }
    }

    /** The health check of the container comes from the same host, without the header. */
    @Test
    fun healthCheckIsNoProblemOfTheProxy() {
        val events = loggedEvents {
            RunningGateway(unused(), unused(), Accounts(), trustedProxies = proxies(LOOPBACK)).use { gateway ->
                assertContains(URI("${gateway.url}/api/v1/health").toURL().readText(), "ok")
            }
        }
        assertEquals(emptyList(), events.filter { it.level == Level.ERROR })
    }

    @Test
    fun repeatsTheErrorWhileTheProblemLasts() {
        val time = TestTimeSource()
        val check = ProxyCheck(TrustedProxies.NONE, time)
        fun count() = loggedEvents {
            repeat(3) {
                check.reportUnknownProxy(InetAddress.getByName("10.0.0.1"))
                check.reportMissingClient()
            }
        }.size
        assertEquals(2, count())
        assertEquals(0, count())
        time += 10.minutes
        assertEquals(2, count())
    }

    /** For the administrator, see `FederationSettings.proxy`. */
    @Test
    fun showsAProblemForAnHour() {
        val time = TestTimeSource()
        val check = ProxyCheck(TrustedProxies.NONE, time)
        assertEquals(ProxyState.NO_PROBLEM, check.state)
        check.reportUnknownProxy(InetAddress.getByName("203.0.113.1"))
        assertEquals(ProxyState.NO_PROBLEM, check.state)
        check.reportMissingClient()
        assertEquals(ProxyState.CLIENT_NOT_NAMED, check.state)
        check.reportUnknownProxy(InetAddress.getByName("10.0.0.1"))
        assertEquals(ProxyState.NOT_TRUSTED, check.state)
        // A request that is too early for a log line counts too.
        time += 5.minutes
        check.reportUnknownProxy(InetAddress.getByName("10.0.0.1"))
        time += 59.minutes
        assertEquals(ProxyState.NOT_TRUSTED, check.state)
        time += 1.minutes
        assertEquals(ProxyState.NO_PROBLEM, check.state)
    }

    @Test
    fun reportsOnlyPrivateAddresses() {
        fun errors(vararg peers: String) = loggedEvents {
            val check = ProxyCheck(TrustedProxies.NONE)
            peers.forEach { check.reportUnknownProxy(InetAddress.getByName(it)) }
        }.size
        assertEquals(0, errors("203.0.113.1", "2001:db8::1", "172.32.0.1"))
        for (peer in listOf("127.0.0.1", "10.1.1.1", "172.18.0.1", "192.168.1.1", "100.64.0.1", "::1", "fd00::1", "fe80::1")) {
            assertEquals(1, errors("203.0.113.1", peer, peer), peer)
        }
    }

    @Test
    fun rejectsWrongConfiguration() {
        val message = assertFailsWith<StartupException> { proxies("caddy") }.message.orEmpty()
        assertContains(message, "GATEWAY_TRUSTED_PROXIES")
    }
}
