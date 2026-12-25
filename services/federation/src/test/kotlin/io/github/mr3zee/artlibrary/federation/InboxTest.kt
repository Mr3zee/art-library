package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.federation.CallKind
import io.github.mr3zee.artlibrary.common.federation.FederationError
import io.github.mr3zee.artlibrary.common.federation.FederationException
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.federation.friends.AccountDirectory
import io.github.mr3zee.artlibrary.federation.friends.LocalAccount
import io.github.mr3zee.artlibrary.federation.instance.FederationMode
import io.github.mr3zee.artlibrary.federation.instance.Instance
import io.github.mr3zee.artlibrary.federation.peers.KnownPeers
import io.github.mr3zee.artlibrary.federation.remote.Caller
import io.github.mr3zee.artlibrary.federation.remote.INBOX_PLACES_OF_OWNER
import io.github.mr3zee.artlibrary.federation.remote.ReceivedMessages
import io.github.mr3zee.artlibrary.federation.v1.ConfirmFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.RequestFriendshipRequest
import io.github.mr3zee.artlibrary.federation.v1.invoke
import java.sql.DriverManager
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes
import kotlin.time.measureTime
import kotlin.uuid.Uuid
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import kotlinx.io.bytestring.ByteString

/** The messages of other instances that wait: the places of each registrable domain, and the turns of the senders. */
class InboxTest {
    private fun TestFederation.waiting(domain: String = "%"): Int =
        select("SELECT count(*) FROM inbox WHERE domain LIKE '$domain'") { it.getInt(1) }.single()

    /** The end of a friendship has no limit in 1 hour, so only the places in the inbox stop an instance with a friend. */
    @Test
    fun fiveHostileDomainsCannotFillTheInbox() = federationTest(domain = "b.example") {
        val hostile = List(5) { Stranger(this, "a.evil$it.example").also { eve -> eve.befriend(person("ally$it")) } }
        for (eve in hostile) {
            execute(
                """
                INSERT INTO inbox (domain, owner, sender_user_name, recipient_user_name, kind, friendship_id, key, received_at)
                SELECT '${eve.domain}', '${eve.domain.removePrefix("a.")}', 'eve' || n, 'nobody', 'END', gen_random_uuid(),
                    '\x${eve.key.publicKey.toByteArray().toHexString()}', '${clock.now()}' FROM generate_series(2, $INBOX_PLACES_OF_OWNER) n
                """,
            )
            assertNull(eve.end("nobody", Uuid.random()))
            repeat(3) { assertEquals(FederationError.RATE_LIMITED, eve.end("nobody", Uuid.random())) }
        }
        assertEquals(5 * INBOX_PLACES_OF_OWNER, waiting())

        val kim = person("kim")
        assertNull(Stranger(this, "honest.example").introduce().request("kim"))
        coroutineScope {
            val job = launch { contact.messages.handleInbox() }
            while (waiting("honest.example") > 0) delay(1.milliseconds)
            job.cancel()
        }
        assertEquals(1, kim.view().letters.size)
        // One message of each hostile domain goes first. The other ones are of the time between the last look at the database and the cancel.
        val handled = 5 * INBOX_PLACES_OF_OWNER - waiting()
        assertTrue(handled < 100, "$handled hostile messages came before the honest one")
        // The handled messages left places.
        assertNull(hostile[0].end("nobody", Uuid.random()))
    }

    /** With all domains together, the complete inbox still has its limit. */
    @Test
    fun theInboxHasALimitForAllDomains() = federationTest(domain = "b.example") {
        val eve = Stranger(this, "evil.example").introduce()
        fun fill(count: Int) = execute(
            """
            INSERT INTO inbox (domain, owner, sender_user_name, recipient_user_name, kind, friendship_id, key, received_at)
            SELECT 'd' || n || '.example', 'd' || n || '.example', 'eve', 'nobody', 'END', gen_random_uuid(), decode(repeat('00', 32), 'hex'),
                '${clock.now()}' FROM generate_series(1, $count) n
            """,
        )
        fill(9_998)
        // The IDs have a gap, so the number of the messages decides.
        execute("SELECT nextval(pg_get_serial_sequence('inbox', 'id')) FROM generate_series(1, 100)")
        repeat(2) { assertNull(eve.request("nobody")) }
        assertEquals(FederationError.RATE_LIMITED, eve.request("nobody"))
        assertEquals(FederationError.RATE_LIMITED, eve.end("nobody", Uuid.random()))
        assertEquals(10_000, waiting())
    }

    @Test
    fun subdomainsShareTheirPlaces() = TestFederation(domain = "b.example", inboxPlacesOfOwner = 4).use { app ->
        runBlocking {
            val names = listOf("evil.example", "a.evil.example", "b.a.evil.example").map { Stranger(app, it).introduce() }
            assertEquals(List(4) { null } + List(5) { FederationError.RATE_LIMITED }, List(9) { names[it % 3].request("nobody") })
            assertNull(Stranger(app, "evil.org").introduce().request("nobody"))
        }
    }

    /**
     * P-046: above the limit, the answer, the statements, and the time are the same for each recipient, also for a friend whose friendship is
     * paused.
     */
    @Test
    fun theAnswerWithoutAPlaceTellsNothingAboutTheRecipient() =
        TestFederation(domain = "b.example", inboxPlacesOfOwner = 3, equalTime = 100.milliseconds).use { app ->
            runBlocking {
                val eve = Stranger(app, "evil.example").introduce()
                val people = listOf("waiting", "declining", "blocking", "friend").associateWith { app.person(it) }
                val ids = (people.keys + "unknown").associateWith { Uuid.random() }
                for (name in people.keys - "blocking") {
                    assertNull(eve.request(name, ids.getValue(name)))
                    app.contact.messages.handleInbox()
                }
                people.getValue("declining").declineFrom("eve")
                people.getValue("blocking").block("eve@evil.example")
                people.getValue("friend").acceptFrom("eve")
                assertNull(eve.read(ids.getValue("friend")))
                repeat(3) { assertNull(eve.end("nobody", Uuid.random(), from = "max")) }
                app.execute("UPDATE friendship SET friend_key = decode(repeat('00', 32), 'hex') WHERE state = 'ACTIVE'")
                for ((name, id) in ids) {
                    for (call in listOf<suspend () -> FederationError?>({ eve.end(name, id) }, { eve.request(name) })) {
                        val time = measureTime { assertEquals(FederationError.RATE_LIMITED, call(), name) }
                        assertTrue(time >= 100.milliseconds, "$name: $time")
                    }
                }
                assertEquals(3, app.waiting())
            }
        }

    // The turns of the senders, with virtual time.

    /** The lookup of the user "slow" takes [LONG_TURN]. */
    private class Accounts : AccountDirectory {
        private val ids = mutableMapOf<String, Uuid>()
        override suspend fun byId(id: Uuid) = ids.entries.find { it.value == id }?.let { LocalAccount(id, it.key, it.key) }
        override suspend fun byUserName(userName: String): LocalAccount {
            if (userName == "slow") delay(LONG_TURN)
            return LocalAccount(ids.getOrPut(userName) { Uuid.random() }, userName, userName)
        }

        override suspend fun inactiveIds() = emptySet<Uuid>()
    }

    private class Turns(val messages: ReceivedMessages, private val senders: Map<String, Caller>, private val count: (String) -> Int) {
        /** The number of the signals that start the job. */
        var signals = 0

        fun waiting(domain: String) = count(domain)

        suspend fun request(domain: String, to: String) = messages.request(senders.getValue(domain), RequestFriendshipRequest {
            friendshipId = ID
            senderUserName = "eve"
            senderDisplayName = "Eve"
            recipientUserName = to
        })

        /** Returns `null`, or the error of the answer. */
        private suspend fun errorOf(call: suspend () -> Unit): FederationError? = try {
            call()
            null
        } catch (e: FederationException) {
            e.error
        }

        /** Waits for the turn of the sender, and then handles the waiting messages to [to]. */
        suspend fun confirm(domain: String, to: String) = errorOf {
            messages.confirm(senders.getValue(domain), ConfirmFriendshipRequest {
                friendshipId = ID
                accepterUserName = "eve"
                accepterDisplayName = "Eve"
                requesterUserName = to
            })
        }

        suspend fun read(domain: String, call: CallKind) = errorOf { messages.authorizeRead(senders.getValue(domain), ID, "eve", call) }
    }

    @OptIn(ExperimentalCoroutinesApi::class)
    private fun turnsTest(test: suspend TestScope.(Turns) -> Unit) = runTest {
        val config = TestPostgres.createDatabase("federation")
        val clock = TestClock()
        // The time stands still during a transaction.
        ServiceDatabase.open("federation", config, StandardTestDispatcher(testScheduler)).use { database ->
            val instance = Instance.open(database, "b.example", FederationMode.OPEN)
            val peers = KnownPeers(database, instance, clock)
            val senders = listOf("evil.example", "honest.example").associateWith { name ->
                val key = InstanceKey.generate()
                peers.strangers.update(documentOf(name, key), clock.now())
                Caller(domain(name), key.publicKey)
            }
            lateinit var turns: Turns
            val messages = ReceivedMessages(
                database, Accounts(), instance, peers, clock, EqualTime(exactWait = Duration.ZERO) { currentTime * 1_000_000 }, onReceived = { turns.signals++ }, onNewMessage = {},
            )
            turns = Turns(messages, senders) { domain ->
                DriverManager.getConnection(config.jdbcUrl, config.user, config.password).use { connection ->
                    connection.createStatement().executeQuery("SELECT count(*) FROM inbox WHERE domain = '$domain'").use { it.next(); it.getInt(1) }
                }
            }
            test(turns)
        }
    }

    /** Above the time limit, the caller doesn't get the signed answer, and its next call works in vain too. */
    @Test
    @OptIn(ExperimentalCoroutinesApi::class)
    fun aCallGivesUpItsTurnBeforeItsCaller() = turnsTest { turns ->
        turns.request("evil.example", "slow")
        val holder = launch { assertEquals(FederationError.NO_REQUEST, turns.confirm("evil.example", "slow")) }
        testScheduler.runCurrent()
        val calls = mapOf<CallKind, suspend () -> FederationError?>(
            CallKind.MESSAGE to { turns.confirm("evil.example", "other") },
            CallKind.LIBRARY to { turns.read("evil.example", CallKind.LIBRARY) },
            CallKind.COVER to { turns.read("evil.example", CallKind.COVER) },
        )
        assertEquals(CallKind.entries.toSet(), calls.keys)
        for ((kind, call) in calls) {
            val start = currentTime
            assertEquals(FederationError.RATE_LIMITED, call())
            val time = (currentTime - start).milliseconds
            // A read has two checks before its first message.
            assertTrue(time > Duration.ZERO && time * 2 < kind.patience, "$kind: $time")
        }
        holder.join()
    }

    /**
     * Each search for a waiting message is in a fixed time. Its own time depends on the length of the work before it, so a search between two
     * fixed times would show that length.
     */
    @Test
    @OptIn(ExperimentalCoroutinesApi::class)
    fun aCallHasNoSearchBetweenTwoFixedTimes() = turnsTest { turns ->
        for (messages in 0..2) {
            repeat(messages) { turns.request("evil.example", "ann") }
            val start = currentTime
            assertEquals(FederationError.NO_REQUEST, turns.confirm("evil.example", "ann"))
            // One for each message, one for the search that finds nothing, and one for the confirmation.
            assertEquals((messages + 2) * EQUAL_TIME.inWholeMilliseconds, currentTime - start, "$messages messages")
        }
    }

    @Test
    @OptIn(ExperimentalCoroutinesApi::class)
    fun theJobNeverWaitsForASender() = turnsTest { turns ->
        turns.request("evil.example", "slow")
        turns.request("evil.example", "ann")
        turns.request("honest.example", "ann")
        // The call has the turn of its sender, and it handles only the messages to "slow".
        val call = launch { assertEquals(FederationError.NO_REQUEST, turns.confirm("evil.example", "slow")) }
        testScheduler.runCurrent()
        val signals = turns.signals
        val start = currentTime
        turns.messages.handleInbox()
        assertEquals(50, currentTime - start)
        assertEquals(0, turns.waiting("honest.example"))
        assertEquals(2, turns.waiting("evil.example"))
        assertEquals(signals, turns.signals)

        call.join()
        assertEquals(1, turns.waiting("evil.example"))
        // The end of the turn starts the job again, so the skipped message doesn't wait for the next interval.
        assertEquals(signals + 1, turns.signals)
        turns.messages.handleInbox()
        assertEquals(0, turns.waiting("evil.example"))
        // Nothing waits for the job any more.
        assertEquals(FederationError.NO_REQUEST, turns.confirm("evil.example", "ann"))
        assertEquals(signals + 1, turns.signals)
    }

    private companion object {
        val ID = ByteString(ByteArray(16) { 1 })

        /** Longer than each caller waits. */
        val LONG_TURN = 1.minutes
    }
}
