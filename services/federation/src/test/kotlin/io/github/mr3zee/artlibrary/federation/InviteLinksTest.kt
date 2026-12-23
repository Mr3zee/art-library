package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.federation.friends.FriendStore
import io.github.mr3zee.artlibrary.federation.v1.RequestFriendshipRequest
import io.github.mr3zee.artlibrary.friends.v1.AddInstanceRuleRequest
import io.github.mr3zee.artlibrary.friends.v1.CreateInviteResponse
import io.github.mr3zee.artlibrary.friends.v1.FriendCondition
import io.github.mr3zee.artlibrary.friends.v1.InviteState
import io.github.mr3zee.artlibrary.friends.v1.LetterKind
import io.github.mr3zee.artlibrary.friends.v1.RuleList
import io.github.mr3zee.artlibrary.friends.v1.SentRequestState
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import java.sql.DriverManager
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant
import kotlin.uuid.Uuid
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.statusCode
import org.flywaydb.core.Flyway

/** The list of the own invite links (P-057), and the notice about an invite link that isn't valid (P-058). */
class InviteLinksTest {
    private suspend fun Person.states() = view().invites.map { it.state }
    private suspend fun Person.sentStates() = view().sentRequests.map { it.state }
    private suspend fun Person.use(invite: CreateInviteResponse, maker: String = "kim@b.example") =
        send(maker, invite.ticket.code, invite.ticket.keyId)

    // The own links.

    @Test
    fun showsTheOwnLinksWithoutTheirSecret() = federationTest {
        val (ann, bob) = listOf(person("ann"), person("bob"))
        val first = ann.createInvite()
        clock.advance(1.days)
        val second = ann.createInvite()
        val links = ann.view().invites
        assertEquals(listOf(first.inviteId, second.inviteId), links.map { it.id })
        assertEquals(listOf(first, second).map { it.ticket.code.takeLast(4) }, links.map { it.hint })
        assertEquals(listOf(first, second).map { it.expiresAt }, links.map { it.expiresAt })
        assertEquals(listOf(1.days, 0.days).map { (clock.now() - it).epochSeconds }, links.map { it.createdAt.seconds })
        for (invite in listOf(first, second)) assertFalse(invite.ticket.code in ann.view().toString())
        assertEquals(0, bob.view().invites.size)

        bob.send("ann", first.ticket.code)
        assertEquals(listOf(InviteState.USED, InviteState.OPEN), ann.states())
        assertEquals(0, bob.view().invites.size)
        clock.advance(6.days)
        assertEquals(listOf(second.inviteId), ann.view().invites.map { it.id })
        clock.advance(1.days)
        assertEquals(0, ann.view().invites.size)
    }

    @Test
    fun aRevokedLinkIsUnknown() = federationTest {
        val (ann, bob) = listOf(person("ann"), person("bob"))
        val invite = ann.createInvite()
        val unknown = assertStatus(GrpcStatusCode.NOT_FOUND) { ann.revoke(Uuid.random().toString()) }
        for (id in listOf("wrong", "")) assertEquals(unknown, assertStatus(GrpcStatusCode.NOT_FOUND) { ann.revoke(id) })
        assertEquals(unknown, assertStatus(GrpcStatusCode.NOT_FOUND) { bob.revoke(invite.inviteId) })
        assertEquals(listOf(InviteState.OPEN), ann.states())

        assertEquals(0, ann.revoke(invite.inviteId).invites.size)
        assertEquals(unknown, assertStatus(GrpcStatusCode.NOT_FOUND) { ann.revoke(invite.inviteId) })
        assertEquals(SentRequestState.SENT, bob.send("ann", invite.ticket.code).sentRequests.single().state)
        assertEquals(LetterKind.FRIEND_REQUEST, ann.view().letters.single().kind)

        val late = ann.createInvite()
        clock.advance(7.days)
        assertEquals(unknown, assertStatus(GrpcStatusCode.NOT_FOUND) { ann.revoke(late.inviteId) })
    }

    @Test
    fun aUsedLinkStaysUsed() = federationTest {
        val (ann, bob) = listOf(person("ann"), person("bob"))
        val invite = ann.createInvite()
        bob.send("ann", invite.ticket.code)
        assertStatus(GrpcStatusCode.FAILED_PRECONDITION) { ann.revoke(invite.inviteId) }
        assertEquals(listOf(InviteState.USED), ann.states())
        assertEquals(listOf(FriendCondition.OPEN), ann.view().friends.map { it.condition })
        assertEquals(1, bob.view().friends.size)
        // The database has nothing that opens the link again.
        assertEquals(listOf(true), select("SELECT key IS NULL FROM friend_invite") { it.getBoolean(1) })
    }

    @Test
    fun onlyOpenLinksNeedAPlace() = federationTest {
        val (ann, bob) = listOf(person("ann"), person("bob"))
        val invites = List(20) { ann.createInvite() }
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { ann.createInvite() }
        ann.revoke(invites[0].inviteId)
        ann.createInvite()
        assertStatus(GrpcStatusCode.RESOURCE_EXHAUSTED) { ann.createInvite() }
        bob.send("ann", invites[1].ticket.code)
        ann.createInvite()
        assertEquals(21, ann.view().invites.size)
    }

    /** The request arrived, and the service didn't handle it before the maker revoked the link. */
    @Test
    fun revokedWhileTheRequestWaits() = twoInstances {
        val invite = kim.createInvite()
        ann.use(invite)
        val a = network.instances.getValue("a.example")
        a.contact.delivery.run()
        clock.advance(6.seconds)
        a.contact.delivery.run()
        assertEquals(1, network.calls.count { it.request is RequestFriendshipRequest })
        assertEquals(1, b.select("SELECT 1 FROM inbox") { 1 }.size)
        kim.revoke(invite.inviteId)
        settle()
        assertEquals(LetterKind.FRIEND_REQUEST, kim.view().letters.single().kind)
        assertEquals(0, kim.view().friends.size)
        assertEquals(listOf(SentRequestState.SENT), ann.sentStates())
    }

    /** One of the two wins, and both users see the same result. */
    @Test
    fun revokedAndUsedAtTheSameTime() = federationTest {
        val ann = person("ann")
        val results = List(20) { round ->
            val user = person("user$round")
            val invite = ann.createInvite()
            val isRevoked = coroutineScope {
                val use = async { user.send("ann", invite.ticket.code) }
                val revoke = async {
                    try {
                        ann.revoke(invite.inviteId)
                        true
                    } catch (e: GrpcStatusException) {
                        assertEquals(GrpcStatusCode.FAILED_PRECONDITION, e.status.statusCode)
                        false
                    }
                }
                use.await()
                revoke.await()
            }
            assertEquals(if (isRevoked) 0 else 1, user.view().friends.size)
            assertEquals(if (isRevoked) 0 else 1, ann.view().invites.count { it.id == invite.inviteId })
            isRevoked
        }
        println("Revoked before the use: ${results.count { it }} of ${results.size}")
    }

    // The notice.

    @Test
    fun aWrongKeyClosesTheRequest() = twoInstances {
        val invite = kim.createInvite()
        val sent = ann.send("kim@b.example", invite.ticket.code, "c".repeat(26)).sentRequests.single()
        assertEquals(SentRequestState.SENT, sent.state)
        settle()
        val closed = ann.view().sentRequests.single()
        assertEquals(SentRequestState.INVITE_NOT_VALID, closed.state)
        assertEquals(listOf(sent.id, sent.address, sent.sentAt, sent.expiresAt), listOf(closed.id, closed.address, closed.sentAt, closed.expiresAt))
        assertFalse(closed.presence.hasNewLock)
        assertEquals(emptyList(), a.outbox())
        assertEquals(0, network.calls.count { it.request != null })
        assertEquals(listOf(InviteState.OPEN), kim.states())

        // It isn't a request any more. A letter of the other user isn't the answer to it.
        assertStatus(GrpcStatusCode.NOT_FOUND) { ann.confirmLock(closed.id, b.key.id) }
        kim.send("ann@a.example")
        settle()
        assertEquals(LetterKind.FRIEND_REQUEST, ann.view().letters.single().kind)
        assertEquals(0, ann.view().friends.size)
        ann.acceptFrom("kim")
        assertEquals(0, ann.view().sentRequests.size)
    }

    @Test
    fun theUserPutsTheNoticeAway() = twoInstances {
        suspend fun closeOne(): String {
            // The next load of the document is allowed after this time.
            clock.advance(5.minutes)
            ann.send("kim@b.example", "a".repeat(26), "c".repeat(26))
            settle()
            return ann.view().sentRequests.single().also { assertEquals(SentRequestState.INVITE_NOT_VALID, it.state) }.id
        }
        val id = closeOne()
        assertStatus(GrpcStatusCode.NOT_FOUND) { a.person("bob").cancel(id) }
        assertEquals(0, ann.cancel(id).sentRequests.size)
        assertStatus(GrpcStatusCode.NOT_FOUND) { ann.cancel(id) }

        closeOne()
        val again = ann.send("kim@b.example").sentRequests.single()
        assertEquals(SentRequestState.SENT, again.state)
        ann.cancel(again.id)
        assertEquals(0, ann.view().sentRequests.size)

        closeOne()
        assertEquals(0, ann.block("kim@b.example").sentRequests.size)
        ann.unblockAll()
        closeOne()
        assertEquals(0, ann.blockDomain("b.example").sentRequests.size)
        ann.unblockAll()

        // The other user uses a link of this user.
        closeOne()
        kim.use(ann.createInvite(), "ann@a.example")
        settle()
        assertEquals(1, ann.view().friends.size)
        assertEquals(0, ann.view().sentRequests.size)
        ann.removeFriend("kim")

        closeOne()
        clock.advance(30.days - 1.minutes)
        assertEquals(1, ann.view().sentRequests.size)
        clock.advance(1.minutes)
        assertEquals(0, ann.view().sentRequests.size)
        clock.advance(1.minutes)
        a.server.friends.cleanUp()
        assertEquals(0, a.select("SELECT 1 FROM friendship WHERE has_invalid_invite") { 1 }.size)
    }

    /**
     * The notice tells only that the link and the public document differ. The recipient, and each decision there, has no effect on it, and
     * without the difference it never appears (P-046).
     */
    @Test
    fun theNoticeTellsNothingAboutTheRecipient() = twoInstances {
        val people = listOf("declining", "blocking", "revoked", "used", "expired", "plain").associateWith { b.person(it) }
        val codes = people.mapValues { (_, person) -> person.createInvite() }
        clock.advance(7.days)
        val valid = codes + people.filterKeys { it != "expired" }.mapValues { (_, person) -> person.createInvite() }
        people.getValue("blocking").block("ann@a.example")
        people.getValue("revoked").revoke(valid.getValue("revoked").inviteId)
        b.person("lee").send("used", valid.getValue("used").ticket.code)
        fun code(name: String) = valid[name]?.ticket?.code?.takeIf { name != "plain" && name != "declining" } ?: "a".repeat(26)
        val names = people.keys + "nobody"

        for (name in names) ann.send("$name@b.example", code(name), b.key.id)
        // Nothing answers in this domain.
        ann.send("kim@offline.example", "a".repeat(26), b.key.id)
        repeat(2) {
            settle()
            assertEquals(List(names.size + 1) { SentRequestState.SENT }, ann.sentStates())
            people.getValue("declining").view().letters.firstOrNull()?.let { people.getValue("declining").decline(it.id) }
        }
        clock.advance(2.days)
        settle()
        assertEquals(List(names.size + 1) { SentRequestState.SENT }, ann.sentStates())

        // The same recipients, and a link with another key.
        val calls = network.calls.count { it.request != null }
        val bob = a.person("bob")
        clock.advance(5.minutes)
        for (name in names) bob.send("$name@b.example", code(name), "c".repeat(26))
        settle()
        assertEquals(List(names.size) { SentRequestState.INVITE_NOT_VALID }, bob.sentStates())
        assertEquals(calls, network.calls.count { it.request != null })
    }

    /** The administrator there blocks this instance. The sender must not see a difference to an unknown user. */
    @Test
    fun aRefusalOfTheOtherInstanceIsNoNotice() = twoInstances {
        val invite = kim.createInvite()
        b.settings.addInstanceRule(AddInstanceRuleRequest { list = RuleList.BLOCK; pattern = "a.example" })
        ann.use(invite)
        repeat(3) {
            settle()
            clock.advance(1.days)
        }
        assertEquals(listOf(SentRequestState.SENT), ann.sentStates())
    }

    /** Without a document that is newer than the request, the link can be right. */
    @Test
    fun onlyANewDocumentClosesTheRequest() = twoInstances {
        network.documents["b.example"] = FAILED_LOAD
        ann.send("kim@b.example", "a".repeat(26), "c".repeat(26))
        settle()
        clock.advance(1.days)
        settle()
        assertEquals(listOf(SentRequestState.SENT), ann.sentStates())
        network.documents.remove("b.example")
        clock.advance(1.hours)
        settle()
        assertEquals(listOf(SentRequestState.INVITE_NOT_VALID), ann.sentStates())

        // The last load was before the request, and the next one is allowed after 5 minutes.
        val bob = a.person("bob")
        bob.send("kim@b.example", "a".repeat(26), "c".repeat(26))
        a.contact.delivery.run()
        assertEquals(listOf(SentRequestState.SENT), bob.sentStates())
        clock.advance(5.minutes)
        a.contact.delivery.run()
        assertEquals(listOf(SentRequestState.INVITE_NOT_VALID), bob.sentStates())

        // A try to load isn't a document, also for a known instance.
        network.documents["b.example"] = FAILED_LOAD
        clock.advance(5.minutes)
        val cat = a.person("cat")
        cat.send("kim@b.example", "a".repeat(26), "c".repeat(26))
        a.contact.delivery.run()
        assertEquals(listOf(SentRequestState.SENT), cat.sentStates())
    }

    /** The instance has a new key without a proof, and the link has it. The document stays unproven until the end of the recheck. */
    @Test
    fun aLinkForTheNewKeyWaitsForTheRecheck() = twoInstances {
        befriend()
        val newKey = InstanceKey.generate()
        takeOver("b.example", newKey)
        clock.advance(5.minutes)
        val bob = a.person("bob")
        bob.send("lee@b.example", "a".repeat(26), newKey.publicKey.id)
        a.contact.delivery.run()
        assertEquals(listOf(SentRequestState.SENT), bob.sentStates())
        repeat(4) {
            clock.advance(24.hours)
            settle()
        }
        val sent = bob.view().sentRequests.single()
        assertEquals(SentRequestState.SENT, sent.state)
        assertEquals(newKey.publicKey.id, sent.newLock.offeredKeyId)
    }

    /** The instance has a new key without a proof. The user confirms it, and the old link is still wrong. */
    @Test
    fun aLinkForTheOldKeyClosesAfterTheNewLock() = twoInstances {
        befriend()
        val other = InstanceKey.generate()
        val invite = b.person("lee").createInvite()
        takeOver("b.example", other)
        repeat(4) {
            clock.advance(24.hours)
            settle()
        }
        val bob = a.person("bob")
        clock.advance(5.minutes)
        // Nothing leaves before the user confirms the lock, and this includes the check of the link.
        val sent = bob.use(invite, "lee@b.example").sentRequests.single()
        settle()
        assertEquals(listOf(SentRequestState.SENT), bob.sentStates())
        bob.confirmLock(sent.id, other.publicKey.id)
        clock.advance(1.hours)
        settle()
        assertEquals(listOf(SentRequestState.INVITE_NOT_VALID), bob.sentStates())
    }

    @Test
    fun aCanceledRequestGetsNoNotice() = twoInstances {
        val request = ann.send("kim@b.example", "a".repeat(26), "c".repeat(26)).sentRequests.single()
        ann.cancel(request.id)
        settle()
        assertEquals(0, ann.view().sentRequests.size)
    }

    // The migration.

    @Test
    fun keepsTheLinksOfTheOldRelease() = runBlocking {
        val config = TestPostgres.createDatabase()
        Flyway.configure().dataSource(config.jdbcUrl, config.user, config.password)
            .locations("classpath:db/federation").target("3").load().migrate()
        val account = Uuid.random()
        val now = Instant.parse("2026-12-22T10:00:00Z")
        DriverManager.getConnection(config.jdbcUrl, config.user, config.password).use { connection ->
            connection.createStatement().use {
                it.execute("INSERT INTO friend_invite VALUES (decode(repeat('07', 32), 'hex'), '$account', '${now + 3.days}')")
            }
        }
        ServiceDatabase.open("federation", config).use { database ->
            val invite = database.query { FriendStore.invites(account, now) }.single()
            assertEquals(Triple(now - 4.days, null, false), Triple(invite.createdAt, invite.hint, invite.isUsed))
            assertContentEquals(ByteArray(32) { 7 }, database.query { FriendStore.inviteKeys(account, now) }.single())
            assertTrue(database.write { FriendStore.revokeInvite(account, invite.id, now) })
        }
    }
}
