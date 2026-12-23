package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.api.federation.RuleList
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.api.friends.Friend
import io.github.mr3zee.artlibrary.api.friends.FriendCondition
import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.LetterKind
import io.github.mr3zee.artlibrary.api.friends.SentRequestState
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.client.suite.AccountAdminApiSuite
import io.github.mr3zee.artlibrary.client.suite.FederationAdminApiSuite
import io.github.mr3zee.artlibrary.client.suite.FriendsApiSuite
import io.github.mr3zee.artlibrary.client.suite.TestClock
import io.github.mr3zee.artlibrary.client.suite.VisitApiSuite
import io.github.mr3zee.artlibrary.client.suite.assertError
import io.github.mr3zee.artlibrary.domain.InviteLink
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.time.Duration.Companion.hours
import kotlinx.coroutines.test.runTest

class MemoryFriendsApiTest : FriendsApiSuite() {
    override fun newGateway(mode: RegistrationMode) =
        InMemoryGateway(MemorySeed.EMPTY, registrationMode = mode, clock = clock)

    override fun run(test: suspend () -> Unit) = runTest { test() }
}

class MemoryVisitApiTest : VisitApiSuite() {
    override fun newGateway(mode: RegistrationMode) =
        InMemoryGateway(MemorySeed.EMPTY, registrationMode = mode, clock = clock)

    override fun run(test: suspend () -> Unit) = runTest { test() }
}

class MemoryFederationAdminApiTest : FederationAdminApiSuite() {
    override fun newGateway(mode: RegistrationMode) =
        InMemoryGateway(MemorySeed.EMPTY, registrationMode = mode, clock = clock)

    override fun newFederatedGateway() = InMemoryGateway(MemorySeed.EMPTY, clock = clock, domain = "a.example")
    override fun run(test: suspend () -> Unit) = runTest { test() }
}

class MemoryAccountAdminApiTest : AccountAdminApiSuite() {
    override fun newGateway(mode: RegistrationMode) =
        InMemoryGateway(MemorySeed.EMPTY, registrationMode = mode, clock = clock)

    override fun run(test: suspend () -> Unit) = runTest { test() }
}

class SimulatedInstancesTest {
    private val clock = TestClock()
    private val gateway = InMemoryGateway(domain = "a.example", clock = clock)
    private val others = gateway.otherInstances
    private val kim = "kim@b.example"
    private val me = InMemoryGateway.DEMO_USER_NAME

    private suspend fun friend(): Friend = gateway.friends.getFriends().friends.single()

    private suspend fun befriendKim(): String {
        others.addUser(kim, "Kim")
        gateway.friends.sendRequest(kim)
        others.acceptRequest(kim, me)
        return friend().id
    }

    /** P-058. */
    @Test
    fun inviteWithAnotherKeyIsNotValid() = runTest {
        others.addUser(kim, "Kim")
        val link = assertNotNull(InviteLink.parse(others.createInvite(kim), "a.example").valueOrNull())
        val wrong = InviteTicket(link.code, "b".repeat(26))
        suspend fun states() = gateway.friends.getFriends().sentRequests.map { it.state }
        for (address in listOf(kim, "nobody@b.example")) {
            assertEquals(SentRequestState.SENT, gateway.friends.sendRequest(address, wrong).sentRequests.single().state)
            clock.advance(1.hours)
            val request = gateway.friends.getFriends().sentRequests.single()
            assertEquals(SentRequestState.INVITE_NOT_VALID, request.state)
            assertEquals(emptyList(), gateway.friends.cancelRequest(request.id).sentRequests)
        }
        // A wrong code says nothing.
        gateway.friends.sendRequest("nobody@b.example", InviteTicket("a".repeat(26), link.keyId))
        assertEquals(listOf(SentRequestState.SENT), states())
        // The other instance shows no key.
        others.setOnline("b.example", false)
        gateway.friends.sendRequest(kim, wrong)
        assertEquals(List(2) { SentRequestState.SENT }, states())
        others.setOnline("b.example", true)
        assertEquals(List(2) { SentRequestState.SENT }, states())
        clock.advance(1.hours)
        assertEquals(listOf(SentRequestState.SENT, SentRequestState.INVITE_NOT_VALID), states())
        // The link is still open.
        val state = gateway.friends.sendRequest(kim, InviteTicket(link.code, link.keyId))
        assertEquals(listOf(kim) to 1, state.friends.map { it.address } to state.sentRequests.size)
    }

    /** The instance with the address of the link has another key. */
    @Test
    fun requestFromAnotherInstanceThanTheOneOfTheLinkIsALetter() = runTest {
        others.addUser(kim, "Kim")
        val wrong = InviteTicket("a".repeat(26), "b".repeat(26))
        suspend fun assertOnlyALetter() {
            val state = gateway.friends.getFriends()
            assertEquals(listOf(0, 1, 1), listOf(state.friends.size, state.sentRequests.size, state.letters.size))
            assertEquals(LetterKind.FRIEND_REQUEST, state.letters.single().kind)
        }
        gateway.friends.sendRequest(kim, wrong)
        others.sendRequest(kim, me)
        assertOnlyALetter()
        val state = gateway.friends.getFriends()
        gateway.friends.cancelRequest(state.sentRequests.single().id)

        // The letter is first.
        others.sendRequest(kim, me)
        gateway.friends.sendRequest(kim, wrong)
        assertOnlyALetter()
        gateway.friends.acceptLetter(gateway.friends.getFriends().letters.single().id)
        assertEquals(listOf(kim), gateway.friends.getFriends().friends.map { it.address })
    }

    @Test
    fun visitsFriendOnOtherInstance() = runTest {
        val id = befriendKim()
        assertEquals("Kim" to FriendCondition.OPEN, friend().displayName to friend().condition)
        val visit = gateway.visits.visit(id)
        assertEquals("Kim", visit.library?.ownerDisplayName)
        assertEquals(null, gateway.visits.visit(id, visit.version).library)
        others.end(kim, me)
        assertEquals(emptyList(), gateway.friends.getFriends().friends)
        assertError(404, ApiErrorCode.NOT_FRIENDS) { gateway.visits.visit(id) }
    }

    @Test
    fun marksFriendAsNotAvailable() = runTest {
        val id = befriendKim()
        others.forget(kim, me)
        assertEquals(FriendCondition.OPEN, friend().condition)
        assertError(404, ApiErrorCode.NOT_FRIENDS) { gateway.visits.visit(id) }
        assertEquals(FriendCondition.NOT_AVAILABLE, friend().condition)

        // The other instance lost the record, so the user there asks again.
        others.sendRequest(kim, me)
        val letter = gateway.friends.getFriends().letters.single()
        assertEquals(LetterKind.ASKS_AGAIN, letter.kind)
        val new = gateway.friends.acceptLetter(letter.id).friends.single()
        assertNotEquals(id, new.id)
        assertEquals(FriendCondition.OPEN, new.condition)
        gateway.visits.visit(new.id)
    }

    @Test
    fun pausesAndContinues() = runTest {
        val id = befriendKim()
        others.setPaused("b.example", true)
        assertError(409, ApiErrorCode.FRIEND_PAUSED) { gateway.visits.visit(id) }
        assertEquals(FriendCondition.PAUSED, friend().condition)
        others.setPaused("b.example", false)
        gateway.visits.visit(id)
        assertEquals(FriendCondition.OPEN, friend().condition)

        val rule = gateway.federation.addRule(RuleList.BLOCK, "b.example").rules.single()
        assertEquals(FriendCondition.PAUSED, friend().condition)
        assertError(409, ApiErrorCode.FRIEND_PAUSED) { gateway.visits.visit(id) }
        gateway.federation.removeRule(rule.id)
        gateway.federation.setMode(FederationMode.OFF)
        assertError(409, ApiErrorCode.FRIEND_PAUSED) { gateway.visits.visit(id) }
        gateway.federation.setMode(FederationMode.OPEN)
        gateway.visits.visit(id)
    }

    @Test
    fun reportsOfflineAndIncompatible() = runTest {
        val id = befriendKim()
        others.setOnline("b.example", false)
        assertError(503, ApiErrorCode.FRIEND_OFFLINE) { gateway.visits.visit(id) }
        assertEquals(FriendCondition.OPEN, friend().condition)
        others.setOnline("b.example", true)
        others.setCompatible("b.example", false)
        assertError(409, ApiErrorCode.FRIEND_INCOMPATIBLE) { gateway.visits.visit(id) }
    }

    /** The limits of the contract between instances. They apply on one instance too. */
    @Test
    fun rejectsTooLargeLibrary() = runTest {
        val id = befriendKim()
        fun room(shelves: Int) = sampleRoom("Kim").let { it.copy(shelves = it.shelves + List(shelves - it.shelves.size) { index -> Shelf("x$index", "X", emptyList()) }) }
        others.addUser(kim, "Kim", room(2_000))
        assertEquals(2_000, gateway.visits.visit(id).library?.shelves?.size)
        others.addUser(kim, "Kim", room(2_001))
        assertError(409, ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE) { gateway.visits.visit(id) }
    }

    @Test
    fun acceptanceWaitsForOfflineInstance() = runTest {
        others.addUser(kim, "Kim")
        others.sendRequest(kim, me)
        others.setOnline("b.example", false)
        val letter = gateway.friends.getFriends().letters.single()
        val friend = gateway.friends.acceptLetter(letter.id).friends.single()
        assertEquals(FriendCondition.WAITING, friend.condition)
        assertError(404, ApiErrorCode.NOT_FRIENDS) { gateway.visits.visit(friend.id) }
        others.setOnline("b.example", true)
        assertEquals(FriendCondition.OPEN, friend().condition)
    }

    /** P-053. */
    @Test
    fun newLockNeedsConfirmation() = runTest {
        val id = befriendKim()
        others.changeLock("b.example")
        val lock = assertNotNull(friend().newLock)
        assertEquals(FriendCondition.NEW_LOCK, friend().condition)
        assertError(409, ApiErrorCode.FRIEND_PAUSED) { gateway.visits.visit(id) }
        assertError(409, ApiErrorCode.LOCK_CHANGED) { gateway.friends.confirmNewLock(id, lock.knownKeyId) }

        // The key changed again after the user saw it.
        others.changeLock("b.example")
        assertError(409, ApiErrorCode.LOCK_CHANGED) { gateway.friends.confirmNewLock(id, lock.offeredKeyId) }
        val latest = assertNotNull(friend().newLock).offeredKeyId
        assertEquals(FriendCondition.OPEN, gateway.friends.confirmNewLock(id, latest).friends.single().condition)
        gateway.friends.confirmNewLock(id, latest)
        gateway.visits.visit(id)

        others.changeLock("b.example")
        assertEquals(FriendCondition.NEW_LOCK, friend().condition)
    }

    @Test
    fun requestWithNewLockIsNoAgreement() = runTest {
        others.addUser(kim, "Kim")
        gateway.friends.sendRequest(kim)
        others.changeLock("b.example")
        others.sendRequest(kim, me)
        val state = gateway.friends.getFriends()
        assertEquals(0, state.friends.size)
        assertNotNull(state.sentRequests.single().newLock)
        val letter = state.letters.single()
        assertError(409, ApiErrorCode.LOCK_CHANGED) { gateway.friends.acceptLetter(letter.id) }
        val accepted = gateway.friends.acceptLetter(letter.id, letter.newLock?.offeredKeyId)
        assertEquals(listOf(FriendCondition.OPEN), accepted.friends.map { it.condition })
        assertEquals(0, accepted.letters.size + accepted.sentRequests.size)
    }

    /** The order of the checks in the comment of `SendRequest`. */
    @Test
    fun ownRecordsComeBeforeTheRulesOfTheAdministrator() = runTest {
        befriendKim()
        gateway.friends.sendRequest("ada@b.example")
        gateway.friends.addBlock(BlockTarget.Address("eve@b.example"))
        gateway.federation.setMode(FederationMode.OFF)
        assertError(409, ApiErrorCode.ALREADY_FRIENDS) { gateway.friends.sendRequest(kim) }
        assertError(409, ApiErrorCode.ADDRESS_BLOCKED) { gateway.friends.sendRequest("eve@b.example") }
        assertError(403, ApiErrorCode.FEDERATION_NOT_ALLOWED) { gateway.friends.sendRequest("ada@b.example") }
    }

    @Test
    fun acceptedRequestKeepsItsId() = runTest {
        others.addUser(kim, "Kim")
        val request = gateway.friends.sendRequest(kim).sentRequests.single().id
        others.sendRequest(kim, me, gateway.friends.createInvite().link)
        assertEquals(request, friend().id)
        assertError(409, ApiErrorCode.ALREADY_FRIENDS) { gateway.friends.cancelRequest(request) }
    }

    /** P-052: a request isn't a friendship, so the administrator doesn't see its domain. */
    @Test
    fun administratorSeesOnlyDomainsOfFriends() = runTest {
        others.addUser("lee@c.example", "Lee")
        others.sendRequest("lee@c.example", me)
        gateway.friends.sendRequest("ada@d.example")
        befriendKim()
        assertEquals(listOf("b.example"), gateway.federation.getSettings().knownInstances.map { it.domain })
    }

    @Test
    fun invitesWorkInBothDirections() = runTest {
        others.addUser(kim, "Kim")
        val link = assertNotNull(InviteLink.parse(others.createInvite(kim), ownDomain = "a.example").valueOrNull())
        val ticket = InviteTicket(link.code, link.keyId)
        assertEquals(1, gateway.friends.sendRequest(link.address.toString(), ticket).friends.size)
        gateway.friends.removeFriend(friend().id)
        // The code works one time.
        assertEquals(1, gateway.friends.sendRequest(kim, ticket).sentRequests.size)
        gateway.friends.cancelRequest(gateway.friends.getFriends().sentRequests.single().id)

        others.sendRequest(kim, me, gateway.friends.createInvite().link)
        val state = gateway.friends.getFriends()
        assertEquals(listOf(kim), state.friends.map { it.address })
        assertEquals(listOf(LetterKind.INVITE_USED), state.letters.map { it.kind })
    }

    @Test
    fun blockOfDomainCoversAllNames() = runTest {
        befriendKim()
        others.addUser("lee@sub.b.example", "Lee")
        others.sendRequest("lee@sub.b.example", me)
        val state = gateway.friends.addBlock(BlockTarget.Domain("b.example"))
        assertEquals(0, state.friends.size + state.letters.size)
        others.sendRequest("lee@sub.b.example", me)
        assertEquals(0, gateway.friends.getFriends().letters.size)
    }

    @Test
    fun demoHasEachCase() = runTest {
        gateway.addDemoFriends()
        val state = gateway.friends.getFriends()
        assertEquals(
            listOf("mila@a.example", "kim@b.example", "lee@offline.example", "noor@newlock.example", "sam@gone.example"),
            state.friends.map { it.address },
        )
        assertEquals(listOf("ada@b.example"), state.sentRequests.map { it.address })
        assertEquals(listOf("oskar@a.example"), state.letters.map { it.address })
        val room = assertNotNull(gateway.visits.visit(state.friends.first().id).library)
        assertEquals(7, room.items.size)
        // A missing edition is absent everywhere, also from the shelf.
        val mila = gateway.state.accounts.getValue("mila").library
        val missing = mila.items.first().editionId
        val visible = mila.visible("Mila", SharingSwitches.DEFAULT) { id -> gateway.state.editions[id]?.edition?.takeIf { id != missing } }
        assertEquals(6, visible.items.size)
        assertEquals(visible.items.map { it.id }, visible.shelves.flatMap { it.itemIds } + visible.cart.orEmpty())
        // The own library is the same with and without friends.
        assertEquals(InMemoryGateway().library.getLibrary(), gateway.library.getLibrary())
    }
}
