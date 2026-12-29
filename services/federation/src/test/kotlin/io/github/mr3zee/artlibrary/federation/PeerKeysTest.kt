package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.federation.DocumentLoad
import io.github.mr3zee.artlibrary.common.federation.InstanceDocument
import io.github.mr3zee.artlibrary.common.federation.InstanceKey
import io.github.mr3zee.artlibrary.federation.peers.Peer
import io.github.mr3zee.artlibrary.federation.peers.PeerError
import io.github.mr3zee.artlibrary.federation.peers.StrangerKeys
import io.github.mr3zee.artlibrary.federation.peers.withLoad
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant

/** "Pinning a key" in `docs/federation.md`. */
class PeerKeysTest {
    private val start = Instant.parse("2026-12-22T10:00:00Z")
    private var now = start
    private var peer = Peer(domain("b.example"), loadAt = start)
    private val real = InstanceKey.generate()
    private val new = InstanceKey.generate()

    private fun document(vararg keys: InstanceKey, host: String = "b.example") = documentOf("b.example", *keys, host = host)

    /** Loads a document and returns the keys that a proof replaced. */
    private fun load(document: InstanceDocument?, after: Duration = Duration.ZERO) = run {
        now += after
        val load = document?.let { DocumentLoad.Loaded(it) } ?: DocumentLoad.Failed(DocumentLoad.Problem.CONNECTION)
        peer.withLoad(load, now).also { peer = it.peer }.replaced
    }

    private val keys get() = checkNotNull(peer.keys)

    private fun finishRecheck(document: InstanceDocument) {
        load(document)
        load(document, 1.hours)
        load(document, 2.hours)
        load(document, 3.hours)
    }

    @Test
    fun pinsTheFirstKey() {
        load(null)
        assertNull(peer.keys)
        load(document(new, real))
        assertEquals(real.publicKey, keys.pin.key)
        assertEquals(setOf(new.publicKey), keys.pin.olderKeys)
        assertEquals(now + 24.hours, peer.loadAt)
        assertTrue(keys.hasInList(new.publicKey.id) && keys.hasInList(real.publicKey.id) && !keys.hasInList("x"))
        assertNull(keys.find(new.publicKey.id))
    }

    @Test
    fun followsAProvenRotation() {
        load(document(real))
        assertEquals(setOf(real.publicKey), load(document(real, new, host = "new.b.example")))
        assertEquals(new.publicKey, keys.current)
        assertEquals("new.b.example", peer.endpoints.single().host.toString())
        // The old list is old data, also when the pinned key signed it.
        for (old in listOf(document(real), document(new, real))) {
            assertEquals(emptySet(), load(old))
            assertEquals(new.publicKey, keys.current)
            assertNull(keys.candidate)
        }
        assertEquals(2, peer.loadFailures)
    }

    @Test
    fun aNewKeyNeedsSixHours() {
        load(document(real))
        val other = document(new, host = "evil.example")
        for ((after, next) in listOf(Duration.ZERO to 1.hours, 1.hours to 2.hours, 2.hours to 3.hours)) {
            load(other, after)
            assertEquals(real.publicKey, keys.current)
            assertNull(keys.find(new.publicKey.id))
            assertEquals("b.example", peer.endpoints.single().host.toString())
            assertEquals(now + next, peer.loadAt)
            assertTrue(peer.holdsMessages)
            // Loads before the time don't count.
            repeat(5) { load(other, 1.seconds) }
            now -= 5.seconds
        }
        load(other, 3.hours)
        assertEquals(new.publicKey, keys.current)
        assertEquals(real.publicKey, keys.pin.key)
        assertNotNull(keys.find(new.publicKey.id))
        assertNotNull(keys.find(real.publicKey.id))
        assertEquals("evil.example", peer.endpoints.single().host.toString())
    }

    /** A service that was off for a day must not do all loads at once. */
    @Test
    fun lateRechecksKeepTheirDistance() {
        load(document(real))
        load(document(new))
        load(document(new), 24.hours)
        repeat(5) { load(document(new), 1.minutes) }
        assertNull(keys.offered)
        assertEquals(1, keys.candidate?.checks)
    }

    @Test
    fun aFailedLoadIsNeverAChange() {
        load(document(real))
        load(document(new))
        repeat(20) { load(null, 1.hours) }
        assertEquals(real.publicKey, keys.current)
        assertNull(keys.offered)
        // It doesn't count as a check either.
        assertEquals(0, keys.candidate?.checks)
        assertEquals(now + 1.hours, peer.loadAt)
    }

    @Test
    fun anotherNewKeyStartsAgain() {
        load(document(real))
        load(document(new))
        load(document(new), 1.hours)
        load(document(InstanceKey.generate()), 2.hours)
        assertEquals(0, keys.candidate?.checks)
        load(document(new), 3.hours)
        assertNull(keys.offered)
        assertEquals(0, keys.candidate?.checks)
    }

    @Test
    fun theReturnOfThePinnedKeyEndsEverything() {
        load(document(real))
        load(document(new))
        load(document(real), 1.hours)
        assertNull(keys.candidate)
        finishRecheck(document(new))
        assertNotNull(keys.offered)
        load(document(real))
        assertNull(keys.offered)
        assertEquals(real.publicKey, keys.current)
        assertNull(keys.find(new.publicKey.id))
    }

    /** The finding R1: the users accepted the key of an attacker, and the owner returns with the real key. */
    @Test
    fun theRealKeyCanComeBackAfterAnAcceptedOne() {
        load(document(real))
        finishRecheck(document(new))
        // No live record has the old key any more, so the offered key is the trusted one.
        peer = peer.copy(keys = keys.copy(pin = checkNotNull(keys.offered), offered = null))
        assertTrue(real.publicKey !in keys.pin.olderKeys)
        finishRecheck(document(real))
        assertEquals(real.publicKey, keys.current)
    }

    @Test
    fun anOfferedKeyCanRotateToo() {
        load(document(real))
        finishRecheck(document(new))
        val newer = InstanceKey.generate()
        assertEquals(setOf(new.publicKey), load(document(new, newer)))
        assertEquals(newer.publicKey, keys.current)
        assertEquals(real.publicKey, keys.pin.key)
        load(document(new))
        assertEquals(newer.publicKey, keys.current)
        assertNull(keys.candidate)
    }

    @Test
    fun failuresWaitLonger() {
        val delays = List(6) {
            load(null)
            peer.loadAt - now
        }
        assertEquals(listOf(5.minutes, 10.minutes, 20.minutes, 40.minutes, 60.minutes, 60.minutes), delays)
    }

    // Strangers.

    @Test
    fun boundsTheKeysOfStrangers() {
        val strangers = StrangerKeys(maxEntries = 6, maxOfOwner = 2)
        fun add(name: String) = strangers.update(documentOf(name, new), now)
        add("honest.example")
        repeat(20) { add("s$it.evil.example") }
        assertEquals(3, strangers.size)
        assertNotNull(strangers.find(domain("honest.example"), now))
        assertNull(strangers.find(domain("s17.evil.example"), now))
        repeat(20) { add("evil$it.example") }
        assertEquals(6, strangers.size)
    }

    @Test
    fun forgetsAStrangerAfterADay() {
        val strangers = StrangerKeys()
        val name = domain("b.example")
        strangers.update(document(real), now)
        strangers.update(document(new), now + 23.hours)
        assertEquals(real.publicKey, strangers.find(name, now + 23.hours)?.current)
        assertNull(strangers.find(name, now + 24.hours))
        strangers.update(document(real, new), now + 1.hours)
        assertEquals(new.publicKey, strangers.find(name, now + 24.hours)?.current)
        assertNull(strangers.toPeer(name, now + 25.hours).keys)
    }

    @Test
    fun endpointsNeedASignature() {
        val key = InstanceKey.generate()
        fun document(host: String, isSigned: Boolean) = DocumentLoad.Loaded(documentOf("b.example", key, host = host, isSigned = isSigned))
        fun hosts() = peer.endpoints.map { it.host.toString() }
        fun load(host: String, isSigned: Boolean) = peer.withLoad(document(host, isSigned), now).also { peer = it.peer }

        // The first document already pins the key, but its endpoint gets no call.
        load("evil.example", isSigned = false)
        assertEquals(key.publicKey, keys.current)
        assertEquals(emptyList(), hosts())
        assertTrue(peer.holdsMessages)

        load("b.example", isSigned = true)
        assertEquals(listOf("b.example"), hosts())
        assertTrue(!peer.holdsMessages)

        for (next in listOf(1.hours, 2.hours, 3.hours, 1.hours, 1.hours)) {
            load("evil.example", isSigned = false)
            assertEquals(listOf("b.example"), hosts())
            assertTrue(!peer.holdsMessages)
            assertEquals(now + next, peer.loadAt)
            assertEquals(PeerError.NO_DOCUMENT, peer.lastError?.kind)
        }
        // A document with the known endpoints needs no proof for them.
        load("b.example", isSigned = false)
        assertNull(peer.endpointChecks)
        assertNull(peer.lastError)
        assertEquals(now + 24.hours, peer.loadAt)
    }

    /** Somebody controls the document of a domain and the host that the instance left. */
    @Test
    fun anOldSignedEndpointIsNotFollowed() {
        val key = InstanceKey.generate()
        fun load(host: String, version: Long, vararg keys: InstanceKey = arrayOf(key)) {
            peer = peer.withLoad(DocumentLoad.Loaded(documentOf("b.example", *keys, host = host, version = version)), now).peer
        }
        fun host() = peer.endpoints.single().host.toString()
        load("old.example", 10)
        load("new.example", 11)
        assertEquals("new.example", host())
        for (version in listOf(10L, 11L)) {
            load("old.example", version)
            assertEquals("new.example", host())
            assertEquals(PeerError.NO_DOCUMENT, peer.lastError?.kind)
        }
        // An old document with the same endpoint is harmless, but the number doesn't fall.
        load("new.example", 5)
        assertNull(peer.lastError)
        load("old.example", 10)
        assertEquals("new.example", host())

        // The numbers of a new key start again, and its document without a proof changes no endpoint.
        val next = InstanceKey.generate()
        peer = peer.withLoad(DocumentLoad.Loaded(documentOf("b.example", key, next, host = "evil.example", isSigned = false)), now).peer
        assertEquals(next.publicKey, keys.current)
        assertEquals("new.example", host())
        load("third.example", 3, key, next)
        assertEquals("third.example", host())
        load("new.example", 2, key, next)
        assertEquals("third.example", host())
    }

    /** The owner of an offered key can't leave an endpoint or a number behind. */
    @Test
    fun eachKeyHasItsOwnEndpoints() {
        load(documentOf("b.example", real, host = "real.example", version = 10))
        val other = documentOf("b.example", new, host = "evil.example", version = 20)
        for (after in listOf(Duration.ZERO, 1.hours, 2.hours, 3.hours)) load(other, after)
        assertEquals("evil.example", peer.endpoints.single().host.toString())
        load(documentOf("b.example", real, host = "old.example", version = 9))
        assertEquals(real.publicKey, keys.current)
        assertEquals("real.example", peer.endpoints.single().host.toString())
        load(documentOf("b.example", real, host = "later.example", version = 11))
        assertEquals("later.example", peer.endpoints.single().host.toString())
    }

    @Test
    fun aStrangerWithoutSignedEndpointsGetsNoCall() {
        val strangers = StrangerKeys()
        strangers.update(documentOf("b.example", InstanceKey.generate(), isSigned = false), now)
        val stranger = strangers.toPeer(domain("b.example"), now)
        assertTrue(stranger.keys != null && stranger.endpoints.isEmpty() && stranger.holdsMessages)
        assertEquals(now + 1.hours, stranger.loadAt)
    }
}
