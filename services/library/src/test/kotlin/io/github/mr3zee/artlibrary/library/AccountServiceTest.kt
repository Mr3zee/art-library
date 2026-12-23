package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.domain.FIRST_SHELF_NAME
import io.github.mr3zee.artlibrary.library.account.Argon2Cost
import io.github.mr3zee.artlibrary.library.account.Argon2PasswordHasher
import io.github.mr3zee.artlibrary.library.account.AttemptLimit
import io.github.mr3zee.artlibrary.library.account.AttemptLimits
import io.github.mr3zee.artlibrary.library.account.PasswordHasher
import io.github.mr3zee.artlibrary.library.account.RegistrationMode
import io.github.mr3zee.artlibrary.library.account.SourceLimit
import io.github.mr3zee.artlibrary.library.v1.AccountRole
import io.github.mr3zee.artlibrary.library.v1.ChangePasswordRequest
import io.github.mr3zee.artlibrary.library.v1.CreateInviteRequest
import io.github.mr3zee.artlibrary.library.v1.CreateInviteResponse
import io.github.mr3zee.artlibrary.library.v1.EndSessionRequest
import io.github.mr3zee.artlibrary.library.v1.FindAccountRequest
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.ListAccountsRequest
import io.github.mr3zee.artlibrary.library.v1.GetLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.RegisterRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateProfileRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.uuid.Uuid
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import io.github.mr3zee.artlibrary.library.v1.RegistrationMode as ProtoRegistrationMode

/** The rules of `MemoryAuthApiTest` in `shared/client`, and the rules that only the service has. */
class AccountServiceTest {
    private val clock = TestClock()

    private fun test(
        mode: RegistrationMode = RegistrationMode.OPEN,
        limits: AttemptLimits? = null,
        registrationLimits: AttemptLimits? = limits,
        passwords: PasswordHasher = Argon2PasswordHasher(),
        block: suspend TestServer.() -> Unit,
    ) {
        val server = TestServer(mode, limits ?: NO_LIMITS, registrationLimits ?: NO_LIMITS, clock, passwords)
        server.use { runBlocking { it.block() } }
    }

    private suspend fun TestServer.info() = accounts.getInstanceInfo(GetInstanceInfoRequest {})

    private suspend fun TestServer.invite(account: String): CreateInviteResponse =
        accounts.createInvite(CreateInviteRequest { accountId = account })

    private suspend fun TestServer.rename(account: String, name: String) =
        accounts.updateProfile(UpdateProfileRequest {
            accountId = account
            displayName = name
        }).account

    private suspend fun TestServer.changePassword(account: String, token: String, current: String, new: String, from: String? = null) {
        accounts.changePassword(ChangePasswordRequest {
            accountId = account
            sessionToken = token
            currentPassword = current
            newPassword = new
            from?.let { source = testSource(it) }
        })
    }

    // Registration.

    @Test
    fun firstAccountIsAdministratorInEveryMode() {
        val modes = mapOf(
            RegistrationMode.OPEN to ProtoRegistrationMode.OPEN,
            RegistrationMode.INVITE to ProtoRegistrationMode.INVITE,
            RegistrationMode.CLOSED to ProtoRegistrationMode.CLOSED,
        )
        for ((mode, protoMode) in modes) test(mode) {
            assertEquals("Art Library", info().name)
            assertEquals(protoMode, info().registrationMode)
            assertFalse(info().hasAccounts)

            val registered = register("ann", code = "wrong")
            assertEquals(AccountRole.ADMINISTRATOR, registered.account.role)
            assertEquals("ann", registered.account.userName)
            assertEquals("Name", registered.account.displayName)
            assertEquals(registered.account, resolve(registered.sessionToken))
            assertTrue(info().hasAccounts)
        }
    }

    @Test
    fun newAccountHasOneEmptyShelf() = test {
        val account = register("ann").account.id
        val created = library.getLibrary(GetLibraryRequest { accountId = account })
        assertEquals(listOf(FIRST_SHELF_NAME), created.shelves.map { it.name })
        assertEquals(0, created.shelves.single().itemIds.size + created.items.size + created.cart.itemIds.size)
        assertEquals(0, created.customStatuses.statuses.size)
        assertEquals(0, created.revision)
        assertEquals(account, created.accountId)
    }

    @Test
    fun rejectsTakenUserName() = test {
        register("ann")
        assertStatus(GrpcStatusCode.ALREADY_EXISTS) { register("ann") }
        assertEquals(AccountRole.MEMBER, register("bob").account.role)
    }

    @Test
    fun rejectsWrongValues() = test {
        for (name in listOf("Ann", "an", "a".repeat(31), "ann ", "")) {
            assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { register(name) }
        }
        for (password in listOf("short", "a".repeat(201))) {
            assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { register("ann", password = password) }
        }
        for (name in listOf(" ", "a".repeat(61))) {
            assertStatus(GrpcStatusCode.INVALID_ARGUMENT) {
                accounts.register(RegisterRequest {
                    userName = "ann"
                    password = PASSWORD
                    displayName = name
                })
            }
        }
        assertFalse(info().hasAccounts)
    }

    @Test
    fun rejectsRegistrationWhenClosed() = test(RegistrationMode.CLOSED) {
        val code = invite(register("ann").account.id).code
        assertStatus(GrpcStatusCode.PERMISSION_DENIED) { register("bob", code) }
        // A wrong value comes first, and the mode comes before the user name.
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { register("Bob") }
        assertStatus(GrpcStatusCode.PERMISSION_DENIED) { register("ann") }
    }

    @Test
    fun inviteWorksForOneRegistration() = test(RegistrationMode.INVITE) {
        val code = invite(register("ann").account.id).code
        assertTrue(code.all { it in 'A'..'Z' || it in '0'..'9' }, code)

        for (wrong in listOf(null, " ", "wrong")) {
            assertStatus(GrpcStatusCode.NOT_FOUND) { register("bob", wrong) }
        }
        assertStatus(GrpcStatusCode.NOT_FOUND) { register("ann", "wrong") }
        // A registration that fails doesn't use the code.
        assertStatus(GrpcStatusCode.ALREADY_EXISTS) { register("ann", code) }

        assertEquals("bob", register("bob", " $code ").account.userName)
        assertStatus(GrpcStatusCode.NOT_FOUND) { register("cat", code) }
    }

    @Test
    fun inviteExpiresAfterSevenDays() = test(RegistrationMode.INVITE) {
        val ann = register("ann").account.id
        val first = invite(ann)
        assertEquals((clock.now() + 7.days).epochSeconds, first.expiresAt.seconds)
        clock.advance(7.days - 1.seconds)
        register("bob", first.code)
        val second = invite(ann)
        clock.advance(7.days)
        assertStatus(GrpcStatusCode.NOT_FOUND) { register("cat", second.code) }
    }

    @Test
    fun onlyAdministratorCreatesInvite() = test {
        register("ann")
        val bob = register("bob").account.id
        assertStatus(GrpcStatusCode.PERMISSION_DENIED) { invite(bob) }
        for (unknown in listOf("x", "", Uuid.random().toString())) {
            assertStatus(GrpcStatusCode.NOT_FOUND) { invite(unknown) }
        }
    }

    // The calls for friends.

    @Test
    fun findsAccountByUserNameOrId() = test {
        register("ann")
        val bob = register("bob").account
        assertEquals(bob, accounts.findAccount(FindAccountRequest { key = byName("bob") }).account)
        assertEquals(bob, accounts.findAccount(FindAccountRequest { key = byId(bob.id) }).account)

        val names = listOf("BOB", "bo", "bob ", " bob", "", "b%", "x".repeat(10_000), bob.id)
        val ids = listOf("bob", "", Uuid.random().toString())
        val messages = (names.map(::byName) + ids.map(::byId)).map {
            assertStatus(GrpcStatusCode.NOT_FOUND) { accounts.findAccount(FindAccountRequest { key = it }) }
        }
        assertEquals(1, messages.distinct().size)
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { accounts.findAccount(FindAccountRequest {}) }
    }

    private fun byName(name: String): FindAccountRequest.Key = FindAccountRequest.Key.UserName(name)
    private fun byId(id: String): FindAccountRequest.Key = FindAccountRequest.Key.AccountId(id)

    @Test
    fun administratorListsAccounts() = test {
        val all = listOf("zoe", "bob", "ann").map { name -> register(name).account.also { clock.advance(1.minutes) } }
        suspend fun list(id: String) = accounts.listAccounts(ListAccountsRequest { accountId = id }).accounts
        assertEquals(all, list(all.first().id))
        assertStatus(GrpcStatusCode.PERMISSION_DENIED) { list(all.last().id) }
        for (unknown in listOf("x", "", Uuid.random().toString())) {
            assertStatus(GrpcStatusCode.NOT_FOUND) { list(unknown) }
        }
    }

    @Test
    fun parallelFirstRegistrationsCreateOneAdministrator() {
        repeat(3) {
            test(RegistrationMode.INVITE) {
                val results = inParallel(8) { runCatching { register("user$it").account.role } }
                assertEquals(listOf<Any>(AccountRole.ADMINISTRATOR), results.mapNotNull { it.getOrNull() })
                for (failure in results.mapNotNull { it.exceptionOrNull() }) {
                    assertEquals(GrpcStatusCode.NOT_FOUND, (failure as GrpcStatusException).status.statusCode)
                }
                assertEquals(1, count("account"))
            }
        }
    }

    @Test
    fun parallelRegistrationsUseInviteAndUserNameOnce() = test(RegistrationMode.INVITE) {
        val ann = register("ann").account.id
        val code = invite(ann).code
        val withCode = inParallel(6) { runCatching { register("user$it", code) } }
        assertEquals(1, withCode.count { it.isSuccess })
        val codes = List(6) { invite(ann).code }
        val withName = inParallel(6) { runCatching { register("bob", codes[it]) } }
        assertEquals(1, withName.count { it.isSuccess })
        assertEquals(5, count("invite"))
    }

    // Sign-in and sessions.

    @Test
    fun signsInAndOut() = test {
        val registered = register("ann")
        val descriptions = listOf("nobody" to PASSWORD, "ann" to "x", "ann" to "a".repeat(100_000), "\u0000" to "x")
            .map { (name, password) -> assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn(name, password) } }
        assertEquals(1, descriptions.distinct().size)

        val signedIn = signIn("ann")
        assertEquals(registered.account, signedIn.account)
        assertEquals(registered.account, resolve(signedIn.sessionToken))

        repeat(2) { accounts.endSession(EndSessionRequest { sessionToken = signedIn.sessionToken }) }
        assertStatus(GrpcStatusCode.UNAUTHENTICATED) { resolve(signedIn.sessionToken) }
        assertStatus(GrpcStatusCode.UNAUTHENTICATED) { resolve("") }
        // The other session stays.
        resolve(registered.sessionToken)
    }

    @Test
    fun sessionEndsThirtyDaysAfterLastUse() = test {
        val token = register("ann").sessionToken
        repeat(3) {
            clock.advance(30.days - 1.seconds)
            resolve(token)
        }
        clock.advance(30.days)
        assertStatus(GrpcStatusCode.UNAUTHENTICATED) { resolve(token) }
    }

    @Test
    fun renewsStoredSessionOnlyAfterFiveMinutes() = test {
        val token = register("ann").sessionToken
        fun expiry() = select("SELECT extract(epoch FROM expires_at)::bigint FROM session") { it.getLong(1) }.single()
        val first = expiry()
        assertEquals((clock.now() + 30.days).epochSeconds, first)

        clock.advance(5.minutes)
        resolve(token)
        assertEquals(first, expiry())

        clock.advance(1.seconds)
        resolve(token)
        assertEquals((clock.now() + 30.days).epochSeconds, expiry())
    }

    @Test
    fun useOfSessionDoesNotWaitForItsRow() = test {
        val token = register("ann").sessionToken
        // The timeout only ends a test that hangs.
        duringTransaction("SELECT * FROM session FOR UPDATE") {
            withTimeout(60.seconds) { resolve(token) }
            clock.advance(1.hours)
            withTimeout(60.seconds) { resolve(token) }
        }
    }

    @Test
    fun deletesExpiredSessionsAndInvites() = test {
        val ann = register("ann").account.id
        signIn("ann")
        invite(ann)
        clock.advance(8.days)
        val valid = invite(ann)
        assertEquals(1, count("invite"))
        assertEquals((clock.now() + 7.days).epochSeconds, valid.expiresAt.seconds)
        clock.advance(30.days)
        signIn("ann")
        assertEquals(1, count("session"))
        assertEquals(0, count("invite"))
    }

    @Test
    fun storesOnlyHashesOfSecrets() = test {
        val registered = register("ann")
        val invite = invite(registered.account.id)
        fun sha256(text: String) = MessageDigest.getInstance("SHA-256").digest(text.encodeToByteArray())
        assertContentEquals(
            sha256(registered.sessionToken),
            select("SELECT token_hash FROM session") { it.getBytes(1) }.single(),
        )
        assertContentEquals(sha256(invite.code), select("SELECT code_hash FROM invite") { it.getBytes(1) }.single())
        val rows = listOf("session", "invite", "account").flatMap { table ->
            select("SELECT t::text FROM $table t") { it.getString(1) }
        }
        for (secret in listOf(registered.sessionToken, invite.code, PASSWORD)) {
            assertTrue(rows.none { secret in it })
        }
        val passwordHash = select("SELECT password_hash FROM account") { it.getString(1) }.single()
        assertTrue(passwordHash.startsWith("\$argon2id\$v=19\$m=19456,t=2,p=1\$"), passwordHash)
        // 256 bits in base64.
        assertEquals(43, registered.sessionToken.length)
    }

    @Test
    fun unknownUserNameCostsOneHash() {
        val passwords = CountingHasher()
        test(passwords = passwords) {
            register("ann")
            for (name in listOf("ann", "nobody")) {
                passwords.computed.set(0)
                assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn(name, "wrong password") }
                assertEquals(1, passwords.computed.get(), name)
            }
            passwords.computed.set(0)
            assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn("ann", "a".repeat(201)) }
            assertEquals(0, passwords.computed.get())
        }
    }

    @Test
    fun raisesParametersOfOldHashAtSignIn() = test {
        register("ann")
        val old = Argon2PasswordHasher(Argon2Cost(memoryKib = 1024, iterations = 1)).hash(PASSWORD)
        execute("UPDATE account SET password_hash = '$old'")
        assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn("ann", "wrong password") }
        signIn("ann")
        val new = select("SELECT password_hash FROM account") { it.getString(1) }.single()
        assertTrue("m=19456,t=2,p=1" in new, new)
        signIn("ann")
    }

    @Test
    fun raiseOfParametersDuringCheckKeepsCorrectPassword() {
        val passwords = CountingHasher()
        test(passwords = passwords) {
            val ann = register("ann")
            val old = Argon2PasswordHasher(Argon2Cost(memoryKib = 1024, iterations = 1)).hash(PASSWORD)
            val calls = listOf<suspend () -> Unit>(
                { signIn("ann") },
                { changePassword(ann.account.id, ann.sessionToken, PASSWORD, "new password") },
            )
            for (call in calls) {
                execute("UPDATE account SET password_hash = '$old'")
                // Another device signs in after the check of the old hash, and replaces the hash.
                passwords.afterVerify = {
                    passwords.afterVerify = null
                    signIn("ann")
                }
                call()
            }
            signIn("ann", "new password")
        }
    }

    // Attempt limits.

    @Test
    fun limitsAttemptsForOneUserName() = test(limits = AttemptLimits(userName = AttemptLimit(3, 15.minutes))) {
        val ann = register("ann")
        register("bob")
        repeat(3) { assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn("ann", "x") } }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { signIn("ann") }
        // Wrong sign-ins don't block the owner of a session.
        val (id, token) = ann.account.id to ann.sessionToken
        changePassword(id, token, PASSWORD, "new password")
        changePassword(id, token, "new password", PASSWORD)

        repeat(3) { assertStatus(GrpcStatusCode.PERMISSION_DENIED) { changePassword(id, token, "x", "new password") } }
        // The limit comes after the values, and before the session and the password.
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { changePassword(id, "x", "x", "x") }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { changePassword(id, "x", "x", "new password") }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { changePassword(id, token, PASSWORD, "new password") }

        repeat(3) { assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn("nobody", "x") } }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { signIn("nobody", "x") }
        signIn("bob")

        clock.advance(15.minutes)
        // A sign-in deletes the count.
        repeat(3) {
            repeat(2) { assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn("ann", "x") } }
            signIn("ann")
        }
    }

    @Test
    fun limitsAttemptsForInstance() = test(limits = AttemptLimits(instance = AttemptLimit(5, 1.minutes))) {
        repeat(5) { assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn("user$it", "x") } }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { signIn("other", "x") }
        repeat(5) { register("user$it") }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { register("other") }
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { register("Other") }
        clock.advance(1.minutes)
        signIn("user0")
        register("other")
    }

    @Test
    fun parallelAttemptsDoNotPassTheLimit() = test(limits = AttemptLimits(userName = AttemptLimit(4, 15.minutes))) {
        register("ann")
        val codes = inParallel(12) {
            (runCatching { signIn("ann", "wrong password") }.exceptionOrNull() as GrpcStatusException).status.statusCode
        }
        assertEquals(4, codes.count { it == GrpcStatusCode.UNAUTHENTICATED })
        assertEquals(8, codes.count { it == GrpcStatusCode.RESOURCE_EXHAUSTED })
    }

    /** D-039: one stranger must not block the sign-in of all users. */
    @Test
    fun oneSourceDoesNotBlockTheOthers() = test(limits = AttemptLimits()) {
        val ann = register("ann", from = "home")
        var codes = List(200) { status { signIn("user$it", "x", from = "stranger") } }
        assertEquals(List(30) { GrpcStatusCode.UNAUTHENTICATED } + List(170) { GrpcStatusCode.RESOURCE_EXHAUSTED }, codes)
        signIn("ann", from = "home")
        // The answer is the same for a user name that exists, and each action has its own count.
        val unknown = assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { signIn("nobody", from = "stranger") }
        assertEquals(unknown, assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { signIn("ann", from = "stranger") })
        changePassword(ann.account.id, ann.sessionToken, PASSWORD, "new password", from = "stranger")

        clock.advance(15.minutes)
        // A success doesn't count as a failure.
        repeat(4) {
            clock.advance(1.minutes)
            repeat(20) { signIn("ann", "new password", from = "home") }
        }
        // Requests without a source count together.
        codes = List(31) { status { signIn("other$it", "x") } }
        assertEquals(GrpcStatusCode.RESOURCE_EXHAUSTED, codes.last())
        assertEquals(30, codes.count { it == GrpcStatusCode.UNAUTHENTICATED })
    }

    /** D-054: wrong passwords of a stranger must not lock a user out. */
    @Test
    fun strangerDoesNotLockAUserOut() = test(limits = AttemptLimits()) {
        register("ann", from = "home")
        signIn("ann", from = "home")
        repeat(10) { assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn("ann", "x", from = "stranger") } }
        signIn("ann", from = "home")
        val stranger = assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { signIn("ann", from = "stranger") }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { signIn("ann", from = "hotel") }
        // The remembered source has a limit too, and the answer is the same.
        repeat(10) { assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn("ann", "x", from = "home") } }
        assertEquals(stranger, assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { signIn("ann", from = "home") })
    }

    @Test
    fun registrationRemembersItsSource() = test(limits = AttemptLimits()) {
        register("ann", from = "home")
        repeat(10) { assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn("ann", "x", from = "stranger") } }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { signIn("ann", from = "hotel") }
        signIn("ann", from = "home")
    }

    @Test
    fun useOfSessionRemembersItsSource() = test(limits = AttemptLimits()) {
        val token = register("ann", from = "home").sessionToken
        suspend fun block() {
            repeat(10) { assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn("ann", "x", from = "stranger") } }
            assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { signIn("ann", from = "stranger") }
        }
        clock.advance(29.days)
        resolve(token, from = "home")
        // The session gets no new end, so this use changes nothing.
        resolve(token, from = "cafe")
        clock.advance(29.days)
        block()
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { signIn("ann", from = "cafe") }
        signIn("ann", from = "home")
        // A wrong token remembers nothing.
        assertStatus(GrpcStatusCode.UNAUTHENTICATED) { resolve("wrong", from = "hotel") }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { signIn("ann", from = "hotel") }

        // Without a use, the source goes away together with the session.
        clock.advance(30.days)
        assertStatus(GrpcStatusCode.UNAUTHENTICATED) { resolve(token, from = "home") }
        block()
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { signIn("ann", from = "home") }
    }

    @Test
    fun brokenAttemptsDoNotCount() = test(limits = AttemptLimits(userName = AttemptLimit(3, 15.minutes))) {
        register("ann", from = "home")
        execute("ALTER TABLE session RENAME TO session_away")
        repeat(5) { assertStatus(GrpcStatusCode.INTERNAL) { signIn("ann", from = "home") } }
        execute("ALTER TABLE session_away RENAME TO session")
        repeat(3) { assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn("ann", "x", from = "home") } }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { signIn("ann", from = "home") }
    }

    @Test
    fun limitsPasswordChangesOfOneSource() = test(limits = AttemptLimits(failures = SourceLimit(2, 15.minutes))) {
        val ann = register("ann", from = "a")
        val bob = register("bob", from = "b")
        repeat(2) {
            assertStatus(GrpcStatusCode.PERMISSION_DENIED) { changePassword(ann.account.id, ann.sessionToken, "x", "new password", from = "a") }
        }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { changePassword(bob.account.id, bob.sessionToken, PASSWORD, "new password", from = "a") }
        changePassword(bob.account.id, bob.sessionToken, PASSWORD, "new password", from = "b")
    }

    @Test
    fun limitsInviteCodesOfOneSource() = test(RegistrationMode.INVITE, registrationLimits = AttemptLimits.REGISTRATION) {
        val ann = register("ann", from = "home")
        repeat(20) { assertStatus(GrpcStatusCode.NOT_FOUND) { register("user$it", "guess$it", from = "stranger") } }
        val code = invite(ann.account.id).code
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { register("bob", code, from = "stranger") }
        register("bob", code, from = "home")
        clock.advance(1.hours)
        register("kim", invite(ann.account.id).code, from = "stranger")
    }

    @Test
    fun limitsNewAccountsOfOneSource() = test(registrationLimits = AttemptLimits.REGISTRATION) {
        repeat(20) {
            register("user$it", from = "stranger")
            // A name that another account has is no new account.
            if (it % 2 == 0) assertStatus(GrpcStatusCode.ALREADY_EXISTS) { register("user$it", from = "stranger") }
            clock.advance(10.minutes)
        }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { register("other", from = "stranger") }
        register("other", from = "home")
        clock.advance(1.days)
        register("another", from = "stranger")
    }

    @Test
    fun newAccountIsNoFailure() = test(registrationLimits = AttemptLimits.REGISTRATION) {
        repeat(10) { register("user$it", from = "home") }
        clock.advance(1.minutes)
        repeat(19) { assertStatus(GrpcStatusCode.ALREADY_EXISTS) { register("user${it % 10}", from = "home") } }
        register("ann", from = "home")
    }

    private suspend fun status(call: suspend () -> Unit): GrpcStatusCode =
        (runCatching { call() }.exceptionOrNull() as GrpcStatusException).status.statusCode

    // Profile and password.

    @Test
    fun changesProfile() = test {
        val ann = register("ann")
        assertEquals("Ann Lee", rename(ann.account.id, " Ann Lee ").displayName)
        assertEquals("Ann Lee", resolve(ann.sessionToken).displayName)
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { rename(ann.account.id, "") }
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { rename("x", "") }
        assertStatus(GrpcStatusCode.NOT_FOUND) { rename("x", "Ann") }
        assertStatus(GrpcStatusCode.NOT_FOUND) { rename(Uuid.random().toString(), "Ann") }
    }

    @Test
    fun changeOfPasswordEndsOtherSessions() = test {
        val ann = register("ann")
        val other = signIn("ann")
        val bob = register("bob")

        changePassword(ann.account.id, ann.sessionToken, PASSWORD, "new password")
        resolve(ann.sessionToken)
        resolve(bob.sessionToken)
        assertStatus(GrpcStatusCode.UNAUTHENTICATED) { resolve(other.sessionToken) }
        assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn("ann") }
        signIn("ann", "new password")
    }

    @Test
    fun rejectsWrongChangeOfPasswordInDocumentedOrder() = test {
        val ann = register("ann")
        val bob = register("bob")
        val id = ann.account.id
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { changePassword("x", "x", "x", "short") }
        assertStatus(GrpcStatusCode.NOT_FOUND) { changePassword("x", "x", "x", "new password") }
        assertStatus(GrpcStatusCode.UNAUTHENTICATED) { changePassword(id, "x", "x", "new password") }
        assertStatus(GrpcStatusCode.UNAUTHENTICATED) { changePassword(id, bob.sessionToken, PASSWORD, "new password") }
        for (wrong in listOf("x", "a".repeat(201))) {
            assertStatus(GrpcStatusCode.PERMISSION_DENIED) {
                changePassword(id, ann.sessionToken, wrong, "new password")
            }
        }
        signIn("ann")
        clock.advance(30.days + 1.hours)
        assertStatus(GrpcStatusCode.UNAUTHENTICATED) { changePassword(id, ann.sessionToken, PASSWORD, "new password") }
    }

    @Test
    fun signInDuringChangeOfPasswordLeavesNoSession() {
        val passwords = CountingHasher()
        test(passwords = passwords) {
            val ann = register("ann")
            // The password changes after the check of the old password, and before the start of the session.
            passwords.afterVerify = {
                passwords.afterVerify = null
                changePassword(ann.account.id, ann.sessionToken, PASSWORD, "new password")
            }
            assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn("ann") }
            assertEquals(1, count("session"))
        }
    }

    @Test
    fun hashesWithNewSaltEachTime() = runBlocking {
        val passwords = Argon2PasswordHasher()
        val (first, second) = List(2) { passwords.hash(PASSWORD) }
        assertNotEquals(first, second)
        assertTrue(passwords.verify(PASSWORD, first) && passwords.verify(PASSWORD, second))
        assertFalse(passwords.verify("$PASSWORD ", first))
        assertFalse(passwords.verify(PASSWORD, null))
        // A hash of the reference implementation: argon2 with the salt "somesalt" and the password "password".
        val reference = "\$argon2id\$v=19\$m=65536,t=2,p=1\$c29tZXNhbHQ\$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc"
        assertTrue(passwords.verify("password", reference))
    }

    private class CountingHasher : PasswordHasher {
        private val delegate = Argon2PasswordHasher()
        val computed = AtomicInteger()

        @Volatile
        var afterVerify: (suspend () -> Unit)? = null

        override suspend fun hash(password: String) = delegate.hash(password).also { computed.incrementAndGet() }

        override suspend fun verify(password: String, hash: String?): Boolean =
            delegate.verify(password, hash).also {
                computed.incrementAndGet()
                afterVerify?.invoke()
            }

        override fun isOutdated(hash: String) = delegate.isOutdated(hash)
    }
}

internal suspend fun <T> inParallel(count: Int, block: suspend (Int) -> T): List<T> =
    withContext(Dispatchers.IO) { List(count) { async { block(it) } }.awaitAll() }
