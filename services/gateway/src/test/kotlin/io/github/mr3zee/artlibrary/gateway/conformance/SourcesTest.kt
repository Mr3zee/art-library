package io.github.mr3zee.artlibrary.gateway.conformance

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.common.TrustedProxies
import io.github.mr3zee.artlibrary.gateway.FakeSessions
import io.github.mr3zee.artlibrary.gateway.GatewayConfig
import io.github.mr3zee.artlibrary.gateway.ProxyWarning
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

private const val CLIENT = "203.0.113.9"

/** The source of a request that comes over a real connection. */
class SourcesTest {
    private class Accounts : FakeSessions() {
        val sources = CopyOnWriteArrayList<Pair<String, String>>()

        private fun add(source: RequestSource) {
            sources += source.address to source.site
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
        assertEquals(3, accounts.sources.size)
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

    @Test
    fun warnsOneTimeAboutProxyWithoutConfiguration() {
        fun warnings(proxies: TrustedProxies, vararg headers: Pair<String, String>) =
            loggedEvents { sources(proxies, *headers) }.map { it.formattedMessage }.filter { "GATEWAY_TRUSTED_PROXIES" in it }

        // `sources` sends three requests.
        val message = warnings(TrustedProxies.NONE, "X-Forwarded-For" to CLIENT).single()
        assertFalse(CLIENT in message || LOOPBACK in message, message)
        assertEquals(emptyList(), warnings(TrustedProxies.NONE))
        assertEquals(emptyList(), warnings(proxies(LOOPBACK), "X-Forwarded-For" to CLIENT))
    }

    @Test
    fun warnsOnlyAboutPrivateAddresses() {
        fun warnings(vararg peers: String) = loggedEvents {
            val warning = ProxyWarning(TrustedProxies.NONE)
            peers.forEach { warning.check(InetAddress.getByName(it)) }
        }.size
        assertEquals(0, warnings("203.0.113.1", "2001:db8::1", "172.32.0.1"))
        for (peer in listOf("127.0.0.1", "10.1.1.1", "172.18.0.1", "192.168.1.1", "100.64.0.1", "::1", "fd00::1", "fe80::1")) {
            assertEquals(1, warnings("203.0.113.1", peer, peer), peer)
        }
    }

    @Test
    fun rejectsWrongConfiguration() {
        val message = assertFailsWith<StartupException> { proxies("caddy") }.message.orEmpty()
        assertContains(message, "GATEWAY_TRUSTED_PROXIES")
    }
}
