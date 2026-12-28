package io.github.mr3zee.artlibrary.client.suite

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.auth.ChangePasswordRequest
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.domain.AccountLimits
import io.github.mr3zee.artlibrary.domain.FIRST_SHELF_NAME
import io.github.mr3zee.artlibrary.domain.ValueName
import io.github.mr3zee.artlibrary.domain.Wing
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days

/** The rules of accounts. */
abstract class AuthApiSuite : GatewaySuite() {
    private fun request(userName: String, inviteCode: String? = null) =
        RegisterRequest(userName, "correct horse", " Name ", inviteCode)

    @Test
    fun firstAccountIsAdministratorInEveryMode() = run {
        for (mode in RegistrationMode.entries) {
            val gateway = newGateway(mode)
            assertFalse(gateway.auth.instance().hasAccounts)

            val account = gateway.auth.register(request("ann"))
            assertEquals(AccountRole.ADMINISTRATOR, account.role)
            assertEquals("Name", account.displayName)
            assertEquals(account, gateway.auth.me())
            assertTrue(gateway.auth.instance().hasAccounts)
        }
    }

    @Test
    fun newAccountHasNoRoomAndThenOneEmptyShelf() = run {
        val gateway = newGateway(RegistrationMode.OPEN)
        gateway.auth.register(request("ann"))
        assertEquals(emptyList(), gateway.wings.getWings().opened)
        gateway.wings.openWing(Wing.BOOKS)
        val library = gateway.library.getLibrary()
        assertEquals(listOf(FIRST_SHELF_NAME), library.shelves.map { it.name })
        assertEquals(0, library.items.size + library.cart.size + library.customStatuses.size)
    }

    @Test
    fun rejectsTakenUserName() = run {
        val auth = newGateway(RegistrationMode.OPEN).auth
        auth.register(request("ann"))
        assertError(409, ApiErrorCode.USER_NAME_TAKEN) { auth.register(request("ann")) }
        assertEquals(AccountRole.MEMBER, auth.register(request("bob")).role)
    }

    @Test
    fun rejectsWrongValues() = run {
        val auth = newGateway(RegistrationMode.OPEN).auth
        assertError(400, ApiErrorCode.BAD_REQUEST) { auth.register(request("Ann")) }
        val length = ApiErrorValues(ValueName.PASSWORD, min = AccountLimits.PASSWORD_MIN_LENGTH)
        assertError(400, ApiErrorCode.BAD_REQUEST, ApiErrorReason.TOO_SHORT, length) { auth.register(request("ann").copy(password = "short")) }
        assertError(400, ApiErrorCode.BAD_REQUEST) { auth.register(request("ann").copy(displayName = " ")) }
        assertFalse(auth.instance().hasAccounts)
    }

    @Test
    fun rejectsRegistrationWhenClosed() = run {
        val auth = newGateway(RegistrationMode.CLOSED).auth
        auth.register(request("ann"))
        assertError(403, ApiErrorCode.REGISTRATION_CLOSED) { auth.register(request("bob")) }
    }

    @Test
    fun inviteWorksForOneRegistration() = run {
        val auth = newGateway(RegistrationMode.INVITE).auth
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
    fun inviteExpiresAfterSevenDays() = run {
        val auth = newGateway(RegistrationMode.INVITE).auth
        auth.register(request("ann"))
        val first = auth.createInvite()
        assertEquals(clock.now() + 7.days, first.expiresAt)
        clock.advance(7.days)
        assertError(404, ApiErrorCode.INVALID_INVITE) { auth.register(request("bob", first.code)) }
    }

    @Test
    fun onlyAdministratorCreatesInvite() = run {
        val auth = newGateway(RegistrationMode.OPEN).auth
        auth.register(request("ann"))
        auth.register(request("bob"))
        assertError(403, ApiErrorCode.FORBIDDEN) { auth.createInvite() }
    }

    @Test
    fun signsInAndOut() = run {
        val gateway = newGateway()
        val auth = gateway.auth
        val account = auth.register(request("ann"))
        auth.logout()
        assertError(401, ApiErrorCode.UNAUTHENTICATED) { auth.me() }
        assertError(401, ApiErrorCode.UNAUTHENTICATED) { gateway.library.getLibrary() }
        assertError(401, ApiErrorCode.UNAUTHENTICATED) { gateway.books.search("dune") }

        for (request in listOf(LoginRequest("nobody", "x"), LoginRequest("ann", "x"))) {
            assertError(401, ApiErrorCode.INVALID_CREDENTIALS) { auth.login(request) }
        }
        assertEquals(account, auth.login(LoginRequest("ann", "correct horse")))
        assertEquals(account, auth.me())

        auth.logout()
        auth.logout()
        assertError(401, ApiErrorCode.UNAUTHENTICATED) { auth.me() }
    }

    @Test
    fun changesProfileAndPassword() = run {
        val auth = newGateway(RegistrationMode.OPEN).auth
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
}
