package io.github.mr3zee.artlibrary.federation

import com.google.protobuf.kotlin.toInstant
import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.FederationError
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.friends.v1.FinishKeyRotationRequest
import io.github.mr3zee.artlibrary.friends.v1.FriendCondition
import io.github.mr3zee.artlibrary.friends.v1.GetInstanceSettingsRequest
import io.github.mr3zee.artlibrary.friends.v1.InstanceErrorKind
import io.github.mr3zee.artlibrary.friends.v1.LetterKind
import io.github.mr3zee.artlibrary.friends.v1.NewLock
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.presence
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.uuid.Uuid
import kotlinx.rpc.grpc.GrpcStatusCode

/** Changes of the key of another instance, with two services. */
class RemoteKeyTest {
    private val newKey = InstanceKey.generate()

    /** The next load of the document, and the recheck. */
    private suspend fun TwoInstances.finishRecheck() {
        clock.advance(24.hours)
        settle()
        for (gap in listOf(1, 2, 3)) {
            clock.advance(gap.hours)
            settle()
        }
    }

    private suspend fun Person.friend(name: String = "kim") = view().friends.single { it.address.userName == name }

    private suspend fun assertLock(person: Person, known: InstanceKey, offered: InstanceKey) {
        val friend = person.friend()
        assertEquals(FriendCondition.NEW_LOCK, friend.condition)
        assertEquals(lock(known, offered), friend.newLock.ids())
    }

    private fun lock(known: InstanceKey, offered: InstanceKey) = known.publicKey.id to offered.publicKey.id
    private fun NewLock.ids() = knownKeyId to offeredKeyId

    @Test
    fun nobodySeesAProvenRotation() = twoInstances {
        befriend()
        val old = b.key
        b.startRotation()
        assertTrue(b.key != old)
        // The new instance calls its friends at once, and they load the document.
        settle()
        assertEquals(FriendCondition.OPEN, ann.friend().condition)
        kim.removeFriend("ann")
        settle()
        assertEquals(emptyList(), ann.view().friends)
        assertEquals(emptyList(), b.outbox())
    }

    /** The service answered the messages and handles them after the rotation. */
    @Test
    fun rotationKeepsTheMessagesInTheInbox() = twoInstances {
        befriend()
        val oldKey = b.contact.keys.current
        val lee = Stranger(a, "b.example", oldKey)
        assertNull(lee.request("ann", from = "lee"))
        assertNull(lee.end("ann", a.friendshipId("kim@b.example"), from = "kim"))
        b.startRotation()
        a.contact.peers.update(domain("b.example"), loaded(checkNotNull(documentOfB()))())
        a.contact.messages.handleInbox()
        val view = ann.view()
        assertEquals(emptyList(), view.friends)
        assertFalse(view.letters.single().presence.hasNewLock)
        ann.accept(view.letters.single().id)
    }

    private suspend fun TwoInstances.documentOfB() =
        InstanceDocument.parse(b.contact.keys.publicDocument().encodeToByteArray(), domain("b.example"))

    @Test
    fun linkWithANewKeyLoadsTheDocument() = twoInstances {
        befriend()
        b.startRotation()
        clock.advance(10.minutes)
        val ticket = b.person("lee").createInvite().ticket
        assertEquals(b.key.id, ticket.keyId)
        // The instance didn't hear about the rotation yet.
        val bob = a.person("bob")
        bob.send("lee@b.example", ticket.code, ticket.keyId)
        repeat(3) { a.contact.delivery.run() }
        b.contact.messages.handleInbox()
        settle()
        assertEquals(FriendCondition.OPEN, bob.friend("lee").condition)
    }

    @Test
    fun rotationDuringADeliveryLosesNothing() = twoInstances {
        befriend()
        network.offline += "a.example"
        kim.removeFriend("ann")
        ann.removeFriend("kim")
        ann.send("kim@b.example")
        settle()
        b.startRotation()
        network.offline.clear()
        repeat(4) {
            clock.advance(12.hours)
            settle()
        }
        assertEquals(emptyList(), a.outbox() + b.outbox())
        assertEquals(1, kim.view().letters.size)
    }

    @Test
    fun aNewKeyPausesAndGivesNoPower() = twoInstances {
        befriend()
        val lee = b.person("lee")
        ann.send("lee@b.example")
        b.person("max").send("ann@a.example")
        settle()
        val oldKey = b.contact.keys.current
        val ids = listOf("kim", "lee", "max").associateWith { a.friendshipId("$it@b.example") }
        takeOver("b.example", newKey)

        // During the recheck, the new key isn't valid, and nothing is paused. But no message leaves.
        clock.advance(24.hours)
        settle()
        assertEquals(FriendCondition.OPEN, ann.friend().condition)
        assertNull(a.contact.peers.key(domain("b.example"), newKey.publicKey.id))
        network.calls.clear()
        ann.cancelTo("lee")
        settle()
        assertEquals(0, network.calls.count { it.from == "a.example" && it.request != null })
        ann.send("lee@b.example")
        for (gap in listOf(1, 2, 3)) {
            clock.advance(gap.hours)
            settle()
        }
        assertLock(ann, oldKey, newKey)
        assertEquals(lock(oldKey, newKey), ann.view().sentRequests.single().newLock.ids())
        val letter = ann.view().letters.single()
        assertEquals(lock(oldKey, newKey), letter.newLock.ids())
        assertTrue(a.settings.getInstanceSettings(GetInstanceSettingsRequest {}).settings.knownInstances.single().newLock)

        val states = a.states()
        val owner = Stranger(a, "b.example", newKey)
        val leeId = a.friendshipId("lee@b.example")
        assertEquals(
            listOf(FederationError.FRIENDSHIP_PAUSED, FederationError.FRIENDSHIP_PAUSED, FederationError.NO_REQUEST),
            listOf("kim" to ids.getValue("kim"), "lee" to leeId, "max" to ids.getValue("max")).map { (name, id) -> owner.confirm("ann", id, name) },
        )
        assertEquals(
            listOf(FederationError.FRIENDSHIP_PAUSED, FederationError.FRIENDSHIP_PAUSED, null),
            listOf("kim" to ids.getValue("kim"), "lee" to leeId, "max" to ids.getValue("max")).map { (name, id) -> owner.end("ann", id, name) },
        )
        assertEquals(
            listOf(FederationError.FRIENDSHIP_PAUSED, FederationError.NOT_FRIENDS, FederationError.NOT_FRIENDS),
            listOf("kim" to ids.getValue("kim"), "lee" to leeId, "max" to ids.getValue("max")).map { (name, id) -> owner.read(id, name) },
        )
        // Also the owner of the old key has no access during the pause.
        assertEquals(FederationError.FRIENDSHIP_PAUSED, Stranger(a, "b.example", oldKey).read(ids.getValue("kim"), "kim"))
        settle()
        assertEquals(states, a.states())
        // The message for the old key still waits.
        assertEquals(listOf("END", "REQUEST"), a.outbox())
    }

    @Test
    fun eachUserDecides() = twoInstances {
        befriend()
        val bob = a.person("bob")
        bob.send("kim@b.example")
        settle()
        kim.acceptFrom("bob")
        settle()
        val oldKey = b.contact.keys.current
        takeOver("b.example", newKey)
        finishRecheck()
        val id = ann.friend().id
        for (wrong in listOf(oldKey.publicKey.id, InstanceKey.generate().publicKey.id, "x")) {
            // The current key of the friendship isn't an error, but it changes nothing.
            if (wrong == oldKey.publicKey.id) ann.confirmLock(id, wrong)
            else assertStatus(GrpcStatusCode.ABORTED) { ann.confirmLock(id, wrong) }
            assertLock(ann, oldKey, newKey)
        }
        repeat(2) { ann.confirmLock(id, newKey.publicKey.id) }
        assertEquals(FriendCondition.OPEN, ann.friend().condition)
        assertLock(bob, oldKey, newKey)

        val owner = Stranger(a, "b.example", newKey)
        assertNull(owner.read(a.select("SELECT friendship_id FROM friendship WHERE account_id = '${ann.owner.id}'") { Uuid.parse(it.getString(1)) }.single(), "kim"))
        val bobId = a.select("SELECT friendship_id FROM friendship WHERE account_id = '${bob.owner.id}'") { Uuid.parse(it.getString(1)) }.single()
        assertEquals(FederationError.FRIENDSHIP_PAUSED, owner.read(bobId, "kim"))

        // The last user with the old key leaves. The new key is the trusted one, and the old one is no longer valid.
        assertTrue(a.contact.peers.key(domain("b.example"), oldKey.publicKey.id) != null)
        bob.removeFriend("kim")
        assertNull(a.contact.peers.key(domain("b.example"), oldKey.publicKey.id))
        assertTrue(a.contact.peers.key(domain("b.example"), newKey.publicKey.id) != null)
    }

    /** The letter about a lock has its place by this time. */
    @Test
    fun theTimeOfALockChangesOnlyWithTheKey() = twoInstances {
        befriend()
        val bob = a.person("bob")
        bob.send("kim@b.example")
        settle()
        kim.acceptFrom("bob")
        settle()
        takeOver("b.example", newKey)
        val before = clock.now()
        finishRecheck()
        val changedAt = ann.friend().newLock.changedAt
        assertTrue(changedAt.toInstant() > before && changedAt.toInstant() <= clock.now())
        clock.advance(24.hours)
        settle()
        assertEquals(changedAt, ann.friend().newLock.changedAt)
        // Another user accepts the key. After that, it's the trusted one as soon as nobody has the old one.
        ann.confirmLock(ann.friend().id, newKey.publicKey.id)
        assertEquals(changedAt, bob.friend().newLock.changedAt)

        giveBack("b.example")
        val returned = clock.now()
        clock.advance(24.hours)
        settle()
        assertEquals(FriendCondition.OPEN, bob.friend().condition)
        assertTrue(ann.friend().newLock.changedAt.toInstant() > returned)
    }

    @Test
    fun returnOfTheRealKeyEndsThePause() = twoInstances {
        befriend()
        val bob = a.person("bob")
        bob.send("kim@b.example")
        settle()
        kim.acceptFrom("bob")
        settle()
        val realKey = b.contact.keys.current
        takeOver("b.example", newKey)
        finishRecheck()
        bob.confirmLock(bob.friend().id, newKey.publicKey.id)
        assertEquals(FriendCondition.OPEN, bob.friend().condition)

        giveBack("b.example")
        clock.advance(24.hours)
        settle()
        assertEquals(FriendCondition.OPEN, ann.friend().condition)
        assertNull(a.contact.peers.key(domain("b.example"), newKey.publicKey.id))
        // The user who accepted the key of the attacker decides again.
        assertLock(bob, newKey, realKey)
        bob.confirmLock(bob.friend().id, realKey.publicKey.id)
        settle()
        assertEquals(FriendCondition.OPEN, bob.friend().condition)
    }

    /** The acceptance of this letter would end the real friendship. */
    @Test
    fun returnOfTheRealKeyRemovesTheLettersOfTheOtherOne() = twoInstances {
        befriend()
        takeOver("b.example", newKey)
        finishRecheck()
        assertNull(Stranger(a, "b.example", newKey).request("ann", from = "kim"))
        a.contact.messages.handleInbox()
        assertEquals(LetterKind.ASKS_AGAIN, ann.view().letters.single().kind)
        giveBack("b.example")
        clock.advance(24.hours)
        settle()
        assertEquals(emptyList(), ann.view().letters)
        assertEquals(FriendCondition.OPEN, ann.friend().condition)
    }

    /** The finding R1: all users accepted the key of an attacker. */
    @Test
    fun realKeyComesBackAfterEachUserAcceptedAnotherOne() = twoInstances {
        befriend()
        val realKey = b.contact.keys.current
        takeOver("b.example", newKey)
        finishRecheck()
        ann.confirmLock(ann.friend().id, newKey.publicKey.id)
        settle()
        giveBack("b.example")
        finishRecheck()
        assertLock(ann, newKey, realKey)
        ann.confirmLock(ann.friend().id, realKey.publicKey.id)
        ann.removeFriend("kim")
        clock.advance(1.hours)
        settle()
        assertEquals(emptyList(), kim.view().friends)
    }

    @Test
    fun aFailedLoadPausesNothing() = twoInstances {
        befriend()
        network.documents["b.example"] = FAILED_LOAD
        repeat(10) {
            clock.advance(1.days)
            settle()
        }
        assertEquals(FriendCondition.OPEN, ann.friend().condition)
    }

    /** The other instance lost its key file and all records. */
    @Test
    fun friendWithANewKeyAsksAgain() = twoInstances {
        befriend()
        val oldKey = b.contact.keys.current
        ann.send("lee@b.example")
        settle()
        takeOver("b.example", newKey)
        finishRecheck()
        val owner = Stranger(a, "b.example", newKey)
        val (kimId, leeId) = List(2) { Uuid.random() }
        for ((name, id) in listOf("kim" to kimId, "lee" to leeId)) assertNull(owner.request("ann", id, name))
        a.contact.messages.handleInbox()

        val letters = ann.view().letters
        assertEquals(listOf(LetterKind.ASKS_AGAIN, LetterKind.FRIEND_REQUEST), letters.map { it.kind })
        for (letter in letters) assertEquals(lock(oldKey, newKey), letter.newLock.ids())
        // The sent request is no agreement, and the user must see the lock.
        assertEquals(1, ann.view().sentRequests.size)
        assertStatus(GrpcStatusCode.ABORTED) { ann.send("lee@b.example") }
        for (letter in letters) {
            assertStatus(GrpcStatusCode.ABORTED) { ann.accept(letter.id) }
            assertStatus(GrpcStatusCode.ABORTED) { ann.accept(letter.id, oldKey.publicKey.id) }
        }
        val oldFriend = ann.friend("kim").id
        val sent = ann.view().sentRequests.single().id
        letters.forEach { ann.accept(it.id, newKey.publicKey.id) }
        val view = ann.view()
        assertEquals(setOf(FriendCondition.WAITING), view.friends.map { it.condition }.toSet())
        assertEquals(0, view.letters.size + view.sentRequests.size)
        assertTrue(view.friends.none { it.id == oldFriend } && view.friends.any { it.id == sent })
        assertEquals(setOf(kimId, leeId), listOf("kim", "lee").map { a.friendshipId("$it@b.example") }.toSet())
        // Only the new instance knows the new friendships.
        assertNull(owner.read(kimId, "kim"))
        assertEquals(FederationError.NOT_FRIENDS, Stranger(a, "b.example", oldKey).read(leeId, "lee"))
        assertEquals(listOf("CONFIRM", "CONFIRM"), a.outbox())
    }

    @Test
    fun newRequestToADomainWithANewLockShowsTheLock() = twoInstances {
        befriend()
        val oldKey = b.contact.keys.current
        takeOver("b.example", newKey)
        finishRecheck()
        val bob = a.person("bob")
        val sent = bob.send("max@b.example").sentRequests.single()
        assertEquals(lock(oldKey, newKey), sent.newLock.ids())
        network.calls.clear()
        settle()
        assertEquals(0, network.calls.count { it.request != null })
        val confirmed = bob.confirmLock(sent.id, newKey.publicKey.id).sentRequests.single()
        assertFalse(confirmed.presence.hasNewLock)
        settle()
        assertEquals(1, network.calls.count { it.request != null && it.from == "a.example" })
    }

    /** The end of a paused friendship must not stop the messages of the next one. */
    @Test
    fun heldMessageDoesNotStopTheNextFriendship() = twoInstances {
        befriend()
        takeOver("b.example", newKey)
        val bob = a.person("bob")
        bob.send("max@b.example")
        finishRecheck()
        ann.removeFriend("kim")
        val sent = ann.send("kim@b.example").sentRequests.single()
        ann.confirmLock(sent.id, newKey.publicKey.id)
        settle()
        assertEquals(1, a.select("SELECT 1 FROM outbox WHERE account_id = '${ann.owner.id}' AND kind = 'END'") { 1 }.size)
        assertEquals(0, a.select("SELECT 1 FROM outbox WHERE account_id = '${ann.owner.id}' AND kind = 'REQUEST'") { 1 }.size)
        clock.advance(31.days)
        a.server.friends.cleanUp()
        assertEquals(emptyList(), a.outbox())
    }

    /** The guard accepted the call with the old key. Then the document with the proof of the new key arrives, before the transaction. */
    private fun TestFederation.rotateDuringTheNextLookup(stranger: Stranger, next: InstanceKey) {
        library.duringLookup = {
            library.duringLookup = {}
            contact.peers.update(domain(stranger.domain), DocumentLoad.Loaded(documentOf(stranger.domain, stranger.key, next)))
        }
    }

    @Test
    fun aRotationDuringAConfirmationDoesNotEndTheFriendship() = federationTest(domain = "b.example") {
        val eve = Stranger(this, "a.example").introduce()
        person("kim").send("eve@a.example")
        val own = friendshipId("eve@a.example")
        val theirs = Uuid.random()
        // The two requests cross.
        eve.request("kim", theirs)
        contact.messages.handleInbox()
        assertEquals(listOf("CONFIRMING"), states())
        rotateDuringTheNextLookup(eve, InstanceKey.generate())
        assertNull(eve.confirm("kim", own, superseded = theirs))
        assertEquals(listOf("ACTIVE"), states())
    }

    @Test
    fun aRotationDuringAReadOrAnEndChangesNoAnswer() = federationTest(domain = "b.example") {
        val eve = Stranger(this, "a.example").introduce()
        val kim = person("kim")
        kim.send("eve@a.example")
        val id = friendshipId("eve@a.example")
        assertNull(eve.confirm("kim", id))
        val keys = List(2) { InstanceKey.generate() }

        rotateDuringTheNextLookup(eve, keys[0])
        assertNull(eve.read(id))
        eve.key = keys[0]
        rotateDuringTheNextLookup(eve, keys[1])
        assertNull(eve.end("kim", id))
        contact.messages.handleInbox()
        assertEquals(emptyList(), states())
    }

    /** The user declined a letter. Then the instance gets a new lock, and the user writes the address. */
    @Test
    fun theAddressOfADeclinedLetterWithANewLock() = twoInstances {
        val newKey = InstanceKey.generate()
        val oldId = a.key.id
        ann.send("kim@b.example")
        settle()
        kim.declineFrom("ann")
        takeOver("a.example", newKey)
        for (gap in listOf(24, 1, 2, 3)) {
            clock.advance(gap.hours)
            b.contact.peers.update(domain("a.example"), DocumentLoad.Loaded(documentOf("a.example", newKey)))
        }
        val request = kim.send("ann@a.example").sentRequests.single()
        assertTrue(request.presence.hasNewLock)
        assertEquals(oldId to newKey.publicKey.id, request.newLock.knownKeyId to request.newLock.offeredKeyId)
        // Nothing goes to the new owner of the domain before the user confirms the key.
        network.calls.clear()
        settle()
        assertEquals(emptyList(), network.calls.filter { it.from == "b.example" && it.request != null })
        kim.confirmLock(request.id, newKey.publicKey.id)
        assertTrue(!kim.view().sentRequests.single().presence.hasNewLock)
    }

    /** The user confirmed the new key, and another user didn't. So the instance still accepts the old key. */
    @Test
    fun aRequestWithTheOldKeyMakesNoLetterAfterTheConfirmation() = federationTest(domain = "b.example") {
        val (kim, bob) = listOf("kim", "bob").map { person(it) }
        val eve = Stranger(this, "a.example").introduce()
        for (person in listOf(kim, bob)) {
            person.send("eve@a.example")
            assertNull(eve.confirm(person.name, friendshipIdOf(person)))
        }
        val old = eve.key
        eve.key = InstanceKey.generate()
        for (gap in listOf(0, 1, 2, 3)) {
            clock.advance(gap.hours)
            eve.introduce()
        }
        kim.confirmLock(kim.friendId("eve"), eve.key.publicKey.id)
        eve.key = old
        assertNull(eve.request("kim"))
        assertNull(eve.request("bob"))
        contact.messages.handleInbox()
        assertEquals(emptyList(), kim.view().letters)
        assertEquals(1, bob.view().letters.size)
    }

    private fun TestFederation.friendshipIdOf(person: Person): Uuid =
        select("SELECT friendship_id FROM friendship WHERE account_id = '${person.owner.id}'") { Uuid.parse(it.getString(1)) }.single()

    /** Only the friends can load the document. Before the rotation ends, it must not have the new key. */
    @Test
    fun aRotationThatWaitsKeepsTheFriendships() = twoInstances {
        befriend()
        // The document came from a static web server at the start. Now the service makes it, but can't load it.
        network.documents["b.example"] = loaded(documentOf("b.example", b.contact.keys.current))
        b.startRotation()
        network.documents.clear()
        network.withoutWayToItself += "b.example"
        val old = b.key
        clock.advance(24.hours)
        settle()
        assertEquals(old, b.key)
        assertNotNull(a.contact.peers.key(domain("b.example"), old.id))
        assertEquals(FriendCondition.OPEN, ann.friend().condition)

        val next = b.settings.getInstanceSettings(GetInstanceSettingsRequest {}).settings.key.nextKeyId
        b.settings.finishKeyRotation(FinishKeyRotationRequest { keyId = next })
        settle()
        assertEquals(next, b.key.id)
        assertNotNull(a.contact.peers.key(domain("b.example"), next))
        kim.removeFriend("ann")
        settle()
        assertEquals(emptyList(), ann.view().friends)
    }

    /** Somebody else controls the document for some time, and keeps the real key in it. */
    @Test
    fun aFalseEndpointStopsNoContact() = twoInstances {
        befriend()
        val destinations = mutableListOf<List<String>>()
        network.fate = { call -> Fate.ARRIVES.also { if (call.from == "a.example") destinations += call.endpoints } }
        network.documents["b.example"] = loaded(documentOf("b.example", b.contact.keys.current, host = "attacker.example", isSigned = false))
        clock.advance(24.hours)
        settle()
        // The error stays for the administrator, also after a call with success.
        repeat(2) {
            val known = a.settings.getInstanceSettings(GetInstanceSettingsRequest {}).settings.knownInstances.single()
            assertEquals(InstanceErrorKind.NO_DOCUMENT, known.lastError.kind)
            clock.advance(1.hours)
            settle()
        }
        ann.removeFriend("kim")
        settle()
        assertEquals(emptyList(), a.outbox())
        assertEquals(emptyList(), kim.view().friends)
        assertTrue(destinations.size >= 2)
        assertEquals(setOf(listOf("b.example:443")), destinations.toSet())
    }

    @Test
    fun theFirstContactNeedsASignedEndpoint() = twoInstances {
        network.documents["b.example"] = loaded(documentOf("b.example", b.contact.keys.current, isSigned = false))
        ann.send("kim@b.example")
        settle()
        assertEquals(listOf("REQUEST"), a.outbox())
        assertEquals(emptyList(), network.calls.filter { it.from == "a.example" })
        network.documents.clear()
        clock.advance(1.hours)
        settle()
        assertEquals(1, kim.view().letters.size)
    }

    @Test
    fun aSignedEndpointIsUsedAtOnce() = twoInstances {
        befriend()
        network.documents["b.example"] = loaded(documentOf("b.example", b.contact.keys.current, host = "new.b.example"))
        clock.advance(24.hours)
        settle()
        assertEquals("new.b.example:443", a.select("SELECT endpoints FROM peer") { it.getString(1) }.single())
        ann.removeFriend("kim")
        settle()
        assertEquals(emptyList(), kim.view().friends)
    }
}
