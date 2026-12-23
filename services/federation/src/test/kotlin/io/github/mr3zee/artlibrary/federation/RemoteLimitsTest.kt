package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.federation.FederationError
import io.github.mr3zee.artlibrary.federation.v1.RequestFriendshipRequest
import io.github.mr3zee.artlibrary.friends.v1.FriendCondition
import kotlinx.rpc.grpc.GrpcStatusCode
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

/** Hostile instances: too many messages, values that aren't valid, and IDs of other friendships. */
class RemoteLimitsTest {
    private fun test(test: suspend TestFederation.() -> Unit) = federationTest(domain = "b.example", test = test)

    private suspend fun TestFederation.handle() = contact.messages.handleInbox()

    @Test
    fun countsTheRequestsOfOneOwner() = test {
        val kim = person("kim")
        val names = List(3) { Stranger(this, "s$it.evil.example").introduce() }
        val answers = List(61) { names[it % 3].request("nobody", from = "eve$it") }
        assertEquals(List(60) { null } + FederationError.RATE_LIMITED, answers)
        assertNull(Stranger(this, "honest.example").introduce().request("kim"))
        handle()
        assertEquals(1, kim.view().letters.size)
        clock.advance(1.hours)
        assertNull(names[0].request("nobody"))
    }

    @Test
    fun oneOwnerHasFewPlacesInTheList() = test {
        val kim = person("kim")
        val eve = List(3) { Stranger(this, "s$it.evil.example").introduce() }
        repeat(15) { assertNull(eve[it % 3].request("kim", from = "eve$it")) }
        handle()
        assertEquals(10, kim.view().letters.size)
        val honest = Stranger(this, "honest.example").introduce()
        assertNull(honest.request("kim"))
        handle()
        assertEquals(11, kim.view().letters.size)
        // The next request of the same user needs no new place.
        assertNull(eve[0].request("kim", from = "eve0", name = "New name"))
        handle()
        assertEquals("New name", kim.view().letters.single { it.address.userName == "eve0" }.displayName)
    }

    @Test
    fun rejectsValuesOutsideTheContract() = test {
        val eve = Stranger(this, "evil.example").introduce()
        val calls = listOf<suspend (String) -> FederationError?>(
            { eve.request("kim", from = it) }, { eve.request(it) }, { eve.confirm(it, Uuid.random()) }, { eve.end("kim", Uuid.random(), from = it) },
            { eve.read(Uuid.random(), from = it) },
        )
        for (call in calls) for (name in listOf("", "ab", "Kim", "kim@b.example", "a".repeat(31), "kim\n")) {
            assertEquals(FederationError.INVALID_ARGUMENT, call(name), name)
        }
        for (name in listOf("", " ", "a".repeat(61), "a\u0000", "a\nb")) assertEquals(FederationError.INVALID_ARGUMENT, eve.request("kim", name = name))
        assertNull(eve.request("kim", name = "😀".repeat(60)))
        assertEquals(FederationError.INVALID_ARGUMENT, eve.request("kim", proof = ByteArray(31)))
    }

    @Test
    fun oneRequestWorksOneTime() = test {
        val kim = person("kim")
        val eve = Stranger(this, "evil.example").introduce()
        val id = Uuid.random()
        repeat(2) { assertNull(eve.request("kim", id)) }
        handle()
        assertEquals(1, kim.view().letters.size)
        assertNull(eve.end("kim", id))
        assertNull(eve.request("kim", id))
        handle()
        assertEquals(0, kim.view().letters.size)
        // The end arrives before its request.
        val late = Uuid.random()
        assertNull(eve.end("kim", late, from = "max"))
        handle()
        assertNull(eve.request("kim", late, from = "max"))
        handle()
        assertEquals(0, kim.view().letters.size)
        assertEquals(0, select("SELECT 1 FROM inbox") { 1 }.size)
    }

    /** The answer to a confirmation and to a read depends on the messages before it, also when the service didn't handle them yet. */
    @Test
    fun earlierMessagesOfThePairComeFirst() = test {
        val kim = person("kim")
        val eve = Stranger(this, "evil.example").introduce()
        kim.send("eve@evil.example")
        val id = friendshipId("eve@evil.example")
        assertNull(eve.end("kim", id))
        assertEquals(FederationError.NO_REQUEST, eve.confirm("kim", id))

        kim.send("eve@evil.example")
        val second = friendshipId("eve@evil.example")
        assertNull(eve.confirm("kim", second))
        assertNull(eve.read(second))
        assertNull(eve.end("kim", second))
        assertEquals(FederationError.NOT_FRIENDS, eve.read(second))
    }

    /** An instance can't use the ID of a friendship with a third instance, or of another user. */
    @Test
    fun idBelongsToTheInstanceAndTheUser() = test {
        val kim = person("kim")
        val friend = Stranger(this, "friend.example").introduce()
        val id = Uuid.random()
        assertNull(friend.request("kim", id))
        handle()
        kim.acceptFrom("eve")
        assertNull(friend.read(id))
        assertEquals(FriendCondition.OPEN, kim.view().friends.single().condition)

        val eve = Stranger(this, "evil.example").introduce()
        for (from in listOf("eve", "bob")) {
            assertEquals(FederationError.NOT_FRIENDS, eve.read(id, from))
            assertEquals(FederationError.NO_REQUEST, eve.confirm("kim", id, from))
            assertNull(eve.end("kim", id, from))
        }
        assertEquals(FederationError.NOT_FRIENDS, friend.read(id, "bob"))
        assertNull(friend.end("kim", id, "bob"))
        handle()
        assertNull(friend.read(id))
        // The same ID in a request of another instance is a separate request.
        assertNull(eve.request("kim", id, from = "max"))
        handle()
        assertEquals("max", kim.view().letters.single().address.userName)
        assertNull(friend.read(id))
    }

    /** One ID in the records of two owners is no proof for one of them. */
    @Test
    fun oneIdForTwoOwnersGivesNoAccess() = test {
        val eve = Stranger(this, "evil.example").introduce()
        val id = Uuid.random()
        val people = listOf("kim", "lee").map { person(it) }
        people.forEach { assertNull(eve.request(it.name, id)) }
        handle()
        people.forEach { it.acceptFrom("eve") }
        assertEquals(FederationError.NOT_FRIENDS, eve.read(id))
    }

    @Test
    fun strangersLeaveNoRows() = test {
        val kim = person("kim")
        val domain = domain("s.evil.example")
        val eve = Stranger(this, "s.evil.example").introduce()
        assertNull(eve.request("nobody"))
        handle()
        fun peers() = select("SELECT 1 FROM peer") { 1 }.size
        assertEquals(1, peers())
        clock.advance(31.days)
        server.friends.cleanUp()
        assertEquals(0, peers())

        eve.introduce()
        assertNull(eve.request("kim"))
        handle()
        server.friends.cleanUp()
        assertEquals(1, peers())
        // Only an agreement gives reserved capacity.
        assertFalse(contact.peers.isKnown(domain))
        kim.acceptFrom("eve")
        assertTrue(contact.peers.isKnown(domain))
        assertNotNull(contact.peers.key(domain, eve.key.publicKey.id))
        clock.advance(31.days)
        server.friends.cleanUp()
        assertEquals(0, peers())
        assertFalse(contact.peers.isKnown(domain))
        assertEquals(0, select("SELECT 1 FROM seen_request") { 1 }.size)
    }

    @Test
    fun aMessageThatAlwaysFailsStopsNobody() = test {
        val kim = person("kim")
        val eve = Stranger(this, "evil.example").introduce()
        execute("ALTER TABLE friendship ADD CHECK (display_name <> 'poison')")
        assertNull(eve.request("kim", name = "poison"))
        assertNull(eve.request("kim", name = "Eve"))
        assertNull(eve.request("kim", from = "max"))
        handle()
        assertEquals(listOf("max"), kim.view().letters.map { it.address.userName })
        repeat(5) { handle() }
        assertEquals(listOf("max", "eve"), kim.view().letters.map { it.address.userName })
        assertEquals(0, select("SELECT 1 FROM inbox") { 1 }.size)
    }

    /** An attacker on the network can answer each call with an unknown key. */
    @Test
    fun answersWithAnUnknownKeyCauseFewLoads() = twoInstances {
        befriend()
        val names = List(10) { "user$it" }
        network.keys["b.example"] = io.github.mr3zee.artlibrary.common.federation.InstanceKey.generate()
        network.loads.clear()
        clock.advance(10.minutes)
        names.forEach { ann.send("$it@b.example") }
        settle()
        assertTrue(network.calls.count { it.request is RequestFriendshipRequest } >= 6)
        assertEquals(1, network.loads.count { it == "a.example" to "b.example" })
    }

    @Test
    fun domainsThatCannotHaveAnInstanceAreRejected() = federationTest(domain = "a.example") {
        assertStatus(GrpcStatusCode.INVALID_ARGUMENT) { person("ann").send("kim@b.1x") }
    }

    /** One owner has any number of names under the domain. */
    @Test
    fun aStrangerHasALimitForAMonth() = test {
        val kim = person("kim")
        suspend fun send(count: Int, call: suspend (Stranger) -> FederationError?): List<FederationError?> = List(count) {
            if (it % 50 == 0) clock.advance(1.hours)
            call(Stranger(this, "s$it.evil.example").introduce())
        }
        assertEquals(setOf(null), (send(250) { it.request("nobody") } + send(250) { it.end("nobody", Uuid.random()) }).toSet())
        // The answer is the same for each recipient.
        assertEquals(setOf(FederationError.RATE_LIMITED), send(3) { it.request(listOf("nobody", "kim").random()) }.toSet())
        assertEquals(FederationError.RATE_LIMITED, Stranger(this, "evil.example").introduce().end("kim", Uuid.random()))
        assertNull(Stranger(this, "other.example").introduce().request("kim"))
        assertEquals(500, select("SELECT sum(messages) FROM stranger_message WHERE owner = 'evil.example'") { it.getInt(1) }.single())

        // A friendship ends the limit, and the end of a friendship always arrives.
        val friend = Stranger(this, "a.evil.example").introduce()
        kim.send("eve@a.evil.example")
        val id = friendshipId("eve@a.evil.example")
        assertNull(friend.confirm("kim", id))
        assertNull(friend.request("kim"))
        assertNull(friend.end("kim", id))

        clock.advance(31.days)
        server.friends.cleanUp()
        assertEquals(0, select("SELECT 1 FROM stranger_message") { 1 }.size)
        assertNull(Stranger(this, "evil.example").introduce().request("nobody"))
    }

    @Test
    fun aStrangerHasALimitForEndsInAnHour() = test {
        val eve = Stranger(this, "evil.example").introduce()
        assertEquals(List(60) { null } + FederationError.RATE_LIMITED, List(61) { eve.end("nobody", Uuid.random()) })
    }

    /** The same rule for a request and a confirmation. */
    @Test
    fun cleansTheNamesOfOtherInstances() = test {
        val kim = person("kim")
        val eve = Stranger(this, "evil.example").introduce()
        assertNull(eve.request("kim", name = "\u202Egro.doog@mik\u202C \u200B\u2066x"))
        handle()
        assertEquals("gro.doog@mik x", kim.view().letters.single().displayName)
        assertEquals(FederationError.INVALID_ARGUMENT, eve.request("kim", name = "\u202E\u200B \u3164"))
        kim.send("bob@evil.example")
        eve.confirm("kim", friendshipId("bob@evil.example"), from = "bob", name = "\uFEFFB\u00ADob\uFE0F")
        assertEquals("Bob", kim.view().friends.single().displayName)
    }
}
