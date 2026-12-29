package io.github.mr3zee.artlibrary.library

import com.google.protobuf.kotlin.Timestamp
import com.google.protobuf.kotlin.toTimestamp
import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.TelemetryRecorder
import io.github.mr3zee.artlibrary.common.tablesWith
import io.github.mr3zee.artlibrary.library.account.AttemptLimit
import io.github.mr3zee.artlibrary.library.account.AttemptLimits
import io.github.mr3zee.artlibrary.library.account.PasswordHasher
import io.github.mr3zee.artlibrary.library.account.RegistrationMode
import io.github.mr3zee.artlibrary.library.account.SourceLimit
import io.github.mr3zee.artlibrary.library.v1.AccountState
import io.github.mr3zee.artlibrary.library.v1.CancelInviteRequest
import io.github.mr3zee.artlibrary.library.v1.CancelPasswordLinkRequest
import io.github.mr3zee.artlibrary.library.v1.ChangePasswordRequest
import io.github.mr3zee.artlibrary.library.v1.CreateInviteRequest
import io.github.mr3zee.artlibrary.library.v1.CreatePasswordLinkRequest
import io.github.mr3zee.artlibrary.library.v1.CreatePasswordLinkResponse
import io.github.mr3zee.artlibrary.library.v1.DeleteAccountRequest
import io.github.mr3zee.artlibrary.library.v1.FindAccountRequest
import io.github.mr3zee.artlibrary.library.v1.FindUsedRecordsRequest
import io.github.mr3zee.artlibrary.library.v1.FinishAccountDeletionRequest
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.ListAccountDeletionsRequest
import io.github.mr3zee.artlibrary.library.v1.ListAccountsRequest
import io.github.mr3zee.artlibrary.library.v1.ListInactiveAccountsRequest
import io.github.mr3zee.artlibrary.library.v1.ListManagedAccountsRequest
import io.github.mr3zee.artlibrary.library.v1.ListOpenInvitesRequest
import io.github.mr3zee.artlibrary.library.v1.ManagedAccount
import io.github.mr3zee.artlibrary.library.v1.RegistrationMode as ProtoRegistrationMode
import io.github.mr3zee.artlibrary.library.v1.RemovePasswordLetterRequest
import io.github.mr3zee.artlibrary.library.v1.MarkAccountsSeenRequest
import io.github.mr3zee.artlibrary.library.v1.SetAccountOffRequest
import io.github.mr3zee.artlibrary.library.v1.SetRegistrationModeRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateProfileRequest
import io.github.mr3zee.artlibrary.library.v1.UsePasswordLinkRequest
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.github.mr3zee.artlibrary.library.v1.presence
import java.security.MessageDigest
import java.util.concurrent.CopyOnWriteArrayList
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
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode

private const val NEW_PASSWORD = "battery staple"

/** The rules of `administration.proto`. */
class AdministrationTest {
    private val clock = TestClock()

    /** It is fast, and it shows the work of each call. */
    private class RecordingHasher : PasswordHasher {
        val calls = CopyOnWriteArrayList<String>()

        override suspend fun hash(password: String): String = "hash of $password".also { calls += "hash" }

        override suspend fun verify(password: String, hash: String?): Boolean {
            calls += if (hash == null) "decoy" else "verify"
            return hash == "hash of $password"
        }

        override fun isOutdated(hash: String): Boolean = false

        suspend fun workOf(call: suspend () -> Unit): List<String> {
            calls.clear()
            call()
            return calls.toList()
        }
    }

    private val passwords = RecordingHasher()

    private fun test(
        mode: RegistrationMode = RegistrationMode.OPEN,
        limits: AttemptLimits = NO_LIMITS,
        passwordLinkLimits: AttemptLimits = NO_LIMITS,
        block: suspend TestServer.() -> Unit,
    ) = TestServer(mode, limits, NO_LIMITS, clock, passwords, passwordLinkLimits = passwordLinkLimits)
        .use { runBlocking { it.block() } }

    private suspend fun TestServer.list(administrator: String) =
        administration.listManagedAccounts(ListManagedAccountsRequest { administratorId = administrator })

    /** The end of a look: the list with [listedAt] is the one that the administrator saw. */
    private suspend fun TestServer.markSeen(administrator: String, listedAt: Timestamp? = null) {
        val time = listedAt ?: list(administrator).listedAt
        administration.markAccountsSeen(MarkAccountsSeenRequest {
            administratorId = administrator
            seenAt = time
        })
    }

    /** Accounts with the same time have a random order in the list. */
    private suspend fun TestServer.newFor(administrator: String) = list(administrator).accounts.filter { it.new }.map { it.userName }.sorted()

    private suspend fun TestServer.setOff(administrator: String, account: String, value: Boolean = true) {
        administration.setAccountOff(SetAccountOffRequest {
            administratorId = administrator
            accountId = account
            off = value
        })
    }

    private suspend fun TestServer.delete(administrator: String, account: String) {
        administration.deleteAccount(DeleteAccountRequest {
            administratorId = administrator
            accountId = account
        })
    }

    private suspend fun TestServer.turnOffAndDelete(administrator: String, account: String) {
        setOff(administrator, account)
        delete(administrator, account)
    }

    private suspend fun TestServer.link(administrator: String, account: String): CreatePasswordLinkResponse =
        administration.createPasswordLink(CreatePasswordLinkRequest {
            administratorId = administrator
            accountId = account
        })

    private suspend fun TestServer.cancelLink(administrator: String, account: String) {
        administration.cancelPasswordLink(CancelPasswordLinkRequest {
            administratorId = administrator
            accountId = account
        })
    }

    private suspend fun TestServer.useLink(linkCode: String, password: String = NEW_PASSWORD, from: String? = null) {
        accounts.usePasswordLink(UsePasswordLinkRequest {
            code = linkCode
            newPassword = password
            from?.let { source = testSource(it) }
        })
    }

    private suspend fun TestServer.changePassword(account: String, token: String, new: String = "own new password") {
        accounts.changePassword(ChangePasswordRequest {
            accountId = account
            sessionToken = token
            currentPassword = PASSWORD
            newPassword = new
        })
    }

    private suspend fun TestServer.deletions() =
        administration.listAccountDeletions(ListAccountDeletionsRequest {}).deletions.map { it.accountId to it.userName }

    private suspend fun TestServer.inactive() = administration.listInactiveAccounts(ListInactiveAccountsRequest {}).accountIds

    private fun TestServer.makeAdministrator(name: String) = execute("UPDATE account SET role = 'ADMINISTRATOR' WHERE user_name = '$name'")

    private suspend fun TestServer.invite(account: String) = accounts.createInvite(CreateInviteRequest { accountId = account }).code

    // The administrator.

    @Test
    fun onlyAnActiveAdministratorManagesAccounts() = test {
        val ann = register("ann").account.id
        val bob = register("bob").account.id
        val cat = register("cat").account.id
        makeAdministrator("cat")
        setOff(ann, cat)
        val calls = listOf<suspend (String) -> Unit>(
            { list(it) }, { markSeen(it) }, { setOff(it, bob) }, { setOff(it, bob, false) }, { delete(it, bob) }, { link(it, bob) }, { cancelLink(it, bob) },
        )
        for (call in calls) for (wrong in listOf(bob, cat, "", "x", Uuid.random().toString())) {
            assertStatus(GrpcStatusCode.PERMISSION_DENIED) { call(wrong) }
        }
        assertEquals(3, count("account"))
        assertEquals(0, count("password_link"))
        assertEquals(listOf("bob", "cat"), newFor(ann))
        signIn("bob")
    }

    @Test
    fun listHasTheStateOfEachAccount() = test {
        val ann = register("ann").account.id
        clock.advance(1.hours)
        val bob = register("bob").account.id
        val expiry = link(ann, bob).expiresAt
        fun read(account: ManagedAccount) =
            listOf(account.id, account.userName, account.displayName, account.state)
        assertEquals(listOf(ann, "ann", "Name", AccountState.ACTIVE), read(list(ann).accounts.first()))
        val entry = list(ann).accounts.last()
        assertEquals(listOf(bob, "bob", "Name", AccountState.ACTIVE), read(entry))
        assertEquals(clock.now().epochSeconds, entry.createdAt.seconds)
        assertEquals(expiry, entry.passwordLinkExpiresAt)
        assertFalse(list(ann).accounts.first().presence.hasPasswordLinkExpiresAt)

        clock.advance(1.hours)
        assertFalse(list(ann).accounts.last().presence.hasPasswordLinkExpiresAt)

        link(ann, bob)
        setOff(ann, bob)
        assertEquals(AccountState.OFF, list(ann).accounts.last().state)
        assertFalse(list(ann).accounts.last().presence.hasPasswordLinkExpiresAt)
    }

    @Test
    fun aReaderWhoComesAfterTheSeenListStaysNew() = test {
        val ann = register("ann").account.id
        val first = list(ann).listedAt
        clock.advance(1.hours)
        val _ = register("bob")
        clock.advance(1.hours)
        markSeen(ann, first)
        assertEquals(listOf("bob"), newFor(ann))

        markSeen(ann)
        assertEquals(emptyList(), newFor(ann))
        // A device with an older list doesn't take the time back.
        markSeen(ann, first)
        assertEquals(emptyList(), newFor(ann))
        val future = (clock.now() + 1.hours).toTimestamp()
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { markSeen(ann, future) }
    }

    @Test
    fun aReaderIsNewSinceTheAdministratorLastLooked() = test {
        val ann = register("ann").account.id
        val bob = register("bob").account.id
        makeAdministrator("bob")
        assertEquals(listOf("bob"), newFor(ann))
        clock.advance(1.hours)
        markSeen(ann)
        assertEquals(emptyList(), newFor(ann))
        // Each administrator has their own time, and the own account is never new.
        assertEquals(listOf("ann"), newFor(bob))

        clock.advance(1.hours)
        val cat = register("cat").account.id
        repeat(2) { assertEquals(listOf("cat"), newFor(ann)) }
        setOff(ann, cat)
        assertEquals(listOf("cat"), newFor(ann))
        markSeen(ann)
        assertEquals(emptyList(), newFor(ann))
        assertEquals(listOf("ann", "cat"), newFor(bob))
    }

    @Test
    fun nobodyChangesTheOwnAccount() = test {
        val ann = register("ann")
        val id = ann.account.id
        for (call in listOf<suspend () -> Unit>({ setOff(id, id) }, { delete(id, id) }, { link(id, id) }, { cancelLink(id, id) })) {
            assertStatus(GrpcStatusCode.FAILED_PRECONDITION, call)
        }
        assertEquals(id, resolve(ann.sessionToken).id)
        assertStatus(GrpcStatusCode.NOT_FOUND) { setOff(id, Uuid.random().toString()) }
        assertStatus(GrpcStatusCode.NOT_FOUND) { delete(id, "x") }
    }

    @Test
    fun oneAdministratorAlwaysStays() {
        val actions = listOf<suspend TestServer.(String, String) -> Unit>({ by, id -> setOff(by, id) }, { by, id -> turnOffAndDelete(by, id) })
        for (action in actions) repeat(5) {
            test {
                val names = List(6) { "user$it" }
                val ids = names.map { register(it).account.id }
                names.forEach { makeAdministrator(it) }
                // Each one works on the next one, so without an order all of them can end.
                inParallel(ids.size) { runCatching { action(ids[it], ids[(it + 1) % ids.size]) } }
                val active = select("SELECT count(*) FROM account WHERE role = 'ADMINISTRATOR' AND NOT is_off") { it.getInt(1) }.single()
                assertTrue(active >= 1)
            }
        }
    }

    // Off and on.

    @Test
    fun offEndsAllSessionsAndOnKeepsTheRest() = test {
        val ann = register("ann").account.id
        val bob = register("bob")
        val id = bob.account.id
        val second = signIn("bob").sessionToken
        val calls = AccountCalls(library, id)
        calls.addItem(CART, 0)
        val before = calls.get()

        setOff(ann, id)
        for (token in listOf(bob.sessionToken, second)) assertStatus(GrpcStatusCode.UNAUTHENTICATED) { resolve(token) }
        assertEquals(listOf(id), inactive())
        assertEquals(AccountState.OFF, accounts.findAccount(FindAccountRequest { key = FindAccountRequest.Key.AccountId(id) }).account.state)
        setOff(ann, id)

        setOff(ann, id, value = false)
        assertEquals(emptyList(), inactive())
        assertStatus(GrpcStatusCode.UNAUTHENTICATED) { resolve(second) }
        assertEquals(bob.account, resolve(signIn("bob").sessionToken))
        assertEquals(before, calls.get())
    }

    /** A session can't start after the lock of the account. This is the check for a row that is there in any case. */
    @Test
    fun sessionOfAnAccountThatIsOffIsNotValid() = test {
        register("ann")
        val token = register("bob").sessionToken
        execute("UPDATE account SET is_off = true WHERE user_name = 'bob'")
        assertStatus(GrpcStatusCode.UNAUTHENTICATED) { resolve(token) }
    }

    @Test
    fun signInWithoutActiveAccountIsLikeAnUnknownName() = test {
        val ann = register("ann").account.id
        val bob = register("bob").account.id
        setOff(ann, bob)
        suspend fun result(name: String, password: String): Pair<String?, List<String>> {
            var description: String? = null
            val work = passwords.workOf { description = assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn(name, password) } }
            return description to work
        }
        val unknown = result("nobody", PASSWORD)
        assertEquals(listOf("decoy"), unknown.second)
        assertEquals(unknown, result("bob", PASSWORD))
        assertEquals(unknown, result("bob", "wrong password"))
        // An active account with a wrong password: another hash, and the same number of them.
        assertEquals(unknown.first to listOf("verify"), result("ann", "wrong password"))

        delete(ann, bob)
        assertEquals(unknown, result("bob", PASSWORD))
    }

    @Test
    fun signInAttemptsOfAnAccountThatIsOffCount() = test(limits = NO_LIMITS.copy(userName = AttemptLimit(3, 15.minutes))) {
        val ann = register("ann").account.id
        setOff(ann, register("bob").account.id)
        repeat(3) { assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn("bob") } }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { signIn("bob") }
    }

    @Test
    fun noFriendReadsAnAccountThatIsOff() = test {
        val ann = register("ann").account.id
        val bob = register("bob").account.id
        val item = AccountCalls(library, bob).addItem(CART, 0).itemId
        val calls = SharingCalls(sharing, bob).also { it.confirm() }
        val reads = listOf<suspend () -> Unit>({ calls.outline() }, { calls.items() }, { calls.record(item) }, { calls.counter() })
        setOff(ann, bob)
        for (read in reads) assertStatus(GrpcStatusCode.FAILED_PRECONDITION, read)
        setOff(ann, bob, value = false)
        for (read in reads) read()
        turnOffAndDelete(ann, bob)
        for (read in reads) assertStatus(GrpcStatusCode.NOT_FOUND, read)
    }

    @Test
    fun invitesOfAnAdministratorStopWithTheAccount() = test(RegistrationMode.INVITE) {
        val ann = register("ann").account.id
        val bob = register("bob", invite(ann)).account.id
        makeAdministrator("bob")
        val codes = List(2) { invite(bob) }
        setOff(ann, bob)
        assertStatus(GrpcStatusCode.NOT_FOUND) { register("cat", codes[0]) }
        assertStatus(GrpcStatusCode.PERMISSION_DENIED) { invite(bob) }
        setOff(ann, bob, value = false)
        register("cat", codes[0])
        turnOffAndDelete(ann, bob)
        assertStatus(GrpcStatusCode.NOT_FOUND) { register("dan", codes[1]) }
        // An invite from before the migration has no administrator.
        val old = invite(ann)
        execute("UPDATE invite SET created_by = NULL")
        register("dan", old)
    }

    // The open invites (P-249).

    private suspend fun TestServer.openInvites(administrator: String) =
        administration.listOpenInvites(ListOpenInvitesRequest { administratorId = administrator }).invites

    private suspend fun TestServer.cancelInvite(administrator: String, invite: String) {
        administration.cancelInvite(CancelInviteRequest {
            administratorId = administrator
            inviteId = invite
        })
    }

    @Test
    fun onlyAnActiveAdministratorSeesAndCancelsInvites() = test {
        val ann = register("ann").account.id
        val bob = register("bob").account.id
        val cat = register("cat").account.id
        makeAdministrator("cat")
        setOff(ann, cat)
        invite(ann)
        val open = openInvites(ann).single().id
        for (wrong in listOf(bob, cat, "", "x", Uuid.random().toString())) {
            assertStatus(GrpcStatusCode.PERMISSION_DENIED) { openInvites(wrong) }
            assertStatus(GrpcStatusCode.PERMISSION_DENIED) { cancelInvite(wrong, open) }
        }
        assertEquals(listOf(open), openInvites(ann).map { it.id })
    }

    @Test
    fun theListHasTheOpenInvitesOfAllAdministratorsAndNoCode() = test(RegistrationMode.INVITE) {
        val ann = register("ann").account.id
        val bob = register("bob", invite(ann)).account.id
        makeAdministrator("bob")
        val codes = listOf(invite(ann).also { clock.advance(1.hours) }, invite(bob))
        val open = openInvites(bob)
        assertEquals(listOf("ann", "bob"), open.map { it.createdBy })
        assertEquals((clock.now() + 7.days).epochSeconds, open.last().expiresAt.seconds)
        for (code in codes) assertFalse(code in open.toString())
        // The first one expires.
        clock.advance(7.days - 1.hours)
        assertEquals(listOf("bob"), openInvites(ann).map { it.createdBy })
    }

    @Test
    fun aCanceledCodeAdmitsNobodyAndTheOtherCodesStillWork() = test(RegistrationMode.INVITE) {
        val ann = register("ann").account.id
        val canceled = invite(ann)
        val id = openInvites(ann).single().id
        val other = invite(ann)
        cancelInvite(ann, id)
        assertStatus(GrpcStatusCode.NOT_FOUND) { register("bob", canceled) }
        register("bob", other)
        assertEquals(2, count("account"))
    }

    @Test
    fun aCanceledAUsedAndAnExpiredCodeAreRefusedLikeAnUnknownOne() = test(RegistrationMode.INVITE) {
        val ann = register("ann").account.id
        val expired = invite(ann)
        clock.advance(7.days)
        val used = invite(ann)
        register("bob", used)
        val canceled = invite(ann)
        cancelInvite(ann, openInvites(ann).single().id)
        suspend fun answer(code: String): Pair<String?, List<String>> {
            var text: String? = null
            // The hash of a password takes the most time. No refused code gets to it.
            val work = passwords.workOf { text = assertStatus(GrpcStatusCode.NOT_FOUND) { register("cat", code) } }
            return text to work
        }
        val unknown = answer("unknown")
        assertEquals(emptyList(), unknown.second)
        for (code in listOf(canceled, used, expired)) assertEquals(unknown, answer(code))
    }

    @Test
    fun aRegistrationAtTheSameTimeWinsOrLosesCompletely() = test(RegistrationMode.INVITE) {
        val ann = register("ann").account.id
        repeat(20) { round ->
            val code = invite(ann)
            val id = openInvites(ann).single().id
            val (isRegistered, isCanceled) = inParallel(2) { side ->
                runCatching { if (side == 0) register("user$round", code) else cancelInvite(ann, id) }.isSuccess
            }
            assertTrue(isRegistered != isCanceled, "round $round: registered $isRegistered, canceled $isCanceled")
        }
    }

    @Test
    fun onlyAnOpenInviteCanBeCanceled() = test(RegistrationMode.INVITE) {
        val ann = register("ann").account.id
        val code = invite(ann)
        val used = openInvites(ann).single().id
        register("bob", code)
        invite(ann)
        val expired = openInvites(ann).single().id
        clock.advance(7.days)
        invite(ann)
        val canceled = openInvites(ann).single().id
        cancelInvite(ann, canceled)
        for (id in listOf(used, expired, canceled, Uuid.random().toString(), "x", "")) {
            assertStatus(GrpcStatusCode.NOT_FOUND) { cancelInvite(ann, id) }
        }
    }

    // The password link.

    @Test
    fun linkSetsANewPasswordOneTime() = test {
        val ann = register("ann").account.id
        val bob = register("bob")
        val link = link(ann, bob.account.id)
        assertEquals((clock.now() + 1.hours).epochSeconds, link.expiresAt.seconds)
        // 256 bits in base64url.
        assertTrue(Regex("[A-Za-z0-9_-]{43}").matches(link.code), link.code)
        // The link alone changes nothing.
        assertFalse(resolve(bob.sessionToken).presence.hasPasswordLinkUsedAt)

        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { useLink(link.code, "short") }
        useLink(link.code)
        assertStatus(GrpcStatusCode.UNAUTHENTICATED) { resolve(bob.sessionToken) }
        assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn("bob") }
        assertStatus(GrpcStatusCode.NOT_FOUND) { useLink(link.code) }
        assertEquals(0, count("password_link"))

        // The letter is there until the user puts it away. Nobody else sees it.
        val signedIn = signIn("bob", NEW_PASSWORD)
        assertEquals(clock.now().epochSeconds, signedIn.account.passwordLinkUsedAt.seconds)
        assertTrue(resolve(signedIn.sessionToken).presence.hasPasswordLinkUsedAt)
        val found = accounts.findAccount(FindAccountRequest { key = FindAccountRequest.Key.UserName("bob") }).account
        val listed = accounts.listAccounts(ListAccountsRequest { accountId = ann }).accounts
        assertTrue((listed + found).none { it.presence.hasPasswordLinkUsedAt || it.presence.hasLastPasswordLinkUseAt })
        repeat(2) {
            val account = accounts.removePasswordLetter(RemovePasswordLetterRequest { accountId = bob.account.id }).account
            assertFalse(account.presence.hasPasswordLinkUsedAt)
        }
        assertStatus(GrpcStatusCode.NOT_FOUND) { accounts.removePasswordLetter(RemovePasswordLetterRequest { accountId = "x" }) }
    }

    /** An administrator who uses a link for another account can put the letter away, and the user still sees the use. */
    @Test
    fun nothingRemovesTheTimeOfTheLastUse() = test {
        val ann = register("ann").account.id
        val bob = register("bob")
        val id = bob.account.id
        assertFalse(bob.account.presence.hasLastPasswordLinkUseAt)
        useLink(link(ann, id).code, PASSWORD)
        val usedAt = clock.now().epochSeconds
        clock.advance(1.hours)

        val session = signIn("bob").sessionToken
        accounts.removePasswordLetter(RemovePasswordLetterRequest { accountId = id })
        accounts.updateProfile(UpdateProfileRequest { accountId = id; displayName = "Bob" })
        changePassword(id, session)
        cancelLink(ann, id)
        setOff(ann, id)
        setOff(ann, id, value = false)
        val account = resolve(signIn("bob", "own new password").sessionToken)
        assertFalse(account.presence.hasPasswordLinkUsedAt)
        assertEquals(usedAt, account.lastPasswordLinkUseAt.seconds)

        // A new use changes it.
        useLink(link(ann, id).code)
        assertEquals(clock.now().epochSeconds, signIn("bob", NEW_PASSWORD).account.lastPasswordLinkUseAt.seconds)
    }

    /** The turn-off deletes the link. This is the check for a row that is there in any case. */
    @Test
    fun linkOfAnAccountThatIsOffIsNotValid() = test {
        val ann = register("ann").account.id
        val code = link(ann, register("bob").account.id).code
        execute("UPDATE account SET is_off = true WHERE user_name = 'bob'")
        assertStatus(GrpcStatusCode.NOT_FOUND) { useLink(code) }
    }

    /** The deletion commits between the first lookup of a call and its lock. The answer is the one for a name or a link that doesn't exist. */
    @Test
    fun deletionDuringACallIsNotVisible() = test {
        val ann = register("ann").account.id
        val bob = register("bob")
        val code = link(ann, register("cat").account.id).code
        val dan = register("dan")
        fun delete(name: String) = "DELETE FROM account WHERE user_name = '$name'"

        val unknownName = assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn("nobody") }
        assertEquals(unknownName, assertStatus(GrpcStatusCode.UNAUTHENTICATED) { commitDuring(delete("bob")) { signIn("bob") } })
        val unknownLink = assertStatus(GrpcStatusCode.NOT_FOUND) { useLink("unknown") }
        assertEquals(unknownLink, assertStatus(GrpcStatusCode.NOT_FOUND) { commitDuring(delete("cat")) { useLink(code) } })
        val noSession = assertStatus(GrpcStatusCode.UNAUTHENTICATED) { resolve(bob.sessionToken) }
        assertEquals(noSession, assertStatus(GrpcStatusCode.UNAUTHENTICATED) {
            commitDuring(delete("dan")) { changePassword(dan.account.id, dan.sessionToken) }
        })
    }

    @Test
    fun databaseHasOnlyTheHashOfTheLink() = test {
        val ann = register("ann").account.id
        val code = link(ann, register("bob").account.id).code
        val stored = select("SELECT code_hash FROM password_link") { it.getBytes(1) }.single()
        assertContentEquals(MessageDigest.getInstance("SHA-256").digest(code.encodeToByteArray()), stored)
        assertEquals(emptyList(), database.tablesWith(code))
    }

    @Test
    fun linksWithoutEffectAreAllEqual() = test {
        val ann = register("ann").account.id
        val users = List(8) { register("user$it") }
        val ids = users.map { it.account.id }
        val used = link(ann, ids[0]).code.also { useLink(it) }
        val replaced = link(ann, ids[1]).code
        val new = link(ann, ids[1]).code
        assertNotEquals(replaced, new)
        val canceled = link(ann, ids[2]).code.also { cancelLink(ann, ids[2]) }
        val deleted = link(ann, ids[3]).code.also { turnOffAndDelete(ann, ids[3]) }
        val off = link(ann, ids[4]).code.also { setOff(ann, ids[4]) }
        assertStatus(GrpcStatusCode.FAILED_PRECONDITION) { link(ann, ids[4]) }
        val changed = link(ann, ids[6]).code.also { changePassword(ids[6], users[6].sessionToken) }
        val onAgain = link(ann, ids[7]).code.also { for (value in listOf(true, false)) setOff(ann, ids[7], value) }

        suspend fun result(code: String): Pair<String?, List<String>> {
            var description: String? = null
            val work = passwords.workOf { description = assertStatus(GrpcStatusCode.NOT_FOUND) { useLink(code) } }
            return description to work
        }
        val unknown = result("unknown")
        assertEquals(listOf("hash"), unknown.second)
        for (code in listOf("", "A".repeat(43), used, replaced, canceled, deleted, off, changed, onAgain)) assertEquals(unknown, result(code))
        assertEquals(listOf("hash"), passwords.workOf { useLink(new) })
        // The own password still works, and a wrong current password cancels nothing.
        signIn("user6", "own new password")
        val kept = link(ann, ids[7]).code
        assertStatus(GrpcStatusCode.UNAUTHENTICATED) { changePassword(ids[7], "wrong") }
        useLink(kept)

        val last = link(ann, ids[5]).code
        clock.advance(1.hours + 1.seconds)
        assertEquals(unknown, result(last))
        val inTime = link(ann, ids[5]).code
        clock.advance(59.minutes)
        useLink(inTime)
    }

    @Test
    fun parallelUsesOfALinkHaveOneSuccess() = test {
        val ann = register("ann").account.id
        val bob = register("bob").account.id
        repeat(5) {
            val code = link(ann, bob).code
            val results = inParallel(6) { runCatching { useLink(code, "new password $it") } }
            val winner = results.indices.single { results[it].isSuccess }
            signIn("bob", "new password $winner")
        }
    }

    @Test
    fun failedUsesOfLinksHaveTheirOwnLimitForEachSource() {
        val limits = NO_LIMITS.copy(failures = SourceLimit(3, 15.minutes), userName = AttemptLimit(2, 15.minutes))
        test(passwordLinkLimits = limits) {
            val ann = register("ann").account.id
            val code = link(ann, register("bob").account.id).code
            repeat(3) { assertStatus(GrpcStatusCode.NOT_FOUND) { useLink("guess $it", from = "1") } }
            assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { useLink("guess", from = "1") }
            assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { useLink(code, from = "1") }
            // The source can still sign in, and the guesses of a stranger don't block the user.
            signIn("bob", from = "1")
            useLink(code, from = "2")
        }
    }

    /** Wrong passwords of a stranger block the user name. The user of the link signs in at once at the same place. */
    @Test
    fun placeOfTheLinkHasItsOwnCount() = test(limits = NO_LIMITS.copy(userName = AttemptLimit(3, 15.minutes))) {
        val ann = register("ann").account.id
        val code = link(ann, register("bob").account.id).code
        repeat(3) { assertStatus(GrpcStatusCode.UNAUTHENTICATED) { signIn("bob", "wrong password", from = "1") } }
        useLink(code, from = "2")
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { signIn("bob", NEW_PASSWORD, from = "1") }
        signIn("bob", NEW_PASSWORD, from = "2")
    }

    // The registration mode.

    private suspend fun TestServer.setMode(administrator: String, mode: ProtoRegistrationMode) {
        administration.setRegistrationMode(SetRegistrationModeRequest {
            administratorId = administrator
            registrationMode = mode
        })
    }

    private suspend fun TestServer.mode() = accounts.getInstanceInfo(GetInstanceInfoRequest {}).registrationMode

    @Test
    fun theRegistrationObeysTheNewModeAtOnce() = test {
        val ann = register("ann").account.id
        register("bob")
        setMode(ann, ProtoRegistrationMode.CLOSED)
        assertEquals<ProtoRegistrationMode>(ProtoRegistrationMode.CLOSED, mode())
        assertStatus(GrpcStatusCode.PERMISSION_DENIED) { register("cat") }

        setMode(ann, ProtoRegistrationMode.INVITE)
        assertStatus(GrpcStatusCode.NOT_FOUND) { register("cat") }
        val codes = List(2) { invite(ann) }
        register("cat", codes[0])

        // An open invite stays, and it works only in its mode.
        setMode(ann, ProtoRegistrationMode.CLOSED)
        assertStatus(GrpcStatusCode.PERMISSION_DENIED) { register("dan", codes[1]) }
        setMode(ann, ProtoRegistrationMode.INVITE)
        register("dan", codes[1])
        setMode(ann, ProtoRegistrationMode.OPEN)
        register("eve")
        assertEquals(5, list(ann).accounts.size)
    }

    @Test
    fun theStoredModeWinsAtARestart() {
        lateinit var database: DatabaseConfig
        test(RegistrationMode.INVITE) {
            database = this.database
            assertEquals<ProtoRegistrationMode>(ProtoRegistrationMode.INVITE, mode())
            setMode(register("ann").account.id, ProtoRegistrationMode.CLOSED)
        }
        TestServer(RegistrationMode.OPEN, database = database).use { server ->
            runBlocking {
                assertEquals<ProtoRegistrationMode>(ProtoRegistrationMode.CLOSED, server.mode())
                assertStatus(GrpcStatusCode.PERMISSION_DENIED) { server.register("bob") }
            }
        }
    }

    @Test
    fun onlyAnAdministratorChangesTheMode() = test {
        val ann = register("ann").account.id
        val bob = register("bob").account.id
        for (id in listOf(bob, Uuid.random().toString(), "x", "")) {
            assertStatus(GrpcStatusCode.PERMISSION_DENIED) { setMode(id, ProtoRegistrationMode.CLOSED) }
        }
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { setMode(ann, ProtoRegistrationMode.UNSPECIFIED) }
        assertEquals<ProtoRegistrationMode>(ProtoRegistrationMode.OPEN, mode())
    }

    /** The other transaction has the lock of a registration, which read the old mode already. So no account comes after the answer. */
    @Test
    fun aChangeOfTheModeWaitsForARunningRegistration() = test {
        val ann = register("ann").account.id
        commitDuring("SELECT pg_advisory_xact_lock(1)") { setMode(ann, ProtoRegistrationMode.CLOSED) }
        assertEquals<ProtoRegistrationMode>(ProtoRegistrationMode.CLOSED, mode())
    }

    // The deletion.

    @Test
    fun onlyAnAccountThatIsOffCanBeDeleted() = test {
        val ann = register("ann").account.id
        val bob = register("bob")
        val id = bob.account.id
        AccountCalls(library, id).addItem(CART, 0)
        assertStatus(GrpcStatusCode.FAILED_PRECONDITION) { delete(ann, id) }
        // Off and on again counts as on.
        for (value in listOf(true, false)) setOff(ann, id, value)
        assertStatus(GrpcStatusCode.FAILED_PRECONDITION) { delete(ann, id) }
        assertEquals(setOf(ann, id), list(ann).accounts.map { it.id }.toSet())
        assertEquals(emptyList(), deletions())
        assertEquals(1, count("item"))
        signIn("bob")

        turnOffAndDelete(ann, id)
        assertEquals(listOf(ann), list(ann).accounts.map { it.id })
    }

    /** The two calls run one after the other, so the deletion sees the state after "on", or "on" finds no account. */
    @Test
    fun anAccountThatTurnsOnDuringTheDeletionStaysOrIsGone() = test {
        val ann = register("ann").account.id
        repeat(10) { round ->
            val bob = register("bob$round").account.id
            setOff(ann, bob)
            val results = inParallel(2) { runCatching { if (it == 0) delete(ann, bob) else setOff(ann, bob, value = false) } }
            assertEquals(1, results.count { it.isSuccess }, "Round $round")
            val states = list(ann).accounts.filter { it.id == bob }.map { it.state }
            assertEquals(if (results[0].isSuccess) emptyList() else listOf<AccountState>(AccountState.ACTIVE), states, "Round $round")
        }
    }

    @Test
    fun deletionRemovesEverythingAndLeavesARecord() = test {
        val ann = register("ann").account.id
        val bob = register("canary-user")
        val id = bob.account.id
        val edition = Uuid.random().toString()
        val shared = Uuid.random().toString()
        val calls = AccountCalls(library, id)
        val shelf = calls.get().shelves.single().id
        val item = calls.addItem(shelf(shelf), 0, edition).itemId
        calls.addItem(CART, 0, shared)
        calls.addRead(item, content("2020", 40, "canary review"))
        val status = calls.createStatus("canary status", "#112233").statusId
        calls.setStatus(item, custom(status))
        calls.createShelf("canary shelf", 1)
        AccountCalls(library, ann).addItem(CART, 0, shared)
        link(ann, id)
        val annBefore = AccountCalls(library, ann).get()

        // Without the call, because "off" already deletes the session and the link. The deletion must delete them too.
        execute("UPDATE account SET is_off = true WHERE id = '$id'")
        delete(ann, id)
        assertEquals(1, count("session"))
        assertEquals(0, count("password_link"))
        assertStatus(GrpcStatusCode.UNAUTHENTICATED) { resolve(bob.sessionToken) }
        assertStatus(GrpcStatusCode.NOT_FOUND) { delete(ann, id) }
        assertStatus(GrpcStatusCode.NOT_FOUND) { calls.addItem(CART, 0) }
        assertEquals(listOf(ann), list(ann).accounts.map { it.id })
        assertEquals(1, list(ann).unfinishedDeletions)
        assertEquals(listOf(id to "canary-user"), deletions())
        for (text in listOf("canary", id)) assertEquals(listOf("account_deletion"), database.tablesWith(text))

        val used = administration.findUsedRecords(FindUsedRecordsRequest { recordIds = listOf(edition, shared, "x") })
        assertEquals(listOf(shared), used.usedRecordIds)
        repeat(2) { administration.finishAccountDeletion(FinishAccountDeletionRequest { accountId = id }) }
        administration.finishAccountDeletion(FinishAccountDeletionRequest { accountId = "x" })
        assertEquals(emptyList(), deletions())
        assertEquals(0, list(ann).unfinishedDeletions)
        for (text in listOf("canary", id)) assertEquals(emptyList(), database.tablesWith(text))
        assertEquals(annBefore, AccountCalls(library, ann).get())
    }

    @Test
    fun nameOfADeletedAccountStaysReserved() = test {
        val ann = register("ann").account.id
        turnOffAndDelete(ann, register("bob").account.id)
        val taken = assertStatus(GrpcStatusCode.ALREADY_EXISTS) { register("ann") }?.replace("ann", "bob")
        assertEquals(taken, assertStatus(GrpcStatusCode.ALREADY_EXISTS) { register("bob") })
        deletions().forEach { (id, _) -> administration.finishAccountDeletion(FinishAccountDeletionRequest { accountId = id }) }
        assertEquals(taken, assertStatus(GrpcStatusCode.ALREADY_EXISTS) { register("bob") })
    }

    @Test
    fun manyEditionsFitIntoOneQuestion() = test {
        val ann = register("ann").account.id
        val edition = Uuid.random().toString()
        AccountCalls(library, ann).addItem(CART, 0, edition)
        val ids = List(70_000) { Uuid.random().toString() } + edition
        assertEquals(listOf(edition), administration.findUsedRecords(FindUsedRecordsRequest { recordIds = ids }).usedRecordIds)
    }

    // The log.

    @Test
    fun eachChangeWritesOneLineWithoutAnAccount() = TelemetryRecorder("library").use { recorder ->
        val secrets = mutableMapOf("user name" to "canary-user", "new password" to NEW_PASSWORD)
        TestServer(telemetry = recorder.telemetry, passwords = passwords).use { server ->
            runBlocking {
                with(server) {
                    val ann = register("canary-admin").account.id
                    val bob = register("canary-user").account.id
                    secrets += mapOf("administrator" to ann, "account" to bob, "administrator name" to "canary-admin")
                    list(ann)
                    markSeen(ann)
                    repeat(2) { setOff(ann, bob) }
                    repeat(2) { setOff(ann, bob, value = false) }
                    secrets["canceled link"] = link(ann, bob).code
                    repeat(2) { cancelLink(ann, bob) }
                    secrets["link"] = link(ann, bob).code.also { useLink(it) }
                    turnOffAndDelete(ann, bob)
                }
            }
        }
        val lines = recorder.console.filter { "administrator" in it }.map { it.substringAfter("An administrator ").trimEnd() }
        val expected = listOf(
            "turned an account off.", "turned an account on.", "made a password link.", "canceled a password link.", "made a password link.",
            "turned an account off.", "deleted an account.",
        )
        assertEquals(expected, lines)
        assertEquals("", recorder.leaks(secrets).joinToString("\n"))
    }
}
