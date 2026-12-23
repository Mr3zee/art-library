package io.github.mr3zee.artlibrary.common.federation

import io.grpc.Metadata
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.runBlocking
import java.net.InetSocketAddress
import java.util.Collections
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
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
            onLoad = { domain, _ -> results += domain },
        )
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

    private fun isCanaryLoaded(state: String, sourceLimits: Boolean, fillers: Int): Boolean {
        val clock = TestClock()
        val peers = InMemoryPeers()
        if (state.startsWith("friend")) {
            peers.setKeys(victim, victimKey.publicKey)
            peers.setKnown(victim, true)
        }
        peers.setAllowed(victim, state != "blocked")
        loads.forEach { it.clear() }
        scheduler(peers, clock, hangs = true).use { scheduler ->
            val guard = FederationGuard(
                RECEIVER, { receiverKey }, peers, scheduler, SourceAddresses(listOf(checkNotNull(Network.parse("127.0.0.1")))),
                sourceLimits, OpenTelemetry.noop(), clock,
            )

            fun send(from: FederationDomain, keyId: String = evilKey.publicKey.id) {
                val call = request(clock, from, keyId)
                assertNull(guard.start(call.headers, call.address))
                (guard.check(call) as GuardDecision.Reject).afterAnswer()
            }
            if (state == "loaded before") {
                send(victim)
                clock.advance(1.minutes)
            }
            if (state == "own user") {
                repeat(29) { runBlocking { scheduler.loadForUser(canary) } }
                loads.forEach { it.clear() }
            }
            repeat(fillers) { send(domain("n$it.evil.example")) }
            send(victim, if (state == "friend, other key") evilKey.publicKey.id else victimKey.publicKey.id)
            send(canary)
            return canary in loads[0]
        }
    }

    @Test
    fun keepsLoadsForFriendsAndOwnUsers() = scheduler().use { scheduler ->
        peers.setKnown(friend, true)
        repeat(100) { scheduler.signatureFailed(domain("n$it.evil.example"), "$it", true) }
        assertEquals(30, loads[0].size)
        scheduler.signatureFailed(friend, "x", true)
        assertEquals(listOf(friend), loads[1].toList())
        runBlocking {
            repeat(30) { assertNotNull(scheduler.loadForUser(domain("own$it.example"))) }
            assertNull(scheduler.loadForUser(domain("own.example")))
        }
        assertEquals(30, loads[2].size)
        // The friends have a limit too, but other friends don't lose their next try.
        val others = List(30) { domain("f$it.example") }
        for (other in others) {
            peers.setKnown(other, true)
            scheduler.signatureFailed(other, "x", true)
        }
        assertEquals(30, loads[1].size)
        clock.advance(1.minutes)
        scheduler.signatureFailed(others.last(), "x", true)
        assertEquals(others.last(), loads[1].last())
    }

    @Test
    fun loadsADomainOneTimeInFiveMinutes() = scheduler().use { scheduler ->
        repeat(3) { scheduler.signatureFailed(victim, null, true) }
        clock.advance(4.minutes)
        scheduler.signatureFailed(victim, null, true)
        assertEquals(listOf(victim), loads[0].toList())
        clock.advance(1.minutes)
        scheduler.signatureFailed(victim, null, true)
        assertEquals(2, loads[0].size)
        await { results.size == 2 }
    }

    @Test
    fun loadsNothingForAStoredKeyOrABlockedDomain() = scheduler().use { scheduler ->
        scheduler.signatureFailed(victim, null, false)
        peers.setAllowed(victim, false)
        scheduler.signatureFailed(victim, null, true)
        assertNull(runBlocking { scheduler.loadForUser(victim) })
        assertEquals(List(3) { emptyList() }, loads.map { it.toList() })
    }
}
