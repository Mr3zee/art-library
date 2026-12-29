package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.federation.FederationError
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.federation.friends.FriendStore
import io.github.mr3zee.artlibrary.federation.friends.InviteCodes
import io.github.mr3zee.artlibrary.federation.remote.Outbox
import io.github.mr3zee.artlibrary.federation.v1.RequestFriendshipRequest
import io.github.mr3zee.artlibrary.friends.v1.AddInstanceRuleRequest
import io.github.mr3zee.artlibrary.friends.v1.CreateInviteResponse
import io.github.mr3zee.artlibrary.friends.v1.FriendCondition
import io.github.mr3zee.artlibrary.friends.v1.InviteState
import io.github.mr3zee.artlibrary.friends.v1.LetterKind
import io.github.mr3zee.artlibrary.friends.v1.RuleList
import io.github.mr3zee.artlibrary.friends.v1.SentRequestState
import io.github.mr3zee.artlibrary.friends.v1.SetAccountFederationRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import java.sql.DriverManager
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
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

    /** The two checks of an invite link that isn't valid. */
    private suspend fun TwoInstances.checkTwice() {
        settle()
        clock.advance(1.hours)
        settle()
    }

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
        assertEquals(listOf(SentRequestState.SENT), ann.sentStates())
        clock.advance(1.hours)
        settle()
        val closed = ann.view().sentRequests.single()
        assertEquals(SentRequestState.INVITE_NOT_VALID, closed.state)
        assertEquals(listOf(sent.id, sent.address, sent.sentAt, sent.expiresAt), listOf(closed.id, closed.address, closed.sentAt, closed.expiresAt))
        assertFalse(closed.presence.hasNewLock)
        assertFalse(sent.presence.hasEndedAt)
        assertTrue(closed.endedAt.seconds >= sent.sentAt.seconds + 3600 && closed.endedAt.seconds <= clock.now().epochSeconds)
        clock.advance(1.hours)
        settle()
        assertEquals(closed.endedAt, ann.view().sentRequests.single().endedAt)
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
            checkTwice()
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
        clock.advance(Instant.fromEpochSeconds(ann.view().sentRequests.single().expiresAt.seconds) - clock.now() - 1.minutes)
        assertEquals(1, ann.view().sentRequests.size)
        clock.advance(2.minutes)
        assertEquals(0, ann.view().sentRequests.size)
        clock.advance(2.hours)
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
        checkTwice()
        assertEquals(List(names.size) { SentRequestState.INVITE_NOT_VALID }, bob.sentStates())
        // The time comes from the document of the instance. So it is the same for each recipient, and a request without the notice has none.
        assertEquals(1, bob.view().sentRequests.map { it.endedAt }.toSet().size)
        assertTrue(ann.view().sentRequests.none { it.presence.hasEndedAt })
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

    /** Without two documents after the request, the link can be right. */
    @Test
    fun onlyTwoDocumentsCloseTheRequest() = twoInstances {
        network.documents["b.example"] = FAILED_LOAD
        ann.send("kim@b.example", "a".repeat(26), "c".repeat(26))
        settle()
        clock.advance(1.days)
        settle()
        assertEquals(listOf(SentRequestState.SENT), ann.sentStates())
        network.documents.remove("b.example")
        clock.advance(1.hours)
        a.contact.delivery.run()
        assertEquals(listOf(SentRequestState.SENT), ann.sentStates())
        // Another load comes too early, and a failed one is no document.
        clock.advance(59.minutes)
        a.contact.delivery.loadAfterFailure(domain("b.example"))
        a.contact.delivery.run()
        assertEquals(listOf(SentRequestState.SENT), ann.sentStates())
        network.documents["b.example"] = FAILED_LOAD
        clock.advance(6.minutes)
        a.contact.delivery.run()
        assertEquals(listOf(SentRequestState.SENT), ann.sentStates())
        network.documents.remove("b.example")
        clock.advance(1.hours)
        a.contact.delivery.run()
        assertEquals(listOf(SentRequestState.INVITE_NOT_VALID), ann.sentStates())

        // The last load was before the request, so it doesn't count.
        val bob = a.person("bob")
        bob.send("kim@b.example", "a".repeat(26), "c".repeat(26))
        a.contact.delivery.run()
        clock.advance(5.minutes)
        a.contact.delivery.run()
        clock.advance(59.minutes)
        a.contact.delivery.run()
        assertEquals(listOf(SentRequestState.SENT), bob.sentStates())
        clock.advance(1.minutes)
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
        checkTwice()
        assertEquals(listOf(SentRequestState.INVITE_NOT_VALID), bob.sentStates())
    }

    /** The host of the document shows the one from before a rotation, for example from a cache. */
    @Test
    fun anOldDocumentDoesNotCloseTheRequest() = twoInstances {
        befriend()
        val old = InstanceDocument.parse(b.contact.keys.publicDocument().encodeToByteArray(), domain("b.example"))!!
        b.startRotation()
        val lee = b.person("lee")
        val invite = lee.createInvite()
        assertEquals(b.key.id, invite.ticket.keyId)
        network.documents["b.example"] = loaded(old)
        clock.advance(10.minutes)
        val bob = a.person("bob")
        bob.use(invite, "lee@b.example")
        a.contact.delivery.run()
        assertEquals(1, a.select("SELECT 1 FROM outbox WHERE link_missed_at IS NOT NULL") { 1 }.size)
        assertEquals(listOf(SentRequestState.SENT), bob.sentStates())
        network.documents.remove("b.example")
        clock.advance(1.hours)
        settle()
        assertEquals(1, bob.view().friends.size)
        assertEquals(listOf(InviteState.USED), lee.states())
    }

    /** The key of the link has no proof. So its document isn't verified, and it still shows that the link can be right. */
    @Test
    fun aDocumentWithTheKeyStartsTheChecksAgain() = twoInstances {
        befriend()
        val old = documentOf("b.example", InstanceKey.generate())
        val newKey = InstanceKey.generate()
        val real = InstanceDocument.parse(b.contact.keys.publicDocument().encodeToByteArray(), domain("b.example"))!!
        clock.advance(5.minutes)
        val bob = a.person("bob")
        bob.send("lee@b.example", "a".repeat(26), newKey.publicKey.id)
        suspend fun show(document: InstanceDocument) {
            network.documents["b.example"] = loaded(document)
            clock.advance(1.hours)
            a.contact.delivery.run()
            assertEquals(listOf(SentRequestState.SENT), bob.sentStates())
        }
        // A document with a third key isn't verified, so it doesn't count.
        show(old)
        show(real)
        show(documentOf("b.example", newKey))
        show(real)
        clock.advance(1.hours)
        a.contact.delivery.run()
        assertEquals(listOf(SentRequestState.INVITE_NOT_VALID), bob.sentStates())
    }

    /** The request arrived, and its answer got lost. Later the instance has a new key without a proof. */
    @Test
    fun aRequestThatArrivedGetsNoNotice() = twoInstances {
        ann.send("kim@b.example", "a".repeat(26), b.key.id)
        network.fate = { if (it.request is RequestFriendshipRequest) Fate.ANSWER_LOST else Fate.ARRIVES }
        settle()
        assertEquals(1, kim.view().letters.size)
        val other = InstanceKey.generate()
        takeOver("b.example", other)
        repeat(5) {
            clock.advance(24.hours)
            settle()
        }
        val sent = ann.view().sentRequests.single()
        ann.confirmLock(sent.id, other.publicKey.id)
        repeat(3) {
            clock.advance(7.hours)
            settle()
        }
        assertEquals(listOf(SentRequestState.SENT), ann.sentStates())
        network.fate = { Fate.ARRIVES }
        repeat(2) {
            clock.advance(7.hours)
            settle()
        }
        assertEquals(listOf(SentRequestState.SENT) to emptyList(), ann.sentStates() to a.outbox())
        assertEquals(1, kim.view().letters.size)
    }

    // A request from the address of the link (S1 of the review of F17).

    /** The attacker has a false certificate for the domain of the link, and makes the loads of the document fail. */
    @Test
    fun aFalseInstanceGetsOnlyALetter() = twoInstances {
        val invite = kim.createInvite()
        network.documents["b.example"] = FAILED_LOAD
        ann.use(invite)
        a.contact.delivery.run()
        val evil = Stranger(a, "b.example").introduce()
        val ids = List(3) { Uuid.random() }
        for (id in ids) {
            assertNull(evil.request("ann", id, from = "kim", name = "Kim"))
            a.contact.messages.handleInbox()
            assertEquals(FederationError.NOT_FRIENDS, evil.read(id, from = "kim"))
            assertEquals(FederationError.NO_REQUEST, evil.confirm("ann", id, from = "kim"))
            clock.advance(1.hours)
        }
        // The user tries the link again. It isn't an answer to the letter.
        ann.use(invite)
        settle()
        assertEquals(LetterKind.FRIEND_REQUEST, ann.view().letters.single().kind)
        assertEquals(0 to listOf(SentRequestState.SENT), ann.view().friends.size to ann.sentStates())
        assertEquals(FederationError.NOT_FRIENDS, evil.read(ids.last(), from = "kim"))
        assertEquals(0, network.calls.count { it.from == "a.example" && it.request != null })

        // The owner of the domain is back. The user sees the new lock, and the link still works.
        network.documents.remove("b.example")
        repeat(4) {
            clock.advance(24.hours)
            settle()
        }
        val sent = ann.view().sentRequests.single()
        assertEquals(b.key.id, sent.newLock.offeredKeyId)
        // The key of the link is known now, and it isn't the key of the attacker.
        assertNull(evil.request("ann", Uuid.random(), from = "kim", name = "Kim"))
        a.contact.messages.handleInbox()
        assertEquals(0, ann.view().friends.size)
        ann.confirmLock(sent.id, b.key.id)
        settle()
        assertEquals(listOf(InviteState.USED), kim.states())
        assertEquals(listOf(FriendCondition.OPEN), ann.view().friends.map { it.condition })
        for (id in ids) assertEquals(FederationError.NOT_FRIENDS, evil.read(id, from = "kim"))
    }

    /** The request of the attacker comes before the user has the link. */
    @Test
    fun aLinkNeverAcceptsTheLetterOfAFalseInstance() = twoInstances {
        val invite = kim.createInvite()
        val evil = Stranger(a, "b.example").introduce()
        network.documents["b.example"] = loaded(documentOf("b.example", evil.key))
        val id = Uuid.random()
        evil.request("ann", id, from = "kim", name = "Kim")
        a.contact.messages.handleInbox()
        val letter = ann.view().letters.single()
        clock.advance(5.minutes)
        ann.use(invite)
        assertEquals(listOf(letter.id), ann.view().letters.map { it.id })
        checkTwice()
        assertEquals(0 to listOf(SentRequestState.INVITE_NOT_VALID), ann.view().friends.size to ann.sentStates())
        assertEquals(listOf(letter.id), ann.view().letters.map { it.id })
        assertEquals(FederationError.NOT_FRIENDS, evil.read(id, from = "kim"))
        // The decision of the user about the letter still counts.
        ann.acceptFrom("kim")
        assertNull(evil.read(id, from = "kim"))
    }

    /** The code of the own link is no proof that the instance is the one in the other link. */
    @Test
    fun aFalseInstanceWithTheCodeOfTheUserGetsOnlyALetter() = twoInstances {
        val own = ann.createInvite()
        ann.use(kim.createInvite())
        val evil = Stranger(a, "b.example").introduce()
        val id = Uuid.random()
        val maker = FriendAddress("ann", "a.example")
        val proof = InviteCodes.proof(InviteCodes.key(maker, own.ticket.code), id, FriendAddress("kim", "b.example"), maker)
        evil.request("ann", id, from = "kim", proof = proof)
        a.contact.messages.handleInbox()
        assertEquals(LetterKind.FRIEND_REQUEST, ann.view().letters.single().kind)
        assertEquals(0 to listOf(InviteState.OPEN), ann.view().friends.size to ann.states())
    }

    /** A rule for the account drops each request without an agreement. */
    @Test
    fun aFalseInstanceGetsNothingFromAPausedAccount() = twoInstances {
        ann.use(kim.createInvite())
        val evil = Stranger(a, "b.example").introduce()
        a.settings.setAccountFederation(SetAccountFederationRequest { accountId = ann.owner.id; enabled = false })
        evil.request("ann", from = "kim")
        a.contact.messages.handleInbox()
        assertEquals(0 to 0, ann.view().let { it.friends.size to it.letters.size })
    }

    @Test
    fun crossingRequestsWithTheRightKeyAreAnAgreement() = twoInstances {
        fun people(name: String) = a.person("$name-a") to b.person("$name-b")
        // Without a link, the document at the first contact is the only proof.
        val byAddress = people("address")
        // The key of the link is right, and the request didn't arrive yet.
        val waiting = people("waiting")
        // The request arrived with a wrong code.
        val delivered = people("delivered")
        val bothLinks = people("both")
        network.fate = { if (it.from == "a.example" && it.request is RequestFriendshipRequest) Fate.REQUEST_LOST else Fate.ARRIVES }
        byAddress.first.send("address-b@b.example")
        waiting.first.use(waiting.second.createInvite(), "waiting-b@b.example")
        bothLinks.first.use(bothLinks.second.createInvite(), "both-b@b.example")
        settle()
        byAddress.second.send("address-a@a.example")
        waiting.second.send("waiting-a@a.example")
        bothLinks.second.use(bothLinks.first.createInvite(), "both-a@a.example")
        settle()
        for ((here, _) in listOf(byAddress, waiting, bothLinks)) {
            assertEquals(1 to emptyList(), here.view().let { view -> view.friends.size to view.letters.filter { it.kind != LetterKind.INVITE_USED } })
        }

        network.fate = { Fate.ARRIVES }
        delivered.first.send("delivered-b@b.example", "a".repeat(26), b.key.id)
        clock.advance(7.hours)
        settle()
        assertEquals(LetterKind.FRIEND_REQUEST, delivered.second.view().letters.single().kind)
        delivered.second.decline(delivered.second.view().letters.single().id)
        delivered.second.send("delivered-a@a.example")
        settle()
        for (pair in listOf(byAddress, waiting, bothLinks, delivered)) for (person in pair.toList()) {
            assertEquals(listOf(FriendCondition.OPEN), person.view().friends.map { it.condition }, person.name)
        }
    }

    /**
     * The instance asks for the features of the other one after it selected the message. The first call fails, because the other instance
     * doesn't know the key. The user cancels during the second one.
     */
    @Test
    fun aCanceledRequestDoesNotGoOut() = twoInstances {
        ann.use(kim.createInvite())
        var questions = 0
        network.beforeAnswer = { call ->
            if (call.from == "a.example" && call.request == null && ++questions == 2) {
                ann.cancel(ann.view().sentRequests.single().id)
            }
        }
        settle()
        assertEquals(2, questions)
        assertEquals(0, network.calls.count { it.request is RequestFriendshipRequest })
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
                for ((name, failures) in listOf("new" to 0, "tried" to 2)) {
                    val record = Uuid.random()
                    it.execute(
                        """
                        INSERT INTO friendship (id, friendship_id, account_id, friend_user_name, friend_domain, state, is_own_request, is_canceled, started_at, expires_at)
                        VALUES ('$record', '$record', '$account', '$name', 'b.example', 'SENT', true, false, '$now', '${now + 30.days}');
                        INSERT INTO outbox (record_id, account_id, friend_user_name, friend_domain, kind, friendship_id, invite_proof, invite_key_id, next_try_at, failures, expires_at)
                        VALUES ('$record', '$account', '$name', 'b.example', 'REQUEST', '$record', '\\x07', 'key', '$now', $failures, '${now + 30.days}')
                        """,
                    )
                }
            }
        }
        ServiceDatabase.open("federation", config).use { database ->
            val invite = database.query { FriendStore.invites(account, now) }.single()
            assertEquals(Triple(now - 4.days, null, false), Triple(invite.createdAt, invite.hint, invite.isUsed))
            assertContentEquals(ByteArray(32) { 7 }, database.query { FriendStore.inviteKeys(account, now) }.single())
            assertTrue(database.write { FriendStore.revokeInvite(account, invite.id, now) })
            // The earlier release checked the link before each try.
            val messages = database.query { Outbox.messages("b.example", now) }
            assertEquals(mapOf("new" to false, "tried" to true), messages.associate { it.to.userName to it.isTried })
        }
    }
}
