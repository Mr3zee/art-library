package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.common.federation.InstanceDocument.KeyChange
import java.util.Base64
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class InstanceDocumentTest {
    private val domain = domain("b.example")
    private val keys = List(4) { InstanceKey.generate() }

    private fun entry(key: InstanceKey, before: InstanceKey?, signedDomain: FederationDomain = domain): String {
        val signature = before?.let { """, "signature": "${encodeBase64Url(KeyRotation.sign(signedDomain, it, key.publicKey))}"""" }
        return """{ "public_key": "${encodeBase64Url(key.publicKey.toByteArray())}"${signature.orEmpty()} }"""
    }

    private fun chain(vararg keys: InstanceKey) = keys.mapIndexed { index, key -> entry(key, keys.getOrNull(index - 1)) }

    private fun text(
        keys: List<String> = chain(this.keys[0]),
        domain: String = "\"b.example\"",
        version: String = "1",
        endpoints: String = """[{ "host": "books.b.example", "port": 443 }]""",
        protocols: String = """["artlibrary.federation.v1"]""",
        more: String = "",
    ) = """{ "version": $version, "domain": $domain, "keys": [${keys.joinToString()}], "endpoints": $endpoints, "protocols": $protocols$more }"""

    private fun parse(text: String) = InstanceDocument.parse(text.encodeToByteArray(), domain)
    private fun document(vararg keys: InstanceKey) = assertNotNull(parse(text(chain(*keys))))

    @Test
    fun writesADocumentThatEachInstanceAccepts() {
        val keys = List(3) { InstanceKey.generate() }
        val signed = keys.mapIndexed { index, key ->
            InstanceDocument.SignedKey(key.publicKey, keys.getOrNull(index - 1)?.let { KeyRotation.sign(RECEIVER, it, key.publicKey) })
        }
        fun write(list: List<InstanceDocument.SignedKey>, port: Int = 443, signer: InstanceKey = keys.last(), version: Long = 7) =
            InstanceDocument.write(RECEIVER, list, domain("books.b.example"), port, version, signer)
        for (list in listOf(signed, signed.drop(1))) {
            val document = checkNotNull(InstanceDocument.parse(write(list).encodeToByteArray(), RECEIVER))
            assertEquals(list.map { it.key }, document.provenOlderKeys + document.currentKey)
            assertEquals("books.b.example" to 443, document.endpoints.single().let { it.host.toString() to it.port })
            assertEquals(7, document.endpointsVersion)
        }
        for (version in listOf(0, -1, Long.MAX_VALUE)) assertFailsWith<IllegalArgumentException> { write(signed, version = version) }
        assertFailsWith<IllegalArgumentException> { write(signed, signer = keys[0]) }
        assertFailsWith<IllegalArgumentException> { write(listOf(signed[0], signed[2])) }
        assertFailsWith<IllegalArgumentException> { write(signed, port = 80) }
    }

    @Test
    fun readsADocument() {
        val document = assertNotNull(
            parse(
                text(
                    chain(keys[0], keys[1]),
                    endpoints = """[{ "host": "books.b.example", "port": 443 }, { "host": "b.example", "port": 8443 }]""",
                    more = """, "later": { "keys": [1, null, "x"] }""",
                ),
            ),
        )
        assertEquals(listOf(keys[0].publicKey), document.provenOlderKeys)
        assertEquals(keys[1].publicKey, document.currentKey)
        assertEquals(listOf("books.b.example:443", "b.example:8443"), document.endpoints.map { "${it.host}:${it.port}" })
        assertEquals(listOf("artlibrary.federation.v1"), document.protocols)
    }

    /** The keys stay valid without the signature, so an older document still works for the pin. */
    @Test
    fun readsTheSignatureOfTheEndpoints() {
        val endpoints = """[{ "host": "books.b.example", "port": 443 }, { "host": "b.example", "port": 8443 }]"""
        val listed = listOf("books.b.example:443", "b.example:8443")
        val (old, current) = keys
        fun hasSigned(signature: String?, list: String = endpoints, version: String? = "7"): Boolean {
            val more = signature?.let { """, "endpoints_signature": "$it"""" }.orEmpty() +
                version?.let { """, "endpoints_version": $it""" }.orEmpty()
            val document = assertNotNull(parse(text(chain(old, current), endpoints = list, more = more)))
            assertEquals(current.publicKey, document.currentKey)
            return document.endpointsVersion != null
        }
        fun sign(key: InstanceKey = current, of: FederationDomain = domain, version: Long = 7, list: List<String> = listed) =
            encodeBase64Url(EndpointsSignature.sign(of, key, version, list))

        assertTrue(hasSigned(sign()))
        assertFalse(hasSigned(null))
        // The number is a part of the signed text.
        for (version in listOf(null, "6", "8")) assertFalse(hasSigned(sign(), version = version))
        for (version in listOf(0, -1, Long.MAX_VALUE)) assertFalse(hasSigned(sign(version = version), version = "$version"))
        assertFalse(hasSigned("no signature"))
        assertFalse(hasSigned(sign(key = old)))
        assertFalse(hasSigned(sign(of = domain("a.example"))))
        assertFalse(hasSigned(sign(list = listed.reversed())))
        assertFalse(hasSigned(sign(list = listed.take(1))))
        assertFalse(hasSigned(sign(), list = endpoints.replace("books", "evil")))
        assertFalse(hasSigned(sign(), list = endpoints.replace("8443", "9443")))
    }

    @Test
    fun rejectsDocumentsThatBreakARule() {
        val key = keys[0]
        val encoded = encodeBase64Url(key.publicKey.toByteArray())
        val smallOrder = encodeBase64Url(ByteArray(32).also { it[0] = 1 })
        val lastBits = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".let { it[it.indexOf(encoded.last()) + 1] }
        fun endpoints(count: Int) = List(count) { """{ "host": "b.example", "port": 443 }""" }.toString()
        fun keyList(count: Int) = chain(*Array(count) { InstanceKey.generate() })
        assertNotNull(parse(text(keyList(20), endpoints = endpoints(4))))
        val broken = mapOf(
            "other domain" to text(domain = "\"c.example\""),
            "domain in capitals" to text(domain = "\"B.example\""),
            "version" to text(version = "2"),
            "no version" to text().replace("\"version\": 1,", ""),
            "no key" to text(emptyList()),
            "21 keys" to text(keyList(21)),
            "no signature" to text(listOf(entry(keys[0], null), entry(keys[1], null))),
            "signature of another key" to text(listOf(entry(keys[0], null), entry(keys[1], keys[2]))),
            "signature of the first key" to text(listOf(entry(keys[0], null), entry(keys[1], keys[0]), entry(keys[2], keys[0]))),
            "signature for another domain" to text(listOf(entry(keys[0], null), entry(keys[1], keys[0], domain("c.example")))),
            "same key two times" to text(chain(keys[0], keys[1], keys[0])),
            "no endpoint" to text(endpoints = "[]"),
            "5 endpoints" to text(endpoints = endpoints(5)),
            "IP address" to text(endpoints = """[{ "host": "10.0.0.1", "port": 443 }]"""),
            "port of a system service" to text(endpoints = """[{ "host": "b.example", "port": 22 }]"""),
            "large port" to text(endpoints = """[{ "host": "b.example", "port": 4294967739 }]"""),
            "no port" to text(endpoints = """[{ "host": "b.example" }]"""),
            "no protocol" to text(protocols = "[]"),
            "21 protocols" to text(protocols = List(21) { "\"a\"" }.toString()),
            "text in a protocol" to text(protocols = """["a\n"]"""),
            "null" to text(domain = "null"),
            "second domain" to text(more = """, "domain": "b.example""""),
            "second keys" to text(more = """, "keys": [${entry(keys[1], null)}]"""),
            "second public key" to text(listOf("""{ "public_key": "$encoded", "public_key": "$encoded" }""")),
            "second port" to text(endpoints = """[{ "host": "b.example", "port": 443, "port": 443 }]"""),
            "key of small order" to text(listOf("""{ "public_key": "$smallOrder" }""")),
            "short key" to text(listOf("""{ "public_key": "${encoded.dropLast(1)}" }""")),
            "padding" to text(listOf("""{ "public_key": "$encoded=" }""")),
            "other base64 of the same key" to text(listOf("""{ "public_key": "${encoded.dropLast(1)}$lastBits" }""")),
            "base64 with +" to text(listOf("""{ "public_key": "${"+".repeat(43)}" }""")),
            "short signature" to text(listOf("""{ "public_key": "$encoded", "signature": "AAAA" }""")),
            "text after the end" to text() + "x",
            "second document" to text() + text(),
            "comment" to "/* */" + text(),
            "byte order mark" to "\uFEFF" + text(),
            "list" to "[${text()}]",
            "empty" to "",
            "too large" to text() + " ".repeat(InstanceDocument.MAX_BYTES),
            "deep" to text(more = """, "x": ${"[".repeat(7_000)}${"]".repeat(7_000)}""").dropLast(1),
        )
        for ((name, text) in broken) assertNull(parse(text), name)
        val utf8 = text(more = ", \"x\": \"?\"").encodeToByteArray()
        assertNotNull(InstanceDocument.parse(utf8, domain))
        utf8[utf8.indexOf('?'.code.toByte())] = 0xFF.toByte()
        assertNull(InstanceDocument.parse(utf8, domain))
        assertNotNull(parse(text() + " ".repeat(InstanceDocument.MAX_BYTES - text().length)))
    }

    /** No input may throw, and no changed key may pass as a proven one. */
    @Test
    fun survivesRandomChanges() {
        val random = Random(2)
        val original = text(chain(keys[0], keys[1])).encodeToByteArray()
        val pieces = listOf("\"", "{", "}", "[", "]", ",", ":", "\\u0000", "\\ud800", "null", "1e999", "-0", "\u0000", "é", "\"version\": 1,")
        repeat(20_000) {
            var bytes = original
            repeat(random.nextInt(1, 4)) {
                val at = random.nextInt(bytes.size)
                bytes = when (random.nextInt(4)) {
                    0 -> bytes.copyOf().also { it[at] = random.nextInt().toByte() }
                    1 -> bytes.copyOf(at + 1) + bytes.copyOfRange(random.nextInt(at, bytes.size), bytes.size)
                    2 -> bytes.copyOf(at) + pieces.random(random).encodeToByteArray() + bytes.copyOfRange(at, bytes.size)
                    else -> bytes.copyOf(at + 1)
                }
            }
            val document = InstanceDocument.parse(bytes, domain) ?: return@repeat
            if (document.compareWith(PinnedKey(keys[0].publicKey, emptyList())) == KeyChange.PROVEN) {
                assertEquals(keys[1].publicKey, document.currentKey)
            }
        }
    }

    @Test
    fun comparesWithThePinnedKey() {
        val (a, b, c, d) = keys
        fun compare(document: InstanceDocument, pinned: InstanceKey, vararg older: InstanceKey) =
            document.compareWith(PinnedKey(pinned.publicKey, older.map { it.publicKey }))
        assertEquals(KeyChange.NONE, compare(document(a), a))
        assertEquals(KeyChange.NONE, compare(document(a, b), b, a))
        assertEquals(KeyChange.PROVEN, compare(document(a, b), a))
        assertEquals(KeyChange.PROVEN, compare(document(a, b, c, d), b, a))
        // The list doesn't need the oldest keys. The first signature is by a key that isn't in the list.
        assertEquals(KeyChange.PROVEN, compare(assertNotNull(parse(text(listOf(entry(b, a), entry(c, b))))), b, a))
        assertEquals(KeyChange.UNPROVEN, compare(document(c, d), a))
        assertEquals(KeyChange.UNPROVEN, compare(document(b), a))
        assertEquals(KeyChange.OUTDATED, compare(document(a), b, a))
        assertEquals(KeyChange.OUTDATED, compare(document(a, b), c, a, b))
        // A thief has the old key and a signature of the pinned one.
        assertEquals(KeyChange.OUTDATED, compare(document(b, a), b, a))
    }

    /**
     * An attacker has the domain for a short time at the first contact, and lists the real key before a false one. The real
     * document must not look like old data later.
     */
    @Test
    fun healsAfterAShortHijack() {
        val (real, fake) = keys
        assertNull(parse(text(listOf(entry(real, null), entry(fake, null)))))
        assertNull(parse(text(listOf(entry(real, null), entry(fake, fake)))))
        val hijacked = document(fake)
        assertEquals(emptyList(), hijacked.provenOlderKeys)
        assertEquals(KeyChange.UNPROVEN, document(real).compareWith(PinnedKey.first(hijacked)))
    }

    /** An attacker has the domain for more than 6 hours, and the users accept the false key. Then the owner returns. */
    @Test
    fun findsTheWayBackAfterALongHijack() {
        val (oldest, real, fake, later) = keys
        val pin = PinnedKey.first(document(oldest, real))
        assertEquals(setOf(oldest.publicKey), pin.olderKeys)
        assertEquals(KeyChange.UNPROVEN, document(fake).compareWith(pin))
        val hijacked = pin.replaceWith(document(fake))
        assertEquals(fake.publicKey, hijacked.key)
        assertEquals(KeyChange.UNPROVEN, document(oldest, real).compareWith(hijacked))
        val back = hijacked.replaceWith(document(oldest, real))
        assertEquals(KeyChange.NONE, document(real).compareWith(back))

        // A rotation has a proof, so there is no way back.
        val rotated = back.replaceWith(document(real, later))
        assertEquals(KeyChange.OUTDATED, document(oldest, real).compareWith(rotated))
        assertEquals(KeyChange.OUTDATED, document(oldest).compareWith(rotated))
        assertFailsWith<IllegalArgumentException> { rotated.replaceWith(document(real)) }
    }

    @Test
    fun signsTheTextOfTheDesign() {
        val (a, b) = keys
        fun encode(key: InstanceKey) = Base64.getUrlEncoder().withoutPadding().encodeToString(key.publicKey.toByteArray())
        val text = "art-library-key-rotation-v1\nb.example\n${encode(a)}\n${encode(b)}\n"
        assertContentEquals(a.sign(text.encodeToByteArray()), KeyRotation.sign(domain, a, b.publicKey))
    }
}
