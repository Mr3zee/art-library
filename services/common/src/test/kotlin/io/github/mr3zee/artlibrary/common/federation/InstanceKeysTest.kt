package io.github.mr3zee.artlibrary.common.federation

import org.bouncycastle.crypto.params.Ed25519PrivateKeyParameters
import org.bouncycastle.crypto.params.Ed25519PublicKeyParameters
import org.bouncycastle.crypto.signers.Ed25519Signer
import java.math.BigInteger
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.EdECPoint
import java.security.spec.EdECPublicKeySpec
import java.security.spec.NamedParameterSpec
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class InstanceKeysTest {
    private val text = "text".encodeToByteArray()

    private fun littleEndian(number: BigInteger, xIsOdd: Boolean = false): ByteArray {
        val bytes = number.toByteArray().dropWhile { it == 0.toByte() }.reversed().toByteArray().copyOf(32)
        if (xIsOdd) bytes[31] = (bytes[31].toInt() or 0x80).toByte()
        return bytes
    }

    /** Test 2 of RFC 8032, section 7.1. */
    @Test
    fun findsThePublicKeyOfAFile() {
        val file = ("302e020100300506032b657004220420" + "4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb").hexToByteArray()
        val key = assertNotNull(InstanceKey.load(file))
        assertEquals("3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c", key.publicKey.toByteArray().toHexString())
        repeat(20) {
            val new = InstanceKey.generate()
            assertEquals(new.publicKey, InstanceKey.load(new.toPkcs8())?.publicKey)
        }
        for (wrong in listOf(ByteArray(0), file.copyOf(40), "text".encodeToByteArray())) assertNull(InstanceKey.load(wrong))
    }

    @Test
    fun agreesWithAnotherImplementation() = repeat(20) {
        val key = InstanceKey.generate()
        val signature = key.sign(text)
        val verifier = Ed25519Signer().apply {
            init(false, Ed25519PublicKeyParameters(key.publicKey.toByteArray(), 0))
            update(text, 0, text.size)
        }
        assertTrue(verifier.verifySignature(signature))

        val other = Ed25519PrivateKeyParameters(ByteArray(32) { index -> (index * 7 + it).toByte() }, 0)
        val signer = Ed25519Signer().apply {
            init(true, other)
            update(text, 0, text.size)
        }
        val otherKey = assertNotNull(InstancePublicKey.parse(other.generatePublicKey().encoded))
        assertTrue(otherKey.verify(text, signer.generateSignature()))
        assertFalse(otherKey.verify(text, signature))
    }

    @Test
    fun loadsTheKeyFile() {
        val key = InstanceKey.generate()
        val loaded = assertNotNull(InstanceKey.load(key.toPkcs8(), key.publicKey))
        assertContentEquals(key.sign(text), loaded.sign(text))
        assertNull(InstanceKey.load(key.toPkcs8(), InstanceKey.generate().publicKey))
        assertNull(InstanceKey.load(byteArrayOf(1, 2, 3), key.publicKey))
    }

    /** The key of RFC 8032, section 7.1, test 1. The ID comes from `shasum` and Python. */
    @Test
    fun computesTheKeyId() {
        val key = InstancePublicKey.parse(
            "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a".hexToByteArray(),
        )
        assertEquals("eh7ddx5bksrgcytl7bkai36se4", key?.id)
    }

    @Test
    fun rejectsKeysOfSmallOrder() {
        val order8 = listOf(
            "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a",
            "26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05",
        ).map { it.hexToByteArray() }
        val small = listOf(BigInteger.ONE, BigInteger.ZERO, P - BigInteger.ONE).map { littleEndian(it) } +
            littleEndian(BigInteger.ZERO, xIsOdd = true) + order8 +
            order8.map { key -> key.copyOf().also { it[31] = (it[31].toInt() xor 0x80).toByte() } }
        assertEquals(8, small.map { it.toHexString() }.toSet().size)
        for (key in small) assertNull(InstancePublicKey.parse(key), key.toHexString())
    }

    /** This is the reason for the check. It fails when the JDK rejects such a key itself. */
    @Test
    fun jdkAcceptsAKeyOfSmallOrder() {
        val key = KeyFactory.getInstance("Ed25519", "SunEC")
            .generatePublic(EdECPublicKeySpec(NamedParameterSpec.ED25519, EdECPoint(false, BigInteger.ONE)))
        val signature = littleEndian(BigInteger.ONE) + ByteArray(32)
        for (message in listOf("one", "two")) {
            val isValid = Signature.getInstance("Ed25519", "SunEC").run {
                initVerify(key)
                update(message.encodeToByteArray())
                verify(signature)
            }
            assertTrue(isValid)
        }
    }

    @Test
    fun rejectsKeysOfMixedOrder() {
        val valid = InstanceKey.generate().publicKey.toByteArray()
        // The point (-x, -y) is the sum of the point and the point of order 2.
        val y = BigInteger(1, valid.copyOf().also { it[31] = (it[31].toInt() and 0x7F).toByte() }.reversedArray())
        val mixed = littleEndian(P - y, xIsOdd = valid[31] >= 0)
        assertNotNull(InstancePublicKey.parse(valid))
        assertNull(InstancePublicKey.parse(mixed))
    }

    @Test
    fun rejectsOtherForms() {
        val valid = InstanceKey.generate().publicKey.toByteArray()
        val wrong = mapOf(
            "too short" to valid.copyOf(31),
            "too long" to valid.copyOf(33),
            "neutral point as p + 1" to littleEndian(P + BigInteger.ONE),
            "p" to littleEndian(P),
            "largest number" to ByteArray(32) { -1 },
            "x is 0 with a sign" to littleEndian(BigInteger.ONE, xIsOdd = true),
            // 2 isn't the y of a point.
            "no point" to littleEndian(BigInteger.TWO),
        )
        for ((name, key) in wrong) assertNull(InstancePublicKey.parse(key), name)
    }

    /** Without this check of the JDK, a third party can change a signature, and it stays valid. */
    @Test
    fun rejectsOtherFormsOfASignature() {
        val key = InstanceKey.generate()
        val signature = key.sign(text)
        assertTrue(key.publicKey.verify(text, signature))
        val s = BigInteger(1, signature.copyOfRange(32, 64).reversedArray())
        assertFalse(key.publicKey.verify(text, signature.copyOf(32) + littleEndian(s + ORDER)))
        assertFalse(key.publicKey.verify(text, signature.copyOf(63)))
        assertFalse(key.publicKey.verify(text, ByteArray(0)))
        assertFalse(key.publicKey.verify(text, ByteArray(64) { -1 }))
    }

    private companion object {
        val P: BigInteger = BigInteger.TWO.pow(255) - BigInteger.valueOf(19)
        val ORDER: BigInteger = BigInteger.TWO.pow(252) + BigInteger("27742317777372353535851937790883648493")
    }
}
