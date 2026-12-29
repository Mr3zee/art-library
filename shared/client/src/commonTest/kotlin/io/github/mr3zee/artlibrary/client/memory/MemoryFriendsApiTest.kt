package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.auth.LoginRequest
import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.api.federation.FederationMode
import io.github.mr3zee.artlibrary.api.federation.RuleList
import io.github.mr3zee.artlibrary.api.friends.BlockTarget
import io.github.mr3zee.artlibrary.api.friends.Friend
import io.github.mr3zee.artlibrary.api.friends.FriendCondition
import io.github.mr3zee.artlibrary.api.friends.InviteState
import io.github.mr3zee.artlibrary.api.friends.InviteTicket
import io.github.mr3zee.artlibrary.api.friends.LetterKind
import io.github.mr3zee.artlibrary.api.friends.SentRequestState
import io.github.mr3zee.artlibrary.api.friends.SharingSwitches
import io.github.mr3zee.artlibrary.api.library.Shelf
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.library
import io.github.mr3zee.artlibrary.client.suite.AccountAdminApiSuite
import io.github.mr3zee.artlibrary.client.suite.FederationAdminApiSuite
import io.github.mr3zee.artlibrary.client.suite.FriendsApiSuite
import io.github.mr3zee.artlibrary.client.suite.TestClock
import io.github.mr3zee.artlibrary.client.suite.VisitApiSuite
import io.github.mr3zee.artlibrary.client.suite.VisitRoomsSuite
import io.github.mr3zee.artlibrary.client.suite.assertError
import io.github.mr3zee.artlibrary.domain.FriendLimits
import io.github.mr3zee.artlibrary.domain.InviteLink
import io.github.mr3zee.artlibrary.domain.ItemKind
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.domain.valueOrNull
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.hours
import kotlinx.coroutines.test.runTest

class MemoryFriendsApiTest : FriendsApiSuite() {
    override fun newGateway(mode: RegistrationMode) =
        InMemoryGateway(MemorySeed.EMPTY, registrationMode = mode, clock = clock)

    override fun run(test: suspend () -> Unit) = runTest { test() }
}

class MemoryVisitApiTest : VisitApiSuite() {
    override fun newGateway(mode: RegistrationMode) =
        InMemoryGateway(MemorySeed.EMPTY, registrationMode = mode, clock = clock, openWings = Wing.entries.toSet())

    override fun run(test: suspend () -> Unit) = runTest { test() }
}

class MemoryVisitRoomsTest : VisitRoomsSuite() {
    override fun newGateway(mode: RegistrationMode) = newGateway(Wing.entries.toSet())
    override fun newGateway(wings: Set<Wing>) = InMemoryGateway(MemorySeed.EMPTY, clock = clock, openWings = wings)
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

    private suspend fun befriend(address: String): String {
        gateway.friends.sendRequest(address)
        others.acceptRequest(address, me)
        return friend().id
    }

    private suspend fun befriendKim(): String {
        others.addUser(kim, "Kim")
        return befriend(kim)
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
    fun aChangeDuringAVisitIsOverAfterSomeTimes() = runTest {
        others.addUser(kim, "Kim", largeRoom("Kim", 700))
        val id = befriend(kim)
        others.changeDuringVisits("b.example", times = 2)
        assertNotNull(gateway.visits.visit(id).library)
        others.changeDuringVisits("b.example", times = 3)
        assertError(409, ApiErrorCode.FRIEND_LIBRARY_CHANGED) { gateway.visits.visit(id) }
    }

    /** P-046: a decline and a block look the same as a letter that waits. */
    @Test
    fun theSenderSeesNoDifferenceAfterADeclineAndABlock() = runTest {
        val seen = listOf<suspend InMemoryGateway.(String) -> Unit>(
            {},
            { friends.declineLetter(it) },
            { friends.addBlock(BlockTarget.Address("oskar@a.example")) },
        ).map { answer ->
            val gateway = InMemoryGateway(domain = "a.example", clock = clock, demoFriends = DemoFriends.EACH_STATE)
            val before = gateway.knownBySender("oskar")
            gateway.answer(gateway.friends.getFriends().letters.first { it.address == "oskar@a.example" }.id)
            before to gateway.knownBySender("oskar")
        }
        for ((before, after) in seen) assertEquals(before, after)
        assertEquals(1, seen.map { it.second }.distinct().size)
        assertEquals(1, seen.first().second.size)
    }

    @Test
    fun manyRequestsStopAtTheLimit() = runTest {
        gateway.requestFromMany(200)
        assertEquals(FriendLimits.MAX_WAITING_REQUESTS, gateway.friends.getFriends().letters.size)
        others.end("asker-1@many.example", me)
        assertEquals(FriendLimits.MAX_WAITING_REQUESTS - 1, gateway.friends.getFriends().letters.size)
    }

    /** P-046: the account of Olga blocks the reader, and nobody has the other name. */
    @Test
    fun aBlockIsInvisibleFromTheOtherSide() = runTest {
        gateway.addDemoFriends()
        val requests = gateway.friends.getFriends().sentRequests.filter { it.address in setOf("olga@a.example", "nobody@b.example") }
        assertEquals(2, requests.size)
        assertEquals(1, requests.map { it.copy(id = "", address = "") }.distinct().size)
        gateway.auth.login(LoginRequest("olga", InMemoryGateway.DEMO_PASSWORD))
        val olga = gateway.friends.getFriends()
        assertEquals(emptyList(), olga.letters)
        assertEquals(listOf("$me@a.example"), olga.blocks.map { (it.target as BlockTarget.Address).address })
    }

    @Test
    fun hasAFriendForEachCombinationOfTheSwitches() = runTest {
        val gateway = InMemoryGateway(domain = "a.example", demoFriends = DemoFriends.EACH_SWITCH, friendCount = 3)
        val friends = gateway.friends.getFriends().friends
        assertEquals(3, friends.count { it.address.endsWith("@many.example") })
        val rooms = friends.filter { it.address.startsWith("see-") }.map { gateway.visits.visit(it.id).library!! }
        assertEquals(16, rooms.size)
        assertEquals(16, rooms.map { it.copy(ownerDisplayName = "", shelves = emptyList(), items = it.items.map { item -> item.copy(id = "") }, cart = it.cart?.map { "" }) }.distinct().size)
        assertEquals(8, rooms.count { it.cart == null })
    }

    /** The table of `addFriendsWithRooms`. */
    @Test
    fun hasAFriendForEachCaseOfTheRooms() = runTest {
        val gateway = InMemoryGateway(domain = "a.example", demoFriends = DemoFriends.EACH_ROOM, openWings = Wing.entries.toSet())
        val friends = gateway.friends.getFriends().friends.associateBy { it.address.substringBefore('@') }
        suspend fun room(name: String, wing: Wing) = assertNotNull(gateway.visits.visit(friends.getValue(name).id, wing = wing).library)
        val rooms = listOf("vera", "theo", "nina", "otto", "rike").associateWith { room(it, Wing.BOOKS).wings }
        val expected = mapOf(
            "vera" to listOf(Wing.VIDEO, Wing.BOOKS, Wing.GAMES), "theo" to Wing.entries, "nina" to listOf(Wing.BOOKS, Wing.GAMES), "otto" to listOf(Wing.VIDEO),
            "rike" to emptyList(),
        )
        assertEquals(expected, rooms)
        val (films, games) = listOf(Wing.VIDEO, Wing.GAMES).map { room("vera", it).items }
        assertEquals(setOf(ItemKind.FILM, ItemKind.SERIES), films.map { it.kind }.toSet())
        assertEquals(12 to 11, films.size to games.size)
        assertTrue(films.any { it.seasons.isNotEmpty() } && games.any { it.ownTotalMinutes != null } && games.any { item -> item.reads.any { it.minutes != null } })
        // Theo hides the progress.
        val hidden = room("theo", Wing.VIDEO).items + room("theo", Wing.GAMES).items
        assertTrue(hidden.all { item -> item.seasons.isEmpty() && item.ownTotalMinutes == null && item.reads.all { it.minutes == null && it.extent == null } })
    }

    @Test
    fun demoHasEachCase() = runTest {
        gateway.addDemoFriends()
        val state = gateway.friends.getFriends()
        val conditions = state.friends.associate { it.address to it.condition }
        assertEquals(
            mapOf(
                "mila@a.example" to FriendCondition.OPEN, "kim@b.example" to FriendCondition.OPEN, "lee@offline.example" to FriendCondition.OPEN,
                "noor@newlock.example" to FriendCondition.NEW_LOCK, "sam@gone.example" to FriendCondition.OPEN,
                "bea@large.example" to FriendCondition.OPEN, "ivo@changing.example" to FriendCondition.OPEN,
                "uma@lockcheck.example" to FriendCondition.OPEN, "max@toolarge.example" to FriendCondition.OPEN,
                "zoe@paused.example" to FriendCondition.OPEN, "pia@old.example" to FriendCondition.OPEN,
                "ron@waiting.example" to FriendCondition.WAITING, "asta@again.example" to FriendCondition.OPEN,
                "liv@invited.example" to FriendCondition.OPEN,
            ),
            conditions,
        )
        assertEquals(
            listOf("finn@cross.example", "ada@b.example", "olga@a.example", "nobody@b.example", "eve@b.example"),
            state.sentRequests.map { it.address },
        )
        assertEquals(listOf("eve@b.example"), state.sentRequests.filter { it.state == SentRequestState.INVITE_NOT_VALID }.map { it.address })
        assertEquals(
            listOf(
                "oskar@a.example" to LetterKind.FRIEND_REQUEST, "gus@newkey.example" to LetterKind.FRIEND_REQUEST,
                "finn@cross.example" to LetterKind.FRIEND_REQUEST, "asta@again.example" to LetterKind.ASKS_AGAIN,
                "liv@invited.example" to LetterKind.INVITE_USED,
            ),
            state.letters.map { it.address to it.kind },
        )
        assertNotNull(state.letters[1].newLock)
        assertEquals(listOf(InviteState.USED, InviteState.OPEN), state.invites.map { it.state })
        val (used, open) = state.invites.map { it.createdAt }
        assertTrue(open - used >= 1.hours, "The two invites have the same order each time.")
        assertEquals(2, state.blocks.size)
        val codes = mapOf(
            "lee@offline.example" to ApiErrorCode.FRIEND_OFFLINE, "sam@gone.example" to ApiErrorCode.NOT_FRIENDS,
            "ivo@changing.example" to ApiErrorCode.FRIEND_LIBRARY_CHANGED, "uma@lockcheck.example" to ApiErrorCode.FRIEND_LOCK_CHECK,
            "max@toolarge.example" to ApiErrorCode.FRIEND_LIBRARY_TOO_LARGE, "zoe@paused.example" to ApiErrorCode.FRIEND_PAUSED,
            "pia@old.example" to ApiErrorCode.FRIEND_INCOMPATIBLE, "noor@newlock.example" to ApiErrorCode.FRIEND_PAUSED,
        )
        for ((address, code) in codes) {
            val id = state.friends.single { it.address == address }.id
            assertEquals(code, assertFailsWith<GatewayException>(address) { gateway.visits.visit(id) }.error?.code, address)
        }
        val large = state.friends.single { it.address == "bea@large.example" }.id
        assertNotNull(gateway.visits.firstPage(large, Wing.BOOKS).nextPage)
        assertTrue(assertNotNull(gateway.visits.visit(large).library).items.size > 2_000)
        val room = assertNotNull(gateway.visits.visit(state.friends.first().id).library)
        assertEquals(7, room.items.size)
        // A missing edition is absent everywhere, also from the shelf.
        val mila = gateway.state.accounts.getValue("mila").wing(Wing.BOOKS).library
        val missing = mila.items.first().recordId
        val visible = mila.visible("Mila", SharingSwitches.DEFAULT) { item -> gateway.state.visitedRecord(item).takeIf { item.recordId != missing } }
        assertEquals(6, visible.items.size)
        assertEquals(visible.items.map { it.id }, visible.shelves.flatMap { it.itemIds } + visible.cart.orEmpty())
        // The own library is the same with and without friends.
        assertEquals(InMemoryGateway().library.getLibrary(), gateway.library.getLibrary())
    }
}
