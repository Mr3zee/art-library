package io.github.mr3zee.artlibrary.common.federation

import io.grpc.Metadata
import kotlinx.coroutines.async
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import java.net.InetSocketAddress
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.nanoseconds
import kotlin.time.Duration.Companion.seconds

/** The small parts: domains, networks, sources, limits, nonces, and the queue for loads. */
class FederationPartsTest {
    private val clock = TestClock()
    private val a = domain("a.example")
    private val b = domain("b.example")

    @Test
    fun acceptsOnlyCanonicalDomains() {
        val label = "a".repeat(63)
        val longest = "$label.$label.$label.${"a".repeat(61)}"
        assertEquals(253, longest.length)
        for (text in listOf("b.example", "xn--bcher-kva.example", "a.xn--p1ai", "1.example", "a-b.c-d.example", longest)) {
            assertEquals(text, FederationDomain.parse(text)?.toString())
        }
        for (text in listOf(
            "", "example", "B.example", "b.example.", ".b.example", "b..example", "-b.example", "b-.example", "b.example-",
            "b_c.example", "bücher.example", "b.example:443", "b.example/", "kim@b.example", " b.example", "b.example\n",
            "b.exa\u0000mple", "b.ex\u0430mple", "127.0.0.1", "127.1", "0x7f.1", "1.0x7f", "[::1]", "::1", "a.1", "b\u3002example",
            "a$longest", "a$label.example", "%62.example",
        )) assertNull(FederationDomain.parse(text), text)
    }

    @Test
    fun readsNetworks() {
        val network = assertNotNull(Network.parse("10.128.0.0/9"))
        assertTrue(parseAddress("10.128.0.1")!! in network)
        assertFalse(parseAddress("10.127.255.255")!! in network)
        assertFalse(parseAddress("::1")!! in assertNotNull(Network.parse("0.0.0.0/0")))
        assertTrue(parseAddress("fd00::1")!! in assertNotNull(Network.parse("fd00::/8")))
        assertTrue(parseAddress("10.0.0.7")!! in assertNotNull(Network.parse("10.0.0.7")))
        for (text in listOf("10.0.0.1/8", "10.0.0.0/33", "10.0.0.0/", "10.0.0.0/+8", "10.0.0.0/-1", "localhost", "", "10.0.0/8", "fe80::%1/10")) {
            assertNull(Network.parse(text), text)
        }
    }

    @Test
    fun trustsForwardedAddressesOnlyFromProxies() {
        val sources = SourceAddresses(listOf(checkNotNull(Network.parse("10.0.0.0/8")), checkNotNull(Network.parse("fd00::/8"))))
        fun source(connection: String, vararg forwarded: String): String {
            val headers = Metadata()
            forwarded.forEach { headers.put(Metadata.Key.of("x-forwarded-for", Metadata.ASCII_STRING_MARSHALLER), it) }
            return sources.of(headers, InetSocketAddress(parseAddress(connection), 1))
        }
        assertEquals("8.8.8.8", source("8.8.8.8", "9.9.9.9"))
        assertEquals("9.9.9.9", source("10.0.0.1", "9.9.9.9"))
        // The stranger wrote 1.1.1.1.
        assertEquals("9.9.9.9", source("10.0.0.1", "1.1.1.1, 9.9.9.9"))
        assertEquals("9.9.9.9", source("10.0.0.1", "1.1.1.1", "9.9.9.9, 10.0.0.2"))
        assertEquals("10.0.0.1", source("10.0.0.1"))
        for (broken in listOf("", "localhost", "9.9.9.9:1", "fe80::1%eth0")) assertEquals("10.0.0.1", source("10.0.0.1", broken))
        assertEquals(source("10.0.0.1", "2a00:1:2:3:4:5:6:7"), source("10.0.0.1", "2a00:1:2:3::9"))
        assertTrue(source("10.0.0.1", "2a00:1:2:3::1") != source("10.0.0.1", "2a00:1:2:4::1"))
    }

    @Test
    fun limitsEachKeyInAWindow() {
        val limiter = RateLimiter<String>(2, 1.minutes, clock, maxKeys = 2)
        assertNull(limiter.tryAcquire("a"))
        clock.advance(10.seconds)
        assertNull(limiter.tryAcquire("a"))
        assertEquals(50.seconds, limiter.tryAcquire("a"))
        limiter.giveBack("a")
        assertNull(limiter.tryAcquire("a"))
        assertNotNull(limiter.tryAcquire("a"))
        clock.advance(50.seconds)
        assertNull(limiter.tryAcquire("a"))
    }

    @Test
    fun forgetsTheOldestKeyOfAFullLimiter() {
        val limiter = RateLimiter<Int>(1, 1.minutes, clock, maxKeys = 100)
        repeat(10_000) { assertNull(limiter.tryAcquire(it)) }
        assertEquals(100, limiter.size)
        assertNotNull(limiter.tryAcquire(9_999))
        assertNull(limiter.tryAcquire(0))
        clock.advance(1.minutes)
        limiter.tryAcquire(1)
        assertEquals(1, limiter.size)
    }

    @Test
    fun boundsTheNonceStore() {
        val store = NonceStore(clock, total = 6, strangers = 3, perDomain = 2)
        fun add(domain: FederationDomain, nonce: Int, isKnown: Boolean) = store.add(domain, nonce.toString(), isKnown)
        assertEquals(NonceStore.Result.NEW, add(a, 1, false))
        assertEquals(NonceStore.Result.REPEATED, add(a, 1, false))
        assertEquals(NonceStore.Result.NEW, add(b, 1, false))
        assertEquals(NonceStore.Result.NEW, add(a, 2, false))
        // The limit of the domain, then the limit of all strangers, then the limit of all.
        assertEquals(NonceStore.Result.FULL, add(a, 3, true))
        assertEquals(NonceStore.Result.FULL, add(b, 2, false))
        val friends = List(3) { domain("f$it.example") }
        for (friend in friends) assertEquals(NonceStore.Result.NEW, add(friend, 1, true))
        assertEquals(NonceStore.Result.FULL, add(friends[0], 2, true))
        // A full store still knows the used nonces.
        assertEquals(NonceStore.Result.REPEATED, add(a, 1, false))
        clock.advance(NonceStore.KEEP_TIME)
        assertEquals(NonceStore.Result.REPEATED, add(a, 1, false))
        clock.advance(1.nanoseconds)
        for (nonce in 1..2) assertEquals(NonceStore.Result.NEW, add(a, nonce, false))
        assertEquals(NonceStore.Result.NEW, add(b, 2, false))
    }

    @Test
    fun boundsTheMemory() {
        val budget = MemoryBudget(10)
        assertTrue(budget.tryReserve(6))
        assertFalse(budget.tryReserve(5))
        assertFalse(budget.tryReserve(Long.MAX_VALUE))
        assertTrue(budget.tryReserve(4))
        budget.release(10)
        assertEquals(10, budget.free)
        assertFailsWith<IllegalStateException> { budget.release(1) }
        assertFailsWith<IllegalArgumentException> { budget.tryReserve(-1) }
    }

    @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
    private fun drain(queue: DocumentLoadQueue): List<FederationDomain> {
        val domains = mutableListOf<FederationDomain>()
        runTest {
            while (true) {
                val next = async { queue.next() }
                runCurrent()
                if (!next.isCompleted) {
                    next.cancel()
                    break
                }
                domains += next.await()
            }
        }
        return domains
    }

    @Test
    fun limitsTheLoadsOfDocuments() {
        val peers = InMemoryPeers()
        val queue = DocumentLoadQueue(peers, clock)
        peers.setKnown(a, true)
        peers.setAllowed(b, false)
        queue.request(b, null)
        repeat(3) { queue.request(a, "1") }
        assertEquals(listOf(a), drain(queue))

        repeat(10) { queue.request(domain("s$it.example"), "1") }
        assertEquals(5, drain(queue).size)
        repeat(100) { queue.request(domain("t$it.example"), "$it") }
        assertEquals(25, drain(queue).size)
        // The reserved loads remain for known domains and for own users.
        repeat(40) { peers.setKnown(domain("f$it.example"), true) }
        repeat(20) { queue.request(domain("f$it.example"), "1") }
        val own = (1..20).count { queue.requestForUser(domain("own$it.example")) }
        assertEquals(9, own)
        assertEquals(29, drain(queue).size)
        assertFalse(queue.requestForUser(b))

        clock.advance(1.minutes)
        // A domain without a load because of a limit can try again. A domain with a load waits 5 minutes.
        queue.request(domain("t99.example"), "1")
        queue.request(domain("t0.example"), "1")
        queue.request(a, null)
        assertEquals(listOf(domain("t99.example")), drain(queue))
        clock.advance(4.minutes)
        queue.request(a, null)
        assertEquals(listOf(a), drain(queue))
    }

    @Test
    fun capsTheTimeToWait() {
        fun read(vararg values: String) = Metadata().apply { values.forEach { put(FederationMetadata.RETRY_AFTER, it) } }.retryAfter()
        assertEquals(5.seconds, read("5"))
        assertEquals(1.hours, read("3600"))
        for (text in listOf("3601", "99999999999999999999999")) assertEquals(1.hours, read(text))
        for (text in listOf("", "-1", "+1", "1.5", "x", "\u0661")) assertNull(read(text), text)
        assertNull(read())
        assertNull(read("5", "5"))
        fun write(time: kotlin.time.Duration) = FederationError.RATE_LIMITED.toTrailers(time).get(FederationMetadata.RETRY_AFTER)
        assertEquals(listOf("1", "2", "3600", "0"), listOf(1.nanoseconds, 2.seconds, 5.hours, (-1).seconds).map(::write))
    }

    /** Each change of a valid header must give `null` or a signature that isn't valid. No text may throw. */
    @Test
    fun readsNoBrokenSignatureHeader() {
        val random = Random(1)
        val message = byteArrayOf(1)
        val path = "/$LIBRARY"
        val keys = listOf(
            FederationMetadata.SIGNATURE_INPUT, FederationMetadata.SIGNATURE,
            FederationMetadata.CONTENT_DIGEST, FederationMetadata.DESTINATION,
        )
        val insertions = listOf("\"", ";", ",", "\\", "\u0000", "\r\n", "\u007F", "é", "\uD83D", "=", ":", " ", "sig1=", "a".repeat(9_000))
        val texts = signedHeaders(path, message).let { headers -> keys.map { headers.get(it)!! } }
        repeat(20_000) { round ->
            val index = round % keys.size
            val text = texts[index]
            val at = random.nextInt(text.length)
            val changed = when (random.nextInt(4)) {
                0 -> text.removeRange(at, random.nextInt(at, text.length) + 1)
                1 -> text.replaceRange(at, at + 1, random.nextInt(0, 0x250).toChar().toString())
                2 -> text.substring(0, at) + insertions.random(random) + text.substring(at)
                else -> text.substring(at) + text.substring(0, at)
            }
            val headers = Metadata()
            keys.forEachIndexed { i, key -> headers.put(key, if (i == index) changed else texts[i]) }
            val parsed = RequestSignature.parse(headers) ?: return@repeat
            // The domain of the destination isn't checked here.
            assertEquals(changed == text, parsed.isSignedBy(callerKey.publicKey, path, message), changed)
        }
    }
}
