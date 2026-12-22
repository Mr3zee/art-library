package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.auth.ChangePasswordRequest
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.domain.FIRST_SHELF_NAME
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.seconds

/** The rules of accounts. The library service has the same rules. */
class MemoryAuthApiTest {
    private val clock = TestClock()

    private fun gateway(mode: RegistrationMode, seed: MemorySeed = MemorySeed.EMPTY) =
        InMemoryGateway(seed, registrationMode = mode, clock = clock)

    private fun request(userName: String, inviteCode: String? = null) =
        RegisterRequest(userName, "correct horse", " Name ", inviteCode)

    @Test
    fun firstAccountIsAdministratorInEveryMode() = runTest {
        for (mode in RegistrationMode.entries) {
            val gateway = gateway(mode)
            assertFalse(gateway.auth.instance().hasAccounts)

            val account = gateway.auth.register(request("ann"))
            assertEquals(AccountRole.ADMINISTRATOR, account.role)
            assertEquals("Name", account.displayName)
            assertEquals(account, gateway.auth.me())
            assertTrue(gateway.auth.instance().hasAccounts)
        }
    }

    @Test
    fun newAccountHasOneEmptyShelf() = runTest {
        val gateway = gateway(RegistrationMode.OPEN)
        gateway.auth.register(request("ann"))
        val library = gateway.library.getLibrary()
        assertEquals(listOf(FIRST_SHELF_NAME), library.shelves.map { it.name })
        assertEquals(0, library.items.size + library.cart.size + library.customStatuses.size)
    }

    @Test
    fun rejectsTakenUserName() = runTest {
        val auth = gateway(RegistrationMode.OPEN).auth
        auth.register(request("ann"))
        assertError(409, ApiErrorCode.USER_NAME_TAKEN) { auth.register(request("ann")) }
        assertEquals(AccountRole.MEMBER, auth.register(request("bob")).role)
    }

    @Test
    fun rejectsWrongValues() = runTest {
        val auth = gateway(RegistrationMode.OPEN).auth
        assertError(400, ApiErrorCode.BAD_REQUEST) { auth.register(request("Ann")) }
        assertError(400, ApiErrorCode.BAD_REQUEST) { auth.register(request("ann").copy(password = "short")) }
        assertError(400, ApiErrorCode.BAD_REQUEST) { auth.register(request("ann").copy(displayName = " ")) }
        assertFalse(auth.instance().hasAccounts)
    }

    @Test
    fun rejectsRegistrationWhenClosed() = runTest {
        val auth = gateway(RegistrationMode.CLOSED).auth
        auth.register(request("ann"))
        assertError(403, ApiErrorCode.REGISTRATION_CLOSED) { auth.register(request("bob")) }
    }

    @Test
    fun inviteWorksForOneRegistration() = runTest {
        val auth = gateway(RegistrationMode.INVITE).auth
        auth.register(request("ann"))
        val code = auth.createInvite().code

        assertError(404, ApiErrorCode.INVALID_INVITE) { auth.register(request("bob")) }
        assertError(404, ApiErrorCode.INVALID_INVITE) { auth.register(request("bob", "wrong")) }
        // A registration that fails doesn't use the code.
        assertError(409, ApiErrorCode.USER_NAME_TAKEN) { auth.register(request("ann", code)) }

        assertEquals("bob", auth.register(request("bob", code)).userName)
        assertError(404, ApiErrorCode.INVALID_INVITE) { auth.register(request("cat", code)) }
    }

    @Test
    fun inviteExpiresAfterSevenDays() = runTest {
        val auth = gateway(RegistrationMode.INVITE).auth
        auth.register(request("ann"))
        val first = auth.createInvite()
        assertEquals(clock.now() + 7.days, first.expiresAt)
        clock.advance(7.days)
        assertError(404, ApiErrorCode.INVALID_INVITE) { auth.register(request("bob", first.code)) }
    }

    @Test
    fun onlyAdministratorCreatesInvite() = runTest {
        val auth = gateway(RegistrationMode.OPEN).auth
        auth.register(request("ann"))
        auth.register(request("bob"))
        assertError(403, ApiErrorCode.FORBIDDEN) { auth.createInvite() }
    }

    @Test
    fun signsInAndOut() = runTest {
        val gateway = InMemoryGateway(signedIn = false)
        val auth = gateway.auth
        assertError(401, ApiErrorCode.UNAUTHENTICATED) { auth.me() }
        assertError(401, ApiErrorCode.UNAUTHENTICATED) { gateway.library.getLibrary() }
        assertError(401, ApiErrorCode.UNAUTHENTICATED) { gateway.books.search("dune") }

        for (request in listOf(LoginRequest("nobody", "x"), LoginRequest(InMemoryGateway.DEMO_USER_NAME, "x"))) {
            assertError(401, ApiErrorCode.INVALID_CREDENTIALS) { auth.login(request) }
        }
        val account = auth.login(LoginRequest(InMemoryGateway.DEMO_USER_NAME, InMemoryGateway.DEMO_PASSWORD))
        assertEquals(account, auth.me())

        auth.logout()
        auth.logout()
        assertError(401, ApiErrorCode.UNAUTHENTICATED) { auth.me() }
    }

    @Test
    fun changesProfileAndPassword() = runTest {
        val auth = gateway(RegistrationMode.OPEN).auth
        auth.register(request("ann"))
        assertEquals("Ann Lee", auth.updateProfile(" Ann Lee ").displayName)
        assertEquals("Ann Lee", auth.me().displayName)
        assertError(400, ApiErrorCode.BAD_REQUEST) { auth.updateProfile("") }

        assertError(403, ApiErrorCode.WRONG_PASSWORD) { auth.changePassword(ChangePasswordRequest("x", "new password")) }
        assertError(400, ApiErrorCode.BAD_REQUEST) { auth.changePassword(ChangePasswordRequest("correct horse", "x")) }
        auth.changePassword(ChangePasswordRequest("correct horse", "new password"))
        assertError(401, ApiErrorCode.INVALID_CREDENTIALS) { auth.login(LoginRequest("ann", "correct horse")) }
        auth.login(LoginRequest("ann", "new password"))
    }

    @OptIn(ExperimentalCoroutinesApi::class)
    @Test
    fun waitsForTheDelay() = runTest {
        InMemoryGateway(delay = 2.seconds).auth.me()
        assertEquals(2_000, testScheduler.currentTime)
    }
}
