package io.github.mr3zee.artlibrary.common.federation

import io.grpc.Metadata
import io.grpc.Status
import io.opentelemetry.api.OpenTelemetry
import java.net.InetAddress
import java.net.InetSocketAddress
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull

/** The own domain has only one way through the guard: the announced call of the self-test. */
class OwnCallsTest {
    private val clock = TestClock()
    private val ownCalls = OwnCalls()
    private val message = byteArrayOf(1, 2)
    private val peer = InetSocketAddress(InetAddress.getByAddress(byteArrayOf(10, 0, 0, 2)), 4_000)

    private object NoPeers : Peers {
        override fun key(domain: FederationDomain, keyId: String): InstancePublicKey? = null
        override fun isKnown(domain: FederationDomain) = false
        override fun isAllowed(domain: FederationDomain) = false
    }

    private fun guard(sourceLimits: Boolean = true, trusted: List<String> = listOf("10.0.0.2")) = FederationGuard(
        RECEIVER, { receiverKey }, NoPeers, { _, _, _ -> }, SourceAddresses(trusted.map { checkNotNull(Network.parse(it)) }), sourceLimits,
        OpenTelemetry.noop(), clock, ownCalls = ownCalls,
    )

    private fun call(
        nonce: String = NONCE,
        path: String = OwnCalls.PATH,
        key: InstanceKey = receiverKey,
        domain: FederationDomain = RECEIVER,
        destination: FederationDomain = RECEIVER,
        age: Long = 0,
        content: ByteArray = message,
        forwardedFor: String? = "198.51.100.7",
    ): IncomingCall {
        val parameters = SignatureParameters(clock.now().epochSecond - age, nonce, domain, key.publicKey.id)
        val headers = RequestSignature.create(key, path, message, destination, parameters).toMetadata()
        forwardedFor?.let { headers.put(SourceAddresses.FORWARDED_FOR, it) }
        return IncomingCall(path, headers, content, peer)
    }

    private fun assertRejected(guard: FederationGuard, call: IncomingCall, name: String = "") {
        val decision = assertIs<GuardDecision.Reject>(guard.check(call), name)
        assertEquals(Status.Code.UNAUTHENTICATED, decision.status.code, name)
        assertNull(decision.sign, name)
    }

    @Test
    fun rejectsTheOwnDomainWithoutASelfTest() {
        assertRejected(guard(), call())
        // After the end of the self-test too.
        ownCalls.end(ownCalls.announce(NONCE))
        assertRejected(guard(), call())
    }

    @Test
    fun acceptsOnlyTheAnnouncedCallOneTime() {
        val announced = ownCalls.announce(NONCE)
        val guard = guard()
        val wrong = mapOf(
            "another nonce" to call(nonce = "BAECAwQFBgcICQoLDA0ODw=="),
            "another call" to call(path = "/$LIBRARY"),
            "another key" to call(key = callerKey),
            "another domain" to call(domain = CALLER),
            "another destination" to call(destination = CALLER),
            "old" to call(age = 301),
            "from the future" to call(age = -301),
            "another content" to call(content = byteArrayOf(3)),
            "no signature" to IncomingCall(OwnCalls.PATH, Metadata(), message, peer),
        )
        for ((name, call) in wrong) assertRejected(guard, call, name)
        assertNull(announced.source)

        val accepted = assertIs<GuardDecision.Accept>(guard.check(call()))
        assertEquals(VerifiedCaller(RECEIVER, receiverKey.publicKey), accepted.caller)
        assertEquals(SourceState.CLIENT, announced.source)
        val answer = AnswerSummary(0, "", 1, "hash")
        assertEquals(true, AnswerBinding(RECEIVER, RECEIVER, OwnCalls.PATH, NONCE).isSigned(receiverKey.publicKey, answer, accepted.sign(answer)))
        assertRejected(guard, call(), "a copy")
    }

    /** All callers share one address, and a stranger used up the limit. */
    @Test
    fun onlyTheAnnouncedCallPassesTheLimitOfTheSource() {
        val guard = guard(trusted = emptyList())
        fun start(call: IncomingCall) = guard.start(call.headers, call.address)
        repeat(FederationGuard.FAILURES_OF_SOURCE) { assertNull(start(call())) }
        assertNotNull(start(call()))

        val announced = ownCalls.announce(NONCE)
        for (other in listOf(call(nonce = "BAECAwQFBgcICQoLDA0ODw=="), IncomingCall(OwnCalls.PATH, Metadata(), message, peer))) {
            assertEquals(Status.Code.RESOURCE_EXHAUSTED, assertNotNull(start(other)).status.code)
        }
        assertNull(start(call()))
        assertIs<GuardDecision.Accept>(guard.check(call()))
        assertEquals(SourceState.PROXY_NOT_TRUSTED, announced.source)
        // A copy counts, and the self-test gave no place back that it didn't take.
        assertNotNull(start(call()))
    }

    @Test
    fun findsTheStateOfTheProxy() {
        fun state(trusted: List<String>, forwardedFor: String?, limits: Boolean = true): SourceState? {
            val announced = ownCalls.announce(NONCE)
            assertIs<GuardDecision.Accept>(guard(limits, trusted).check(call(forwardedFor = forwardedFor)))
            return announced.source
        }
        val proxy = listOf("10.0.0.2")
        assertEquals(SourceState.CLIENT, state(proxy, "198.51.100.7"))
        // Only the last proxy counts, and a stranger can write the first addresses.
        assertEquals(SourceState.CLIENT, state(proxy, "nonsense, 198.51.100.7"))
        assertEquals(SourceState.PROXY_NOT_TRUSTED, state(emptyList(), "198.51.100.7"))
        assertEquals(SourceState.PROXY_NOT_TRUSTED, state(listOf("10.0.0.3"), null))
        for (header in listOf(null, "nonsense", "10.0.0.2")) assertEquals(SourceState.CLIENT_NOT_NAMED, state(proxy, header), header)
        assertEquals(SourceState.NOT_USED, state(emptyList(), null, limits = false))
    }
}
