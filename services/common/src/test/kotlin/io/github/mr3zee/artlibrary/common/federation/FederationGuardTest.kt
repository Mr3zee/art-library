package io.github.mr3zee.artlibrary.common.federation

import io.grpc.Metadata
import io.grpc.Status
import io.opentelemetry.api.OpenTelemetry
import java.net.InetSocketAddress
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

/** The rules of the real guard, with a clock of the test. */
class FederationGuardTest {
    private val path = "/$CAPABILITIES"
    private val friend = CALLER
    private val stranger = domain("stranger.example")
    private val unknown = domain("unknown.example")
    private val otherKey = InstanceKey.generate()

    private inner class Fixture(
        sourceLimits: Boolean = false,
        nonces: (FederationClock) -> NonceStore = { NonceStore(it) },
        peers: Peers? = null,
    ) {
        val clock = TestClock()
        val memory = InMemoryPeers().apply {
            setKeys(friend, callerKey.publicKey)
            setKnown(friend, true)
            setKeys(stranger, callerKey.publicKey)
        }
        val loads = mutableListOf<Pair<FederationDomain, String?>>()
        var failures = 0
        val guard = FederationGuard(
            RECEIVER, { receiverKey }, peers ?: memory,
            { domain, source, isKeyMissing ->
                failures++
                if (isKeyMissing) loads += domain to source
            },
            SourceAddresses(listOf(checkNotNull(Network.parse("127.0.0.1")))), sourceLimits, OpenTelemetry.noop(), clock,
            nonces(clock),
        )

        fun request(
            from: FederationDomain = friend,
            key: InstanceKey = callerKey,
            to: FederationDomain = RECEIVER,
            signedPath: String = path,
            message: ByteArray = byteArrayOf(1),
            sentMessage: ByteArray = message,
            source: String = "8.8.8.8",
            change: Metadata.() -> Unit = {},
        ): IncomingCall {
            val signed = RequestSigner(from, clock) { key }.signerFor(to, receiverKey.publicKey).sign(signedPath, message)
            signed.headers.put(FORWARDED_FOR, source)
            return IncomingCall(path, signed.headers.apply(change), sentMessage, InetSocketAddress("127.0.0.1", 1))
        }

        /** Runs the complete way of a call, as the interceptor does. */
        fun check(call: IncomingCall): GuardDecision {
            guard.start(call.headers, call.address)?.let { return it }
            return guard.check(call).also { if (it is GuardDecision.Reject) it.afterAnswer() }
        }
    }

    private class Answer(val status: Status.Code, val trailers: Map<String, String?>, val isSigned: Boolean) {
        override fun toString() = "$status $trailers $isSigned"
    }

    private fun GuardDecision.answer(): String {
        assertIs<GuardDecision.Reject>(this)
        assertNull(status.description)
        assertNull(status.cause)
        val texts = trailers.keys().associateWith { trailers.get(Metadata.Key.of(it, Metadata.ASCII_STRING_MARSHALLER)) }
        return Answer(status.code, texts, sign != null).toString()
    }

    private fun GuardDecision.accept(): GuardDecision.Accept {
        assertTrue(this is GuardDecision.Accept, if (this is GuardDecision.Reject) answer() else "")
        return this
    }

    @Test
    fun givesTheCallerOfAValidRequest(): Unit = with(Fixture()) {
        assertEquals(VerifiedCaller(friend, callerKey.publicKey), check(request()).accept().caller)
        assertEquals(VerifiedCaller(stranger, callerKey.publicKey), check(request(stranger)).accept().caller)
        assertEquals(emptyList(), loads)
    }

    @Test
    fun givesOneGeneralAnswer(): Unit = with(Fixture()) {
        memory.setAllowed(domain("blocked.example"), false)
        memory.setKeys(domain("blocked.example"), callerKey.publicKey)
        memory.setAllowed(domain("unknown-blocked.example"), false)
        fun Metadata.twice(key: Metadata.Key<String>) = put(key, get(key)!!)
        val calls = mapOf(
            "wrong key of a friend" to request(key = otherKey),
            "unknown domain" to request(unknown),
            "wrong key of a blocked domain" to request(domain("blocked.example"), otherKey),
            "unknown blocked domain" to request(domain("unknown-blocked.example")),
            "own domain" to request(RECEIVER, receiverKey),
            "changed message" to request(sentMessage = byteArrayOf(2)),
            "other path" to request(signedPath = "/$LIBRARY"),
            "no headers" to IncomingCall(path, Metadata(), byteArrayOf(1), null),
            "two signatures" to request { twice(FederationMetadata.SIGNATURE) },
            "two inputs" to request { twice(FederationMetadata.SIGNATURE_INPUT) },
            "two destinations" to request { twice(FederationMetadata.DESTINATION) },
            "two digests" to request { twice(FederationMetadata.CONTENT_DIGEST) },
        )
        for ((name, call) in calls) assertEquals("UNAUTHENTICATED {} false", check(call).answer(), name)
        assertEquals(listOf(friend, unknown, domain("blocked.example"), domain("unknown-blocked.example")), loads.map { it.first })
    }

    /** The signature is right for the key that signed it, but the domain has another key. */
    @Test
    fun acceptsOnlyTheKeysOfTheDomain(): Unit = with(Fixture()) {
        memory.setKeys(friend, otherKey.publicKey)
        assertEquals("UNAUTHENTICATED {} false", check(request()).answer())
        memory.setKeys(friend, otherKey.publicKey, callerKey.publicKey)
        for (key in listOf(callerKey, otherKey)) assertEquals(key.publicKey, check(request(key = key)).accept().caller.key)
    }

    @Test
    fun acceptsNoOtherKeyFromTheStore() {
        val confused = object : Peers {
            override fun key(domain: FederationDomain, keyId: String) = callerKey.publicKey
            override fun isKnown(domain: FederationDomain) = true
            override fun isAllowed(domain: FederationDomain) = true
        }
        with(Fixture(peers = confused)) {
            check(request()).accept()
            val clock = clock.time.epochSecond
            val parameters = SignatureParameters(clock, NONCE, friend, otherKey.publicKey.id)
            val headers = RequestSignature.create(callerKey, path, byteArrayOf(1), RECEIVER, parameters).toMetadata()
            assertEquals("UNAUTHENTICATED {} false", check(IncomingCall(path, headers, byteArrayOf(1), null)).answer())
        }
    }

    @Test
    fun revealsTheDestinationAndTheTimeInThisOrder(): Unit = with(Fixture()) {
        val wrongDestination = "UNAUTHENTICATED {art-library-reason=WRONG_DESTINATION} false"
        val wrongTime = "UNAUTHENTICATED {art-library-reason=CLOCK_SKEW, art-library-time=1782212400} false"
        val now = clock.time
        for (offset in listOf(-301L, 301L)) {
            clock.time = now.plusSeconds(offset)
            val old = listOf(request(), request(unknown), request(to = domain("c.example")))
            clock.time = now
            assertEquals(listOf(wrongTime, wrongTime, wrongDestination), old.map { check(it).answer() })
        }
        assertEquals(wrongDestination, check(request(unknown, to = domain("c.example"))).answer())
        for (offset in listOf(-300L, 300L)) {
            clock.time = now.plusSeconds(offset)
            val old = request()
            clock.time = now
            check(old).accept()
        }
        assertEquals(emptyList(), loads)
    }

    /** The clock of the caller is 5 minutes ahead, so the request stays valid for 10 minutes. */
    @Test
    fun acceptsEachRequestOnlyOneTime(): Unit = with(Fixture()) {
        clock.time = clock.time.plusSeconds(300)
        val call = request()
        clock.time = clock.time.minusSeconds(300)
        check(call).accept()
        repeat(60) {
            assertEquals("UNAUTHENTICATED {} true", check(call).answer())
            clock.advance(10.seconds)
        }
        assertEquals("UNAUTHENTICATED {} true", check(call).answer())
        clock.advance(1.seconds)
        assertTrue("CLOCK_SKEW" in check(call).answer())
    }

    /** A second use, a blocked domain, and a full store cost a check and a signature, so they have the limit too. */
    @Test
    fun limitsAlsoTheRefusedCallsOfADomain() {
        val limited = "RESOURCE_EXHAUSTED {art-library-reason=RATE_LIMITED, art-library-retry-after=60} true"
        with(Fixture()) {
            val call = request()
            repeat(600) { check(call) }
            assertEquals(limited, check(call).answer())
        }
        with(Fixture()) {
            memory.setAllowed(friend, false)
            repeat(600) { assertTrue("INSTANCE_NOT_ALLOWED" in check(request()).answer()) }
            assertEquals(limited, check(request()).answer())
        }
    }

    @Test
    fun storesNoNonceOfARefusedCall(): Unit = with(Fixture(nonces = { NonceStore(it, total = 1_000) })) {
        memory.setAllowed(friend, false)
        val blocked = request()
        assertTrue("INSTANCE_NOT_ALLOWED" in check(blocked).answer())
        memory.setAllowed(friend, true)
        check(blocked).accept().onEnd()
        repeat(598) { check(request()).accept().onEnd() }
        val limited = request()
        assertTrue("RATE_LIMITED" in check(limited).answer())
        clock.advance(1.minutes)
        check(limited).accept().onEnd()
    }

    @Test
    fun givesTheTokenOfASourceBackOnlyForAGoodCall() {
        for (isBlocked in listOf(true, false)) with(Fixture(sourceLimits = true)) {
            memory.setAllowed(friend, !isBlocked)
            val call = request()
            repeat(61) { check(call) }
            assertTrue("retry-after=60} false" in check(request(stranger)).answer(), "blocked: $isBlocked")
        }
    }

    /** The owner of one name makes any number of names under it. */
    @Test
    fun letsNoStrangerTakeTheNoncesOfOthers(): Unit = with(Fixture()) {
        val names = List(5) { domain("n$it.evil.example") }
        for (name in names) memory.setKeys(name, callerKey.publicKey)
        repeat(2_000) { index ->
            val decision = check(request(names[index % names.size]))
            if (decision is GuardDecision.Accept) decision.onEnd()
            assertEquals(index < 200, decision is GuardDecision.Accept)
        }
        check(request(stranger)).accept()
    }

    @Test
    fun limitsTheFailuresOfAnIpv6Site(): Unit = with(Fixture(sourceLimits = true)) {
        val answers = List(301) { check(request(unknown, source = "2a00:1:2:${(it / 50).toString(16)}::1")).answer() }
        assertEquals(300, answers.count { it == "UNAUTHENTICATED {} false" })
        assertTrue("RATE_LIMITED" in answers.last())
        check(request(source = "2a00:1:3::1")).accept()
    }

    @Test
    fun rejectsCallsWithAFullNonceStore(): Unit = with(Fixture(nonces = { NonceStore(it, total = 4, strangers = 2) })) {
        repeat(2) { check(request(stranger)).accept() }
        val full = "RESOURCE_EXHAUSTED {art-library-reason=RATE_LIMITED, art-library-retry-after=60} true"
        assertEquals(full, check(request(stranger)).answer())
        repeat(2) { check(request()).accept() }
        assertEquals(full, check(request()).answer())
        clock.advance(NonceStore.KEEP_TIME + 1.seconds)
        check(request()).accept()
    }

    @Test
    fun tellsABlockedInstanceOnlyWithAValidSignature(): Unit = with(Fixture()) {
        memory.setAllowed(friend, false)
        assertEquals("PERMISSION_DENIED {art-library-reason=INSTANCE_NOT_ALLOWED} true", check(request()).answer())
        assertEquals("UNAUTHENTICATED {} false", check(request(key = otherKey)).answer())
    }

    @Test
    fun limitsTheCallsOfADomain(): Unit = with(Fixture()) {
        repeat(600) { check(request()).accept().onEnd() }
        clock.advance(20.seconds)
        assertEquals(
            "RESOURCE_EXHAUSTED {art-library-reason=RATE_LIMITED, art-library-retry-after=40} true", check(request()).answer(),
        )
        check(request(stranger)).accept()
        clock.advance(40.seconds)
        check(request()).accept()
    }

    @Test
    fun limitsTheFailuresOfASource(): Unit = with(Fixture(sourceLimits = true)) {
        repeat(100) { check(request()).accept().onEnd() }
        repeat(60) { assertEquals("UNAUTHENTICATED {} false", check(request(unknown)).answer()) }
        val limited = "RESOURCE_EXHAUSTED {art-library-reason=RATE_LIMITED, art-library-retry-after=60} false"
        assertEquals(limited, check(request(unknown)).answer())
        // The answer comes before the check, so it is the same for a friend and for a broken request.
        assertEquals(limited, check(request()).answer())
        assertEquals(limited, check(request { discardAll(FederationMetadata.SIGNATURE_INPUT) }).answer())
        check(request(source = "8.8.4.4")).accept()
        clock.advance(1.minutes)
        check(request()).accept()
        assertEquals(unknown to "8.8.8.8", loads.first())
    }

    /** One source starts many calls and never completes them. */
    @Test
    fun countsCallsThatNeverEndAsFailures(): Unit = with(Fixture(sourceLimits = true)) {
        val call = request()
        repeat(60) { assertNull(guard.start(call.headers, call.address)) }
        assertNotNull(guard.start(call.headers, call.address))
    }

    @Test
    fun hasNoSourceLimitsAfterTheSwitch(): Unit = with(Fixture(sourceLimits = false)) {
        repeat(200) { assertEquals("UNAUTHENTICATED {} false", check(request(unknown)).answer()) }
        check(request()).accept()
        assertEquals(unknown to null, loads.first())
    }

    @Test
    fun loadsNoDocumentsAfterTheTotalLimitOfFailures(): Unit = with(Fixture()) {
        repeat(600) { check(request(unknown)) }
        assertEquals(600, loads.size)
        repeat(10) { assertEquals("UNAUTHENTICATED {} false", check(request(unknown)).answer()) }
        assertEquals(600, loads.size)
        check(request()).accept()
        clock.advance(1.minutes)
        check(request(unknown))
        assertEquals(601, loads.size)
    }

    @Test
    fun loadsADocumentOnlyForAMissingKeyAndAfterTheAnswer(): Unit = with(Fixture()) {
        check(request(sentMessage = byteArrayOf(2)))
        assertEquals(emptyList(), loads)
        // The limits of the loads count this failure too.
        assertEquals(1, failures)
        val rejection = assertIs<GuardDecision.Reject>(guard.check(request(unknown)))
        assertEquals(emptyList(), loads)
        rejection.afterAnswer()
        assertEquals(listOf<Pair<FederationDomain, String?>>(unknown to null), loads)
    }

    @Test
    fun hidesAFailureOfTheKeyStore() {
        val broken = object : Peers {
            override fun key(domain: FederationDomain, keyId: String) = error("no database")
            override fun isKnown(domain: FederationDomain) = error("no database")
            override fun isAllowed(domain: FederationDomain) = error("no database")
        }
        Fixture(peers = broken).run {
            for (call in listOf(request(), request(unknown))) assertEquals("UNAUTHENTICATED {} false", check(call).answer())
        }
    }

    /** Forged requests fill their part of the log. The error of the key store still has a place. */
    @Test
    fun keepsAPlaceInTheLogForErrors() {
        var isBroken = false
        val peers = object : Peers {
            override fun key(domain: FederationDomain, keyId: String): InstancePublicKey? =
                if (isBroken) error("no database") else null
            override fun isKnown(domain: FederationDomain) = false
            override fun isAllowed(domain: FederationDomain) = true
        }
        val logger = org.slf4j.LoggerFactory.getLogger(FederationGuard::class.java) as ch.qos.logback.classic.Logger
        val entries = ch.qos.logback.core.read.ListAppender<ch.qos.logback.classic.spi.ILoggingEvent>().apply { start() }
        logger.addAppender(entries)
        try {
            with(Fixture(peers = peers)) {
                repeat(20) { check(request(unknown)) }
                isBroken = true
                check(request(unknown))
            }
        } finally {
            logger.detachAppender(entries)
        }
        assertEquals(11, entries.list.size)
        assertTrue("aren't available" in entries.list.last().formattedMessage)
    }

    @Test
    fun reservesPlacesForFriends() {
        val capacity = CallCapacity(total = 6, strangers = 2, perDomain = 3, librariesOfDomain = 1)
        val strangers = List(2) { assertNotNull(capacity.tryAcquire(stranger, false, path)) }
        assertNull(capacity.tryAcquire(unknown, false, path))
        val library = assertNotNull(capacity.tryAcquire(friend, true, "/$LIBRARY"))
        assertNull(capacity.tryAcquire(friend, true, "/$LIBRARY"))
        val calls = List(2) { assertNotNull(capacity.tryAcquire(friend, true, path)) }
        assertNull(capacity.tryAcquire(friend, true, path))
        val other = assertNotNull(capacity.tryAcquire(domain("c.example"), true, "/$LIBRARY"))
        assertNull(capacity.tryAcquire(domain("d.example"), true, path))
        (strangers + library + calls + other).forEach { it() }
        assertEquals(6, capacity.free)
        assertNotNull(capacity.tryAcquire(friend, true, "/$LIBRARY"))
    }

    @Test
    fun letsNoStrangerTakeThePlacesOfOthers() {
        val capacity = CallCapacity()
        val names = List(12) { domain("n$it.evil.example") }
        assertEquals(8, names.count { capacity.tryAcquire(it, false, path) != null })
        assertNotNull(capacity.tryAcquire(stranger, false, path))
        // Two friends under one name are two owners.
        assertEquals(12, names.count { capacity.tryAcquire(it, true, path) != null })
    }

    @Test
    fun takesPlacesOnlyForAcceptedCalls(): Unit = with(Fixture()) {
        val accepted = List(32) { check(request()).accept() }
        assertEquals("RESOURCE_EXHAUSTED {art-library-reason=RATE_LIMITED} true", check(request()).answer())
        accepted.first().onEnd()
        check(request()).accept()
    }

    private companion object {
        val FORWARDED_FOR: Metadata.Key<String> = Metadata.Key.of("x-forwarded-for", Metadata.ASCII_STRING_MARSHALLER)
    }
}
