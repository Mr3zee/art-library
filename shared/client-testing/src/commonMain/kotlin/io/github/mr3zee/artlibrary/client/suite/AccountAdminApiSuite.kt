package io.github.mr3zee.artlibrary.client.suite

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.admin.AccountState
import io.github.mr3zee.artlibrary.api.admin.ManagedAccount
import io.github.mr3zee.artlibrary.api.admin.ManagedAccountList
import io.github.mr3zee.artlibrary.api.auth.AccountRole
import io.github.mr3zee.artlibrary.api.auth.ChangeOpenedLettersRequest
import io.github.mr3zee.artlibrary.api.auth.ChangePasswordRequest
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegisterRequest
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.auth.UsePasswordLinkRequest
import io.github.mr3zee.artlibrary.api.books.ManualBookRequest
import io.github.mr3zee.artlibrary.api.friends.FriendCondition
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.library.ItemPlace
import io.github.mr3zee.artlibrary.api.library.ItemTarget
import io.github.mr3zee.artlibrary.client.GatewayApi
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.domain.PasswordLink
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

private const val PASSWORD = "correct horse"

/** What an administrator does with the accounts (P-079). The administrator is `ann`. */
abstract class AccountAdminApiSuite : GatewaySuite() {
    /** Creates the accounts `ann`, `bob`, and `cat`, and signs in `ann`. */
    private fun test(block: suspend GatewayApi.() -> Unit) = run {
        val gateway = newGateway()
        gateway.registerReader("ann", password = PASSWORD)
        for (name in listOf("bob", "cat")) {
            // The order of the list is the order of the creation times.
            clock.advance(1.seconds)
            gateway.auth.register(RegisterRequest(name, PASSWORD, name))
            gateway.wings.openWing(Wing.BOOKS)
        }
        gateway.signIn("ann")
        gateway.block()
    }

    private suspend fun GatewayApi.signIn(name: String, password: String = PASSWORD) = auth.login(LoginRequest(name, password))

    private suspend fun GatewayApi.account(name: String): ManagedAccount = accounts.getAccounts().accounts.single { it.userName == name }

    private suspend fun GatewayApi.id(name: String) = account(name).id

    private suspend fun GatewayApi.newCode(name: String): String =
        assertNotNull(PasswordLink.parse(accounts.createPasswordLink(id(name)).link).valueOrNull()).code

    private suspend fun GatewayApi.usePasswordLink(code: String, password: String = "new password") =
        auth.usePasswordLink(UsePasswordLinkRequest(code, password))

    private suspend fun GatewayApi.assertBadLink(code: String) =
        assertError(404, ApiErrorCode.INVALID_PASSWORD_LINK) { usePasswordLink(code) }

    private suspend fun GatewayApi.assertNoSignIn(name: String, password: String = PASSWORD) =
        assertError(401, ApiErrorCode.INVALID_CREDENTIALS) { signIn(name, password) }

    /** Makes `cat` a friend of `bob`, who has one book. Signs in `ann` again. */
    private suspend fun GatewayApi.befriendBobAndCat() {
        signIn("bob")
        val book = books.createManual(ManualBookRequest("The book of bob", authors = listOf("Bob")))
        library.addItem(book.id, ItemTarget(ItemPlace.OnShelf(library.getLibrary().shelves.single().id), 0))
        sharing.setSwitches(SharingSwitches.DEFAULT)
        friends.sendRequest("cat")
        signIn("cat")
        friends.acceptLetter(friends.getFriends().letters.single().id)
        signIn("ann")
    }

    @Test
    fun listsTheAccounts() = test {
        val list = accounts.getAccounts()
        assertEquals(listOf("ann" to "Ann", "bob" to "bob", "cat" to "cat"), list.accounts.map { it.userName to it.displayName })
        assertEquals(listOf(AccountRole.ADMINISTRATOR, AccountRole.MEMBER, AccountRole.MEMBER), list.accounts.map { it.role })
        assertEquals(setOf(AccountState.ACTIVE), list.accounts.map { it.state }.toSet())
        assertEquals(setOf(null), list.accounts.map { it.passwordLinkExpiresAt }.toSet())
        assertEquals(0, list.unfinishedDeletions)
        assertEquals(auth.me().id, list.accounts.first().id)
        for ((account, age) in list.accounts.zip(listOf(2.seconds, 1.seconds, 0.seconds))) {
            assertTrue((clock.now() - account.createdAt - age).absoluteValue < 1.milliseconds, "$account")
        }
    }

    @Test
    fun aReaderIsNewUntilTheAdministratorLooked() = test {
        fun ManagedAccountList.new() = accounts.filter { it.isNew }.map { it.userName }
        assertEquals(listOf("bob", "cat"), accounts.getAccounts().new())
        assertEquals(listOf("bob", "cat"), accounts.setState(id("bob"), AccountState.OFF).new())
        val listedAt = accounts.getAccounts().listedAt
        assertEquals(emptyList(), accounts.markSeen(listedAt).new())
        assertEquals(emptyList(), accounts.getAccounts().new())
    }

    @Test
    fun onlyAdministratorHasAccess() = test {
        val before = accounts.getAccounts()
        val cat = id("cat")
        signIn("bob")
        val calls = listOf<suspend () -> Unit>(
            { accounts.getAccounts() },
            { accounts.markSeen(before.listedAt) },
            { accounts.setState(cat, AccountState.OFF) },
            { accounts.delete(cat) },
            { accounts.createPasswordLink(cat) },
            { accounts.cancelPasswordLink(cat) },
            { accounts.getInvites() },
            { accounts.cancelInvite("wrong") },
        )
        for (call in calls) assertError(403, ApiErrorCode.FORBIDDEN, call = call)
        auth.logout()
        for (call in calls) assertError(401, ApiErrorCode.UNAUTHENTICATED, call = call)
        signIn("ann")
        assertEquals(before, accounts.getAccounts())
    }

    @Test
    fun changesNeitherTheOwnAccountNorAnUnknownOne() = test {
        val before = accounts.getAccounts()
        val own = auth.me().id
        val calls = listOf<suspend (id: String) -> Unit>(
            { accounts.setState(it, AccountState.OFF) },
            { accounts.setState(it, AccountState.ACTIVE) },
            { accounts.delete(it) },
            { accounts.createPasswordLink(it) },
            { accounts.cancelPasswordLink(it) },
        )
        for (call in calls) {
            assertError(409, ApiErrorCode.CONFLICT, ApiErrorReason.OWN_ACCOUNT) { call(own) }
            assertError(404, ApiErrorCode.NOT_FOUND) { call("wrong") }
        }
        assertError(400, ApiErrorCode.BAD_REQUEST) { accounts.setState(id("bob"), AccountState.UNKNOWN) }
        assertEquals(before, accounts.getAccounts())
    }

    @Test
    fun turnsAnAccountOffAndOn() = test {
        val bob = id("bob")
        repeat(2) {
            assertEquals(AccountState.OFF, accounts.setState(bob, AccountState.OFF).accounts.single { it.id == bob }.state)
        }
        assertNoSignIn("bob")
        assertEquals("ann", auth.me().userName)
        assertEquals(AccountState.ACTIVE, accounts.setState(bob, AccountState.ACTIVE).accounts.single { it.id == bob }.state)
        assertEquals("bob", signIn("bob").userName)
    }

    @Test
    fun friendsFindAClosedDoor() = test {
        befriendBobAndCat()
        accounts.setState(id("bob"), AccountState.OFF)
        signIn("cat")
        val friend = friends.getFriends().friends.single()
        assertEquals("bob" to FriendCondition.PAUSED, friend.displayName to friend.condition)
        assertError(409, ApiErrorCode.FRIEND_PAUSED) { visits.firstPage(friend.id, Wing.BOOKS) }

        signIn("ann")
        accounts.setState(id("bob"), AccountState.ACTIVE)
        signIn("cat")
        assertEquals(FriendCondition.OPEN, friends.getFriends().friends.single().condition)
        assertEquals(listOf("The book of bob"), visits.firstPage(friend.id, Wing.BOOKS).items.map { it.record.title })
    }

    @Test
    fun aRequestToAnAccountThatIsOffHasNoEffect() = test {
        accounts.setState(id("bob"), AccountState.OFF)
        assertEquals(listOf("bob"), friends.sendRequest("bob").sentRequests.map { it.address })
        accounts.setState(id("bob"), AccountState.ACTIVE)
        signIn("bob")
        assertEquals(emptyList(), friends.getFriends().letters)
    }

    @Test
    fun deletesAnAccount() = test {
        befriendBobAndCat()
        val bob = id("bob")
        accounts.setState(bob, AccountState.OFF)
        assertEquals(listOf("ann", "cat"), accounts.delete(bob).accounts.map { it.userName })
        assertError(404, ApiErrorCode.NOT_FOUND) { accounts.delete(bob) }
        assertNoSignIn("bob")
        // The friends on other instances trust the name, so nobody else gets it.
        assertError(409, ApiErrorCode.USER_NAME_TAKEN) { auth.register(RegisterRequest("bob", PASSWORD, "Bob")) }
        awaitDeletions()

        signIn("cat")
        val view = friends.getFriends()
        assertEquals(0, view.friends.size + view.letters.size + view.sentRequests.size)
        // A new request gets the answer that each unknown user gets.
        assertEquals(listOf("bob", "nobody"), friends.sendRequest("bob").let { friends.sendRequest("nobody") }.sentRequests.map { it.address })
    }

    /** Off is reversible, and a deletion isn't. So a deletion always has a stop before it (P-159). */
    @Test
    fun deletesOnlyAnAccountThatIsOff() = test {
        val before = accounts.getAccounts()
        val bob = id("bob")
        assertError(409, ApiErrorCode.CONFLICT, ApiErrorReason.ACCOUNT_IS_ACTIVE) { accounts.delete(bob) }
        accounts.setState(bob, AccountState.OFF)
        accounts.setState(bob, AccountState.ACTIVE)
        assertError(409, ApiErrorCode.CONFLICT, ApiErrorReason.ACCOUNT_IS_ACTIVE) { accounts.delete(bob) }
        assertEquals(before, accounts.getAccounts())
        assertEquals("bob", signIn("bob").userName)
    }

    /** Each registration obeys the new mode at once, and everybody can read it. */
    @Test
    fun setsWhoCanRegister() = test {
        suspend fun register(name: String, code: String? = null) = auth.register(RegisterRequest(name, "correct horse", name, code))

        assertEquals(RegistrationMode.CLOSED, accounts.setRegistrationMode(RegistrationMode.CLOSED).registrationMode)
        assertError(403, ApiErrorCode.REGISTRATION_CLOSED) { register("dan") }
        val answer = accounts.setRegistrationMode(RegistrationMode.INVITE)
        assertEquals(answer, auth.instance())
        assertError(404, ApiErrorCode.INVALID_INVITE) { register("dan") }
        register("dan", auth.createInvite().code)
        // The new reader is signed in now.
        assertError(403, ApiErrorCode.FORBIDDEN) { accounts.setRegistrationMode(RegistrationMode.OPEN) }
        assertEquals(RegistrationMode.INVITE, auth.instance().registrationMode)
        signIn("ann")
        accounts.setRegistrationMode(RegistrationMode.OPEN)
        register("eve")
    }

    @Test
    fun aCanceledInviteAdmitsNobody() = test {
        suspend fun register(name: String, code: String) = auth.register(RegisterRequest(name, PASSWORD, name, code))

        accounts.setRegistrationMode(RegistrationMode.INVITE)
        val first = auth.createInvite()
        clock.advance(1.seconds)
        val second = auth.createInvite()
        val open = accounts.getInvites().invites
        assertEquals(listOf(first.expiresAt to "ann", second.expiresAt to "ann"), open.map { it.expiresAt to it.createdBy })

        assertEquals(open.drop(1), accounts.cancelInvite(open.first().id).invites)
        assertError(404, ApiErrorCode.NOT_FOUND) { accounts.cancelInvite(open.first().id) }
        val refusals = listOf(first.code, "unknown").map { assertFailsWith<GatewayException> { register("dan", it) } }
        assertEquals(setOf(404 to ApiErrorCode.INVALID_INVITE), refusals.map { it.status to it.error?.code }.toSet())
        assertEquals(refusals.first().error, refusals.last().error)

        // The other invite still works, one time.
        register("dan", second.code)
        signIn("ann")
        assertEquals(emptyList(), accounts.getInvites().invites)
        assertError(404, ApiErrorCode.NOT_FOUND) { accounts.cancelInvite(open.last().id) }
    }

    /** Signs in `ann`, and waits until each service deleted the data. */
    private suspend fun GatewayApi.awaitDeletions() {
        signIn("ann")
        finishDeletions { accounts.getAccounts().unfinishedDeletions == 0 }
    }

    /** Waits until [isDone]. The in-memory gateway has nothing to wait for. */
    protected open suspend fun finishDeletions(isDone: suspend () -> Boolean) = assertTrue(isDone())

    @Test
    fun aLinkSetsANewPasswordOneTime() = test {
        val created = accounts.createPasswordLink(id("bob"))
        assertTrue("/password#code=" in created.link, created.link)
        assertTrue((created.expiresAt - clock.now() - 1.hours).absoluteValue < 1.milliseconds)
        assertEquals(created.expiresAt, account("bob").passwordLinkExpiresAt)
        val code = assertNotNull(PasswordLink.parse(created.link).valueOrNull()).code
        auth.logout()

        // A password that breaks the rules doesn't use the link.
        assertError(400, ApiErrorCode.BAD_REQUEST) { usePasswordLink(code, "short") }
        usePasswordLink(code)
        assertError(401, ApiErrorCode.UNAUTHENTICATED) { auth.me() }
        assertBadLink(code)
        assertNoSignIn("bob")
        val bob = signIn("bob", "new password")
        val usedAt = assertNotNull(bob.passwordLinkUsedAt)
        assertTrue((usedAt - clock.now()).absoluteValue < 1.milliseconds)
        assertEquals(bob, auth.me())

        // The letter stays until the user puts it away.
        auth.logout()
        assertEquals(usedAt, signIn("bob", "new password").passwordLinkUsedAt)
        repeat(2) { assertEquals(null, auth.removePasswordLetter().passwordLinkUsedAt) }
        // Nobody can hide the use.
        assertEquals(usedAt, auth.me().lastPasswordLinkUseAt)
        assertEquals(null, auth.me().passwordLinkUsedAt)
        signIn("ann")
        assertEquals(null, account("bob").passwordLinkExpiresAt)
    }

    @Test
    fun theOpenedLettersStayWithTheirAccount() = test {
        signIn("ann")
        assertEquals(emptyList(), auth.openedLetters().ids)
        auth.changeOpenedLetters(ChangeOpenedLettersRequest(listOf("a", "b")))
        repeat(2) { assertEquals(listOf("b"), auth.changeOpenedLetters(ChangeOpenedLettersRequest(gone = listOf("a", "c"))).ids) }
        assertError(400, ApiErrorCode.BAD_REQUEST) { auth.changeOpenedLetters(ChangeOpenedLettersRequest(listOf("a b"))) }
        auth.logout()
        assertError(401, ApiErrorCode.UNAUTHENTICATED) { auth.openedLetters() }
        assertError(401, ApiErrorCode.UNAUTHENTICATED) { auth.changeOpenedLetters(ChangeOpenedLettersRequest(listOf("a"))) }
        signIn("ann")
        assertEquals(listOf("b"), auth.openedLetters().ids)
    }

    @Test
    fun aLinkStillWorksAfter59Minutes() = test {
        val code = newCode("bob")
        clock.advance(59.minutes)
        auth.logout()
        usePasswordLink(code)
    }

    @Test
    fun aLinkEndsAfterOneHour() = test {
        val code = newCode("bob")
        clock.advance(1.hours + 1.seconds)
        assertBadLink(code)
        assertEquals(null, account("bob").passwordLinkExpiresAt)
        assertEquals(null to null, signIn("bob").let { it.passwordLinkUsedAt to it.lastPasswordLinkUseAt })
    }

    @Test
    fun aNewLinkReplacesTheOldOne() = test {
        val old = newCode("bob")
        val ofCat = newCode("cat")
        val new = newCode("bob")
        assertBadLink(old)
        usePasswordLink(new)
        usePasswordLink(ofCat)
        assertEquals("ann", auth.me().userName)
    }

    @Test
    fun cancelsALink() = test {
        val code = newCode("bob")
        repeat(2) { accounts.cancelPasswordLink(id("bob")).accounts.forEach { assertEquals(null, it.passwordLinkExpiresAt) } }
        assertBadLink(code)
        signIn("bob")
    }

    @Test
    fun aChangeOfThePasswordCancelsTheLink() = test {
        val code = newCode("bob")
        signIn("bob")
        assertError(403, ApiErrorCode.WRONG_PASSWORD) { auth.changePassword(ChangePasswordRequest("wrong", "own new password")) }
        signIn("ann")
        assertNotNull(account("bob").passwordLinkExpiresAt)
        signIn("bob")
        auth.changePassword(ChangePasswordRequest(PASSWORD, "own new password"))
        assertBadLink(code)
        signIn("ann")
        assertEquals(null, account("bob").passwordLinkExpiresAt)
        signIn("bob", "own new password")
    }

    @Test
    fun aLinkNeedsAnActiveAccount() = test {
        val code = newCode("bob")
        val codeOfCat = newCode("cat")
        accounts.setState(id("bob"), AccountState.OFF)
        assertBadLink(code)
        assertError(409, ApiErrorCode.CONFLICT, ApiErrorReason.ACCOUNT_IS_OFF) { accounts.createPasswordLink(id("bob")) }
        // "Off" cancels it, also for the time after "on".
        assertEquals(null, account("bob").passwordLinkExpiresAt)
        accounts.setState(id("bob"), AccountState.ACTIVE)
        assertBadLink(code)
        accounts.setState(id("cat"), AccountState.OFF)
        accounts.delete(id("cat"))
        assertBadLink(codeOfCat)
        for (unknown in listOf("", "wrong", "A".repeat(43))) assertBadLink(unknown)
    }
}
