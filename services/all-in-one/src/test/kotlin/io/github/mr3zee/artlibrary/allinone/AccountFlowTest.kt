package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.auth.ChangePasswordRequest
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.suite.TestClock
import io.github.mr3zee.artlibrary.client.suite.assertError
import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.TrustedProxies
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.minutes

class AccountFlowTest {
    private val clock = TestClock()

    @Test
    fun administratorInvitesSecondAccount() = stackTest(RegistrationMode.INVITE) { ann ->
        assertEquals(AccountRole.ADMINISTRATOR, ann.auth.me().role)
        val bob = client()
        assertError(404, ApiErrorCode.INVALID_INVITE) { bob.register("bob") }
        val account = bob.register("bob", ann.auth.createInvite().code)
        assertEquals(AccountRole.MEMBER, account.role)
        assertEquals(account, bob.auth.me())
        assertEquals("ann", ann.auth.me().userName)
    }

    @Test
    fun oneOfTwoFirstRegistrationsBecomesAdministrator() {
        for (mode in RegistrationMode.entries) RealStack(mode).use { stack ->
            val results = runBlocking(Dispatchers.IO) {
                listOf("ann", "bob").map { name ->
                    val browser = stack.client()
                    async { runCatching { browser.register(name).role } }
                }.awaitAll()
            }
            val roles = results.mapNotNull { it.getOrNull() }
            val errors = results.mapNotNull { (it.exceptionOrNull() as GatewayException?)?.error?.code }
            val expected = when (mode) {
                RegistrationMode.OPEN -> listOf(AccountRole.ADMINISTRATOR, AccountRole.MEMBER) to emptyList()
                RegistrationMode.INVITE -> listOf(AccountRole.ADMINISTRATOR) to listOf(ApiErrorCode.INVALID_INVITE)
                RegistrationMode.CLOSED -> listOf(AccountRole.ADMINISTRATOR) to listOf(ApiErrorCode.REGISTRATION_CLOSED)
            }
            assertEquals(expected, roles.sortedByDescending { it == AccountRole.ADMINISTRATOR } to errors)
        }
    }

    @Test
    fun useOfSessionRenewsCookieAndSession() = stackTest(clock = clock) {
        RawBrowser(this).use { browser ->
            browser.signIn("ann")
            val cookie = assertNotNull(browser.cookie)
            // Two times 29 days are longer than the 30 days of a session without use.
            repeat(2) {
                clock.advance(29.days)
                val answer = browser.get("/api/v1/auth/me")
                assertEquals(200, answer.statusCode())
                assertEquals(
                    "$cookie; Max-Age=2592000; Path=/api; HttpOnly; SameSite=Strict",
                    answer.header("Set-Cookie"),
                )
            }

            clock.advance(30.days)
            assertEquals(401, browser.get("/api/v1/auth/me").statusCode())
            assertNull(browser.cookie)
        }
    }

    @Test
    fun logoutEndsOnlyItsOwnSession() = stackTest { ann ->
        RawBrowser(this).use { browser ->
            browser.signIn("ann")
            val copy = "Cookie" to assertNotNull(browser.cookie)
            assertEquals(204, browser.post("/api/v1/auth/logout", "").statusCode())
            assertNull(browser.cookie)
            // A copy of the cookie doesn't work either.
            assertEquals(401, browser.get("/api/v1/library?wing=BOOKS", copy).statusCode())
        }
        ann.auth.me()
    }

    @Test
    fun passwordChangeEndsOtherSessions() = stackTest { ann ->
        val phone = client()
        phone.auth.login(LoginRequest("ann", PASSWORD))
        phone.library.getLibrary()

        ann.auth.changePassword(ChangePasswordRequest(PASSWORD, "new password"))
        ann.auth.me()
        assertError(401, ApiErrorCode.UNAUTHENTICATED) { phone.library.getLibrary() }
        assertError(401, ApiErrorCode.INVALID_CREDENTIALS) { phone.auth.login(LoginRequest("ann", PASSWORD)) }
        phone.auth.login(LoginRequest("ann", "new password"))
    }

    @Test
    fun limitsAttemptsForOneUserName() = stackTest(clock = clock) { ann ->
        ann.register("bob")
        val stranger = client()
        repeat(10) {
            assertError(401, ApiErrorCode.INVALID_CREDENTIALS) { stranger.auth.login(LoginRequest("ann", "wrong")) }
        }
        // The correct password doesn't help, and another account can sign in.
        assertError(429, ApiErrorCode.TOO_MANY_REQUESTS) { stranger.auth.login(LoginRequest("ann", PASSWORD)) }
        stranger.auth.login(LoginRequest("bob", PASSWORD))

        clock.advance(15.minutes)
        stranger.auth.login(LoginRequest("ann", PASSWORD))
    }

    /** The test is the reverse proxy: it adds the address of its client at the end of the header. */
    @Test
    fun strangerDoesNotBlockTheSignInOfOthers() {
        val proxies = TrustedProxies.fromEnvironment("PROXIES", Environment(mapOf("PROXIES" to LOOPBACK)))
        RealStack(clock = clock, trustedProxies = proxies).use { stack ->
            RawBrowser(stack).use { browser ->
                fun signIn(name: String, password: String, forwardedFor: String) = browser.post(
                    "/api/v1/auth/login", """{"userName":"$name","password":"$password"}""", "X-Forwarded-For" to forwardedFor,
                )
                runBlocking { stack.client().register("ann") }

                // The stranger writes another address into the header of each request.
                val codes = List(110) { signIn("user$it", "wrong password", "192.0.2.$it, 203.0.113.1").statusCode() }
                assertEquals(List(30) { 401 } + List(80) { 429 }, codes)
                assertEquals(200, signIn("ann", PASSWORD, "203.0.113.2").statusCode())
                val limited = signIn("ann", PASSWORD, "203.0.113.1")
                assertEquals(429, limited.statusCode())
                assertEquals(signIn("nobody", PASSWORD, "203.0.113.1").text, limited.text)

                clock.advance(15.minutes)
                assertEquals(200, signIn("ann", PASSWORD, "203.0.113.1").statusCode())
            }
        }
    }

    @Test
    fun strangerDoesNotLockAUserOut() {
        val proxies = TrustedProxies.fromEnvironment("PROXIES", Environment(mapOf("PROXIES" to LOOPBACK)))
        RealStack(clock = clock, trustedProxies = proxies).use { stack ->
            RawBrowser(stack).use { browser ->
                fun signIn(password: String, address: String) = browser.post(
                    "/api/v1/auth/login", """{"userName":"ann","password":"$password"}""", "X-Forwarded-For" to address,
                ).statusCode()
                runBlocking { stack.client().register("ann") }
                assertEquals(200, signIn(PASSWORD, "203.0.113.2"))
                assertEquals(List(10) { 401 } + 429, List(11) { signIn("wrong password", "203.0.113.1") })
                assertEquals(200, signIn(PASSWORD, "203.0.113.2"))
                assertEquals(429, signIn(PASSWORD, "203.0.113.3"))
            }
        }
    }

    @Test
    fun accountsHaveSeparateLibraries() = stackTest { ann ->
        val bob = client()
        bob.register("bob")
        val edition = ann.books.createManual(ManualBookRequest("Shared"))
        val cart = ItemTarget(ItemPlace.Cart, 0)
        val item = ann.library.addItem(edition.id, cart).itemId
        val annLibrary = ann.library.getLibrary()

        assertError(404, ApiErrorCode.NOT_FOUND) { bob.library.removeItem(item) }
        assertError(403, ApiErrorCode.FORBIDDEN, ApiErrorReason.OTHER_CREATOR) { bob.books.updateManual(edition.id, ManualBookRequest("Stolen")) }
        assertEquals(0, bob.library.getLibrary().items.size)
        assertNotEquals(item, bob.library.addItem(edition.id, cart).itemId)
        bob.library.createShelf("Bob's shelf", 0)

        assertEquals(annLibrary, ann.library.getLibrary())
    }
}
