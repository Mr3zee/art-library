package io.github.mr3zee.artlibrary.common.federation

import io.grpc.Metadata
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.runBlocking
import java.net.InetSocketAddress
import java.util.Collections
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes

/** The loads of documents, which a stranger can watch on an own web server. */
class DocumentLoadSchedulerTest {
    private val clock = TestClock()
    private val peers = InMemoryPeers()
    private val friend = domain("friend.example")
    private val victim = domain("victim.example")
    private val canary = domain("canary.evil.example")
    private val victimKey = InstanceKey.generate()
    private val evilKey = InstanceKey.generate()

    /** The loads of the strangers, the friends, and the own users. Each load for another domain than the canary hangs. */
    private val loads = List(3) { Collections.synchronizedList(mutableListOf<FederationDomain>()) }
    private val results = Collections.synchronizedList(mutableListOf<FederationDomain>())

    private fun scheduler(peers: Peers = this.peers, clock: FederationClock = this.clock, hangs: Boolean = false): DocumentLoadScheduler {
        val groups = loads.iterator()
        return DocumentLoadScheduler(
            peers, clock,
            createLoader = {
                val group = groups.next()
                DocumentLoader { domain ->
                    group += domain
                    if (hangs && domain != canary) awaitCancellation()
                    DocumentLoad.Failed(DocumentLoad.Problem.STATUS)
                }
            },
            // Without another thread, a load starts in `TestClock.advance`.
            dispatcher = Dispatchers.Unconfined,
            onLoad = { domain, _ -> results += domain },
        )
    }

    private fun DocumentLoadScheduler.fail(domain: FederationDomain, source: String?, isKeyMissing: Boolean) {
        signatureFailed(domain, source, isKeyMissing)
        clock.advance(DocumentLoadScheduler.LOAD_DELAY)
    }

    private fun request(clock: FederationClock, from: FederationDomain, keyId: String): IncomingCall {
        val nonce = java.util.Base64.getEncoder().encodeToString(kotlin.random.Random.nextBytes(16))
        val parameters = SignatureParameters(clock.now().epochSecond, nonce, from, keyId)
        val headers = RequestSignature.create(evilKey, "/$CAPABILITIES", ByteArray(1), RECEIVER, parameters).toMetadata()
        headers.put(Metadata.Key.of("x-forwarded-for", Metadata.ASCII_STRING_MARSHALLER), "8.8.8.8")
        return IncomingCall("/$CAPABILITIES", headers, ByteArray(1), InetSocketAddress("127.0.0.1", 1))
    }

    /**
     * An attacker sends forged requests in the name of own domains, then one in the name of the victim, and then one in the
     * name of the canary. With any number of requests, the load of the canary must not show what this instance knows about
     * the victim. The load of the victim hangs, so a queue would show it too.
     */
    @Test
    fun hidesTheVictimFromTheOwnerOfACanary() {
        val states = listOf("unknown", "friend, right key", "friend, other key", "blocked", "loaded before", "own user")
        for (sourceLimits in listOf(true, false)) {
            val visible = states.associateWith { state ->
                (0..31).map { fillers -> isCanaryLoaded(state, sourceLimits, fillers) }
            }
            for ((state, loaded) in visible) assertEquals(visible["unknown"], loaded, "$state, source limits: $sourceLimits")
            // The probe itself works: the canary is loaded until the limit.
            val limit = if (sourceLimits) 5 else 30
            assertEquals(List(32) { it + 2 <= limit }, visible["unknown"])
        }
    }

    private fun isCanaryLoaded(state: String, sourceLimits: Boolean, fillers: Int): Boolean =
        isLoaded(canary, state, emptySet(), sourceLimits) { send ->
            repeat(fillers) { send(domain("n$it.evil.example"), null) }
            send(victim, victimKey.publicKey.id.takeIf { state != "friend, other key" })
        }

    /**
     * Tells if the document of [watched] is loaded after the requests before it.
     *
     * @param before sends forged requests with a claimed domain and key ID. Without an ID, it is the one of the attacker.
     */
    private fun isLoaded(
        watched: FederationDomain,
        state: String,
        friendsOfTheAttacker: Set<FederationDomain>,
        sourceLimits: Boolean = false,
        before: (send: (FederationDomain, String?) -> Unit) -> Unit,
    ): Boolean {
        val clock = TestClock()
        val peers = InMemoryPeers()
        if (state.startsWith("friend")) {
            peers.setKeys(victim, victimKey.publicKey)
            peers.setKnown(victim, true)
        }
        peers.setAllowed(victim, state != "blocked")
        for (friend in friendsOfTheAttacker) peers.setKnown(friend, true)
        loads.forEach { it.clear() }
        scheduler(peers, clock, hangs = true).use { scheduler ->
            val guard = FederationGuard(
                RECEIVER, { receiverKey }, peers, scheduler, SourceAddresses(listOf(checkNotNull(Network.parse("127.0.0.1")))),
                sourceLimits, OpenTelemetry.noop(), clock,
            )

            fun send(from: FederationDomain, keyId: String?) {
                val call = request(clock, from, keyId ?: evilKey.publicKey.id)
                assertNull(guard.start(call.headers, call.address))
                (guard.check(call) as GuardDecision.Reject).afterAnswer()
            }
            if (state == "loaded before") {
                send(victim, null)
                clock.advance(DocumentLoadScheduler.LOAD_DELAY)
                clock.advance(1.minutes)
            }
            if (state == "own user") {
                repeat(29) { runBlocking { scheduler.loadForUser(canary) } }
                loads.forEach { it.clear() }
            }
            before(::send)
            send(watched, null)
            clock.advance(DocumentLoadScheduler.LOAD_DELAY)
            return loads.any { watched in it }
        }
    }

    /** A load that starts while the server sends the answer makes this answer later. */
    @Test
    fun waitsForTheAnswerBeforeEachLookAtTheDomain() {
        var looks = 0
        val watched = object : Peers by peers {
            override fun isKnown(domain: FederationDomain) = peers.isKnown(domain).also { looks++ }
            override fun isAllowed(domain: FederationDomain) = peers.isAllowed(domain).also { looks++ }
        }
        peers.setKnown(friend, true)
        scheduler(watched).use { scheduler ->
            for (domain in listOf(friend, victim)) for (isKeyMissing in listOf(true, false)) {
                val timers = clock.scheduled
                scheduler.signatureFailed(domain, null, isKeyMissing)
                assertEquals(timers + 1, clock.scheduled)
            }
            assertEquals(0, looks)
            clock.advance(99.milliseconds)
            assertEquals(0, looks)
            assertEquals(List(3) { emptyList() }, loads.map { it.toList() })
            clock.advance(1.milliseconds)
            assertEquals(listOf(listOf(victim), listOf(friend), emptyList()), loads.map { it.toList() })
        }
    }

    @Test
    fun keepsLoadsForFriendsAndOwnUsers() = scheduler().use { scheduler ->
        peers.setKnown(friend, true)
        repeat(100) { scheduler.fail(domain("n$it.evil.example"), "$it", true) }
        assertEquals(30, loads[0].size)
        scheduler.fail(friend, "x", true)
        assertEquals(listOf(friend), loads[1].toList())
        runBlocking {
            repeat(30) { assertNotNull(scheduler.loadForUser(domain("own$it.example"))) }
            assertNull(scheduler.loadForUser(domain("own.example")))
        }
        assertEquals(30, loads[2].size)
        // The friends have no common limit.
        for (index in 1..50) {
            peers.setKnown(domain("f$index.example"), true)
            repeat(2) { scheduler.fail(domain("f$index.example"), "x", true) }
        }
        assertEquals(51, loads[1].size)
    }

    /**
     * An attacker has an account on this instance and friendships with 40 own domains. It uses up the limits, names own
     * domains and the victim, and then the last own domain.
     */
    @Test
    fun hidesTheFriendsOfOtherUsersFromAnOwnerOfManyFriends() {
        val own = List(40) { domain("f$it.evil.example") }
        for (state in listOf("unknown", "friend, right key", "friend, other key", "blocked")) for (named in 0..39) {
            isLoaded(own.last(), state, own.toSet()) { send ->
                repeat(30) { send(domain("n$it.evil.example"), null) }
                own.take(named).forEach { send(it, null) }
                send(victim, victimKey.publicKey.id.takeIf { state != "friend, other key" })
            }.also { assertEquals(true, it, "$state, $named own domains") }
        }
    }

    @Test
    fun loadsADomainOneTimeInFiveMinutes() = scheduler().use { scheduler ->
        repeat(3) { scheduler.fail(victim, null, true) }
        clock.advance(4.minutes)
        scheduler.fail(victim, null, true)
        assertEquals(listOf(victim), loads[0].toList())
        clock.advance(1.minutes)
        scheduler.fail(victim, null, true)
        assertEquals(2, loads[0].size)
        await { results.size == 2 }
    }

    @Test
    fun loadsNothingForAStoredKeyOrABlockedDomain() = scheduler().use { scheduler ->
        scheduler.fail(victim, null, false)
        peers.setAllowed(victim, false)
        scheduler.fail(victim, null, true)
        assertNull(runBlocking { scheduler.loadForUser(victim) })
        assertEquals(List(3) { emptyList() }, loads.map { it.toList() })
    }
}
