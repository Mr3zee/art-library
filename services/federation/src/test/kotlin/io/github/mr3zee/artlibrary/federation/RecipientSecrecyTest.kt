package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.federation.FederationError.NOT_FRIENDS
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.federation.friends.isNobody
import io.github.mr3zee.artlibrary.federation.friends.nobody
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.uuid.Uuid

/** P-046: no other instance can learn if a user exists, declined a request, or blocks it. Each test is an attack. */
class RecipientSecrecyTest {
    private fun test(test: suspend TestFederation.() -> Unit) = federationTest(domain = "b.example", test = test)

    private suspend fun TestFederation.handle() = contact.messages.handleInbox()

    private fun TestFederation.count(table: String): Int = select("SELECT count(*) FROM $table") { it.getInt(1) }.single()

    private fun TestFederation.acceptsKeyOf(stranger: Stranger): Boolean =
        contact.peers.key(domain(stranger.domain), stranger.key.publicKey.id) != null

    /** The attacker has a friend, and sends the ID of this friendship to another name. */
    @Test
    fun aReadDoesNotDependOnOtherRequestsWithItsId() = test {
        val eve = Stranger(this, "evil.example").introduce()
        val ally = person("ally")
        val victim = person("victim")
        val id = Uuid.random()
        eve.request("ally", id)
        handle()
        ally.acceptFrom("eve")
        assertNull(eve.read(id))
        for (step in listOf<suspend () -> Unit>(
            { eve.request("nobody", id) },
            { eve.request("victim", id) },
            { victim.declineFrom("eve") },
            { victim.block("eve@evil.example") },
        )) {
            step()
            handle()
            assertNull(eve.read(id))
        }
    }

    /** The attacker has no friend. The read must not look up an account when only a request has the ID. */
    @Test
    fun aReadWithTheIdOfARequestIsARequestForNobody() = test {
        val eve = Stranger(this, "evil.example").introduce()
        person("victim")
        val (known, unknown) = List(2) { Uuid.random() }
        eve.request("victim", known)
        eve.request("nobody", unknown)
        handle()
        for (id in listOf(known, unknown)) {
            val before = library.lookups
            assertEquals(NOT_FRIENDS, eve.read(id))
            assertEquals(before, library.lookups)
        }
        Person(this, library.owner("victim")).declineFrom("eve")
        val before = library.lookups
        assertEquals(NOT_FRIENDS, eve.read(known))
        assertEquals(before, library.lookups)
    }

    /** One stranger for each recipient. All of them must see the same. */
    private suspend fun TestFederation.requestToEachKindOfRecipient(): List<Stranger> {
        person("victim")
        person("blocking").blockDomain("e3.example")
        person("declining")
        val strangers = listOf("victim", "nobody", "blocking", "declining").mapIndexed { index, name ->
            Stranger(this, "e${index + 1}.example").introduce().also { it.request(name) }
        }
        handle()
        Person(this, library.owner("declining")).declineFrom("eve")
        return strangers
    }

    @Test
    fun theOwnRowStaysForEachRecipient() = test {
        val strangers = requestToEachKindOfRecipient()
        clock.advance(61.minutes)
        server.friends.cleanUp()
        for (stranger in strangers) assertTrue(acceptsKeyOf(stranger), stranger.domain)
        clock.advance(30.days)
        server.friends.cleanUp()
        assertEquals(4, count("peer"))
        clock.advance(1.days)
        server.friends.cleanUp()
        assertEquals(0, count("peer"))
    }

    @Test
    fun noDocumentLoadsForARequestAlone() = test {
        val strangers = requestToEachKindOfRecipient()
        network.loads.clear()
        clock.advance(24.hours)
        contact.delivery.run()
        assertEquals(emptyList(), network.loads)
        // Without a load on a schedule, a key ends as the one of a stranger. The next call makes the service load the document.
        for (stranger in strangers) assertTrue(!acceptsKeyOf(stranger), stranger.domain)

        Person(this, library.owner("victim")).acceptFrom("eve")
        assertTrue(acceptsKeyOf(strangers[0]))
        contact.delivery.run()
        assertEquals(setOf("e1.example"), network.loads.map { it.second }.toSet())
    }

    @Test
    fun anUnknownNameHasItsOwnAccount() {
        assertEquals(nobody("kim"), nobody("kim"))
        assertTrue(nobody("kim") != nobody("ann"))
        assertTrue(isNobody(nobody("kim")) && !isNobody(Uuid.random()))
    }

    /** Otherwise the lookups for unknown names get slower with each request of an attacker. */
    @Test
    fun requestsToUnknownNamesLeaveNoRecords() = test {
        val eve = Stranger(this, "evil.example").introduce()
        val id = Uuid.random()
        repeat(3) { eve.request("nobody") }
        eve.request("nobody", id)
        eve.end("nobody", id)
        eve.end("nobody", Uuid.random())
        handle()
        server.friends.cleanUp()
        assertEquals(0, count("friendship"))
        // The IDs stay, so a late message has no effect.
        assertEquals(5, count("seen_request"))
    }

    /** After a failed load, the key of a stranger must not become usable again. */
    @Test
    fun aFailedLoadDoesNotExtendAKey() = test {
        val eve = Stranger(this, "evil.example").introduce()
        eve.request("nobody")
        clock.advance(24.hours)
        contact.peers.update(domain(eve.domain), FAILED_LOAD())
        assertTrue(!acceptsKeyOf(eve))
        eve.introduce()
        assertTrue(acceptsKeyOf(eve))
    }

    @Test
    fun anOldKeyEndsForEachRecipient() = test {
        val strangers = requestToEachKindOfRecipient()
        val oldKeys = strangers.associateWith { it.key.publicKey.id }
        for (stranger in strangers) {
            stranger.key = InstanceKey.generate()
            stranger.introduce()
        }
        for (gap in listOf(1, 2, 3)) {
            clock.advance(gap.hours)
            strangers.forEach { it.introduce() }
        }
        for (stranger in strangers) {
            assertNull(contact.peers.key(domain(stranger.domain), oldKeys.getValue(stranger)), stranger.domain)
            assertTrue(acceptsKeyOf(stranger), stranger.domain)
        }
        // The letter with the old key still shows the change.
        val victim = Person(this, library.owner("victim"))
        val lock = victim.view().letters.single().newLock
        assertEquals(oldKeys.getValue(strangers[0]) to strangers[0].key.publicKey.id, lock.knownKeyId to lock.offeredKeyId)
    }
}
