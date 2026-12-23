package io.github.mr3zee.artlibrary.common.federation

import java.math.BigInteger
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.SecureRandom
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.PublicKey
import java.security.Signature
import java.security.SignatureException
import java.security.interfaces.EdECPrivateKey
import java.security.interfaces.EdECPublicKey
import java.security.spec.EdECPoint
import java.security.spec.EdECPublicKeySpec
import java.security.spec.InvalidKeySpecException
import java.security.spec.NamedParameterSpec
import java.security.spec.PKCS8EncodedKeySpec

private const val ALGORITHM = "Ed25519"

/** The provider of the JDK. Without the name, a library can register another provider with other checks. */
private const val PROVIDER = "SunEC"

/** The Ed25519 public key of an instance. A key that exists as an object passed all checks of [parse]. */
class InstancePublicKey private constructor(private val encoded: ByteArray, private val key: PublicKey) {
    /** The first 26 characters of the lowercase base32 text of the SHA-256 hash of the key. */
    val id: String = base32(sha256(encoded)).take(KEY_ID_LENGTH)

    /** The JDK needs more time to read this key. See [prepare]. */
    internal val isSlow: Boolean = Ed25519Group.needsSecondRoot(encoded)

    fun toByteArray(): ByteArray = encoded.copyOf()

    /** The first step of [verify]: the JDK reads the point of the key. Only the time of this step depends on the key. */
    internal fun prepare(): Signature = Signature.getInstance(ALGORITHM, PROVIDER).also { it.initVerify(key) }

    internal fun verify(text: ByteArray, signature: ByteArray): Boolean = try {
        prepare().run {
            update(text)
            verify(signature)
        }
    } catch (_: SignatureException) {
        // The signature has a wrong length or a wrong form.
        false
    }

    override fun equals(other: Any?) = other is InstancePublicKey && encoded.contentEquals(other.encoded)
    override fun hashCode() = encoded.contentHashCode()
    override fun toString() = id

    companion object {
        private const val KEY_ID_LENGTH = 26

        /**
         * Returns `null` for bytes that aren't a safe key: a wrong length, a form that isn't canonical, no point of the
         * curve, or a point outside the group of prime order. The last case includes the keys of small order. The JDK
         * accepts such a key, and then one signature is valid for many texts.
         */
        fun parse(encoded: ByteArray): InstancePublicKey? {
            if (!Ed25519Group.isPublicKey(encoded)) return null
            val y = encoded.reversedArray().also { it[0] = (it[0].toInt() and 0x7F).toByte() }
            val point = EdECPoint(encoded.last() < 0, BigInteger(1, y))
            val key = KeyFactory.getInstance(ALGORITHM, PROVIDER)
                .generatePublic(EdECPublicKeySpec(NamedParameterSpec.ED25519, point))
            return InstancePublicKey(encoded.copyOf(), key)
        }

        internal fun of(key: EdECPublicKey): InstancePublicKey {
            val y = key.point.y.toByteArray().reversedArray()
            val encoded = y.copyOf(Ed25519Group.KEY_BYTES)
            if (key.point.isXOdd) encoded[encoded.lastIndex] = (encoded.last().toInt() or 0x80).toByte()
            return checkNotNull(parse(encoded)) { "The JDK made a key that isn't valid." }
        }
    }
}

/** The current key of the own instance. The private key can be in another place, for example in a store with a file. */
interface SigningKey {
    val publicKey: InstancePublicKey

    /** Returns the Ed25519 signature of [text]. It runs inside the check of a call, so it must not wait. */
    fun sign(text: ByteArray): ByteArray
}

/** A key pair in memory. */
class InstanceKey private constructor(private val privateKey: PrivateKey, override val publicKey: InstancePublicKey) :
    SigningKey {
    /** The content of the key file. */
    fun toPkcs8(): ByteArray = privateKey.encoded

    override fun sign(text: ByteArray): ByteArray = Signature.getInstance(ALGORITHM, PROVIDER).run {
        initSign(privateKey)
        update(text)
        sign()
    }

    companion object {
        fun generate(): InstanceKey {
            val pair = KeyPairGenerator.getInstance(ALGORITHM, PROVIDER).generateKeyPair()
            return InstanceKey(pair.private, InstancePublicKey.of(pair.public as EdECPublicKey))
        }

        /** Returns `null` when [pkcs8] isn't the private key of [publicKey]. */
        fun load(pkcs8: ByteArray, publicKey: InstancePublicKey): InstanceKey? {
            val privateKey = try {
                KeyFactory.getInstance(ALGORITHM, PROVIDER).generatePrivate(PKCS8EncodedKeySpec(pkcs8))
            } catch (_: InvalidKeySpecException) {
                return null
            }
            return of(privateKey, publicKey)
        }

        /** Finds the public key too. Returns `null` when [pkcs8] isn't a private key. */
        fun load(pkcs8: ByteArray): InstanceKey? {
            val privateKey = try {
                KeyFactory.getInstance(ALGORITHM, PROVIDER).generatePrivate(PKCS8EncodedKeySpec(pkcs8))
            } catch (_: InvalidKeySpecException) {
                return null
            }
            val secret = (privateKey as EdECPrivateKey).bytes.orElse(null) ?: return null
            // The JDK has no function for the public key of a private one. Its generator uses the random bytes as the private key.
            val generator = KeyPairGenerator.getInstance(ALGORITHM, PROVIDER)
            generator.initialize(NamedParameterSpec.ED25519, FixedBytes(secret))
            val publicKey = InstancePublicKey.of(generator.generateKeyPair().public as EdECPublicKey)
            // With another generator, this check fails.
            return of(privateKey, publicKey)
        }

        private fun of(privateKey: PrivateKey, publicKey: InstancePublicKey): InstanceKey? {
            val probe = "art-library-key-check-v1\n".encodeToByteArray()
            return InstanceKey(privateKey, publicKey).takeIf { publicKey.verify(probe, it.sign(probe)) }
        }
    }
}

private class FixedBytes(private val content: ByteArray) : SecureRandom() {
    override fun nextBytes(bytes: ByteArray) {
        check(bytes.size == content.size) { "The generator needs another number of bytes." }
        content.copyInto(bytes)
    }
}

internal fun sha256(bytes: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(bytes)

/** RFC 4648 in lowercase and without padding. Drops the bits at the end that fill no complete character. */
private fun base32(bytes: ByteArray): String {
    val bits = BigInteger(1, bytes)
    val total = bytes.size * 8
    return (5..total step 5).map { end ->
        "abcdefghijklmnopqrstuvwxyz234567"[bits.shiftRight(total - end).toInt() and 31]
    }.joinToString("")
}
