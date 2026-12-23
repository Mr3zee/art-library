package io.github.mr3zee.artlibrary.common.federation

import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.SerializationException
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.descriptors.buildClassSerialDescriptor
import kotlinx.serialization.descriptors.element
import kotlinx.serialization.descriptors.listSerialDescriptor
import kotlinx.serialization.encoding.CompositeDecoder
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.decodeStructure
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.util.Base64

/**
 * The document of an instance at `/.well-known/art-library`. A value that exists as an object passed all checks of
 * [parse].
 *
 * @property currentKey the last key, the only one that is valid
 * @property endpoints in the order in which a caller tries them. Call them only with [endpointsVersion].
 * @property endpointsVersion the number that the current key signed together with the endpoints. It rises with each change, so a lower one
 *   belongs to an old document. `null` without a valid signature: somebody else can have changed the endpoints. The domain or the host of
 *   the document is enough for that.
 * @property protocols the packages of the contract, for example `artlibrary.federation.v1`
 */
class InstanceDocument private constructor(
    val domain: FederationDomain,
    private val keyList: List<ListedKey>,
    val endpoints: List<Endpoint>,
    val endpointsVersion: Long?,
    val protocols: List<String>,
) {
    class Endpoint internal constructor(val host: FederationDomain, val port: Int)

    /** @property signature [KeyRotation.sign] of the key before it, or `null` for the first key of an instance */
    class SignedKey(val key: InstancePublicKey, val signature: ByteArray?)

    /** @property signature the signature by the key before it, or `null` when the document has none */
    internal class ListedKey(val key: InstancePublicKey, val signature: ByteArray?)

    /** The comparison of a document with the pinned key. See "Pinning a key" in `docs/federation.md`. */
    enum class KeyChange {
        /** The pinned key is the current key. */
        NONE,

        /** The pinned key signed the way to the current key. Store [PinnedKey.replaceWith] at once. */
        PROVEN,

        /** The document ends with a key that the pinned key replaced. Ignore it as a failed load. */
        OUTDATED,

        /** The current key is new and has no proof. Start the recheck. Only the users can accept the key. */
        UNPROVEN,
    }

    /** The keys before [currentKey]. Each of them signed the next one, so nobody can add the key of another owner. */
    val provenOlderKeys: List<InstancePublicKey> get() = keyList.dropLast(1).map { it.key }
    val currentKey: InstancePublicKey get() = keyList.last().key

    /** All keys with their proofs, as [write] needs them. The proof of the first key isn't in the document. */
    val signedKeys: List<SignedKey> get() = keyList.mapIndexed { index, entry -> SignedKey(entry.key, entry.signature.takeIf { index > 0 }) }

    fun compareWith(pin: PinnedKey): KeyChange {
        if (currentKey == pin.key) return KeyChange.NONE
        // This check comes before the proof. An instance never goes back to a replaced key.
        if (currentKey in pin.olderKeys) return KeyChange.OUTDATED
        // [parse] checked all signatures of the list.
        return if (pin.key in provenOlderKeys) KeyChange.PROVEN else KeyChange.UNPROVEN
    }

    companion object {
        const val MAX_BYTES = 16 * 1024
        const val MAX_KEYS = 20
        const val MAX_ENDPOINTS = 4
        private const val MAX_PROTOCOLS = 20
        private const val VERSION = 1

        /** The largest number is the last second of the year 9999, so a higher one is always possible in a `Long`. */
        val ENDPOINTS_VERSIONS = 1..253_402_300_799L

        // Unknown names are for later releases. A second value for a known name isn't valid.
        private val JSON = Json { ignoreUnknownKeys = true }
        private val PROTOCOL = Regex("[a-z0-9_.]{1,100}")

        /**
         * Returns the text of the document of [domain].
         *
         * @param keys the oldest key is first. Each key after the first one needs its signature by the key before it.
         * @param endpointsVersion a number that is higher than the one of each document with another endpoint
         * @param signer the last one of [keys]
         * @param marker a name for the list of protocols that no other instance uses. It tells this document from a copy of an older one.
         * @throws IllegalArgumentException when [parse] doesn't accept the text
         */
        fun write(
            domain: FederationDomain,
            keys: List<SignedKey>,
            host: FederationDomain,
            port: Int,
            endpointsVersion: Long,
            signer: SigningKey,
            marker: String? = null,
        ): String {
            require(keys.last().key == signer.publicKey) { "Only the current key can sign the endpoints." }
            val document = buildJsonObject {
                put("version", VERSION)
                put("domain", domain.toString())
                putJsonArray("keys") {
                    keys.forEachIndexed { index, entry ->
                        addJsonObject {
                            put("public_key", encodeBase64Url(entry.key.toByteArray()))
                            // The key before the first one isn't in the list, so nobody can check this signature.
                            if (index > 0) entry.signature?.let { put("signature", encodeBase64Url(it)) }
                        }
                    }
                }
                putJsonArray("endpoints") {
                    addJsonObject {
                        put("host", host.toString())
                        put("port", port)
                    }
                }
                put("endpoints_version", endpointsVersion)
                put(
                    "endpoints_signature",
                    encodeBase64Url(EndpointsSignature.sign(domain, signer, endpointsVersion, listOf("$host:$port"))),
                )
                putJsonArray("protocols") {
                    add(FEDERATION_PACKAGE)
                    marker?.let(::add)
                }
            }
            val text = JSON.encodeToString(JsonObject.serializer(), document)
            val parsed = requireNotNull(parse(text.encodeToByteArray(), domain)) { "The own document isn't valid." }
            require(parsed.endpointsVersion == endpointsVersion) { "The number of the endpoints isn't valid: $endpointsVersion." }
            return text
        }

        /** Returns `null` when [bytes] isn't a valid document of [domain]. */
        fun parse(bytes: ByteArray, domain: FederationDomain): InstanceDocument? {
            if (bytes.size > MAX_BYTES) return null
            val content = try {
                JSON.decodeFromString(DocumentContent, Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString())
            } catch (_: CharacterCodingException) {
                return null
            } catch (_: IllegalArgumentException) {
                // SerializationException is a subclass.
                return null
            }
            if (content.version != VERSION || content.domain != domain.toString()) return null
            if (content.keys.size !in 1..MAX_KEYS || content.endpoints.size !in 1..MAX_ENDPOINTS) return null
            if (content.protocols.size !in 1..MAX_PROTOCOLS || !content.protocols.all(PROTOCOL::matches)) return null
            val keys = content.keys.map { entry ->
                val signature = entry.signature?.let { decodeBase64Url(it, SIGNATURE_BYTES) ?: return null }
                val key = decodeBase64Url(entry.publicKey, Ed25519Group.KEY_BYTES)?.let(InstancePublicKey::parse)
                ListedKey(key ?: return null, signature)
            }
            if (keys.distinctBy { it.key }.size != keys.size) return null
            val isChain = keys.zipWithNext().all { (before, after) ->
                after.signature != null && KeyRotation.isSigned(domain, before.key, after.key, after.signature)
            }
            if (!isChain) return null
            val endpoints = content.endpoints.map { entry ->
                if (!EndpointResolver.isAllowedPort(entry.port)) return null
                Endpoint(FederationDomain.parse(entry.host) ?: return null, entry.port)
            }
            // A document without the signature is still valid, because its keys have their own proof.
            val signature = content.endpointsSignature?.let { decodeBase64Url(it, SIGNATURE_BYTES) }
            val endpointsVersion = content.endpointsVersion?.takeIf { version ->
                version in ENDPOINTS_VERSIONS && signature != null &&
                    EndpointsSignature.isSigned(domain, keys.last().key, version, endpoints.map { "${it.host}:${it.port}" }, signature)
            }
            return InstanceDocument(domain, keys, endpoints, endpointsVersion, content.protocols)
        }
    }
}

/**
 * The key that this instance trusts for a domain. Store both values.
 *
 * @property olderKeys the keys with a proof that [key] replaced them. A document that ends with one of them is old data.
 */
class PinnedKey(val key: InstancePublicKey, olderKeys: Collection<InstancePublicKey>) {
    val olderKeys: Set<InstancePublicKey> = olderKeys.toSet() - key

    /**
     * Returns the pin after the change to the current key of [document]. For [InstanceDocument.KeyChange.UNPROVEN], call it
     * only when the users accepted the new key.
     *
     * Without a proof, the replaced key isn't an older key: the new key can belong to an attacker. When the owner returns
     * with the replaced key, the document must start a recheck again.
     */
    fun replaceWith(document: InstanceDocument): PinnedKey = when (document.compareWith(this)) {
        InstanceDocument.KeyChange.NONE -> this
        InstanceDocument.KeyChange.PROVEN -> PinnedKey(document.currentKey, olderKeys + document.provenOlderKeys + key)
        InstanceDocument.KeyChange.UNPROVEN -> PinnedKey(document.currentKey, olderKeys + document.provenOlderKeys)
        InstanceDocument.KeyChange.OUTDATED -> throw IllegalArgumentException("The document has old data.")
    }

    companion object {
        /** The pin at the first contact. */
        fun first(document: InstanceDocument) = PinnedKey(document.currentKey, document.provenOlderKeys)
    }
}

private const val SIGNATURE_BYTES = 64

/** The proof of a rotation: the old key signs the new one. */
object KeyRotation {
    fun sign(domain: FederationDomain, oldKey: SigningKey, newKey: InstancePublicKey): ByteArray =
        oldKey.sign(text(domain, oldKey.publicKey, newKey))

    internal fun isSigned(
        domain: FederationDomain,
        oldKey: InstancePublicKey,
        newKey: InstancePublicKey,
        signature: ByteArray,
    ): Boolean = oldKey.verify(text(domain, oldKey, newKey), signature)

    private fun text(domain: FederationDomain, oldKey: InstancePublicKey, newKey: InstancePublicKey): ByteArray = listOf(
        "art-library-key-rotation-v1",
        domain.toString(),
        encodeBase64Url(oldKey.toByteArray()),
        encodeBase64Url(newKey.toByteArray()),
    ).joinToString("") { "$it\n" }.encodeToByteArray()
}

/**
 * The proof of the endpoints: the current key signs them with their number. Each use of a key has its own first line in the signed text, so no signature works
 * for another use.
 */
internal object EndpointsSignature {
    /** @param endpoints `host:port`, in the order of the document */
    fun sign(domain: FederationDomain, key: SigningKey, version: Long, endpoints: List<String>): ByteArray =
        key.sign(text(domain, key.publicKey, version, endpoints))

    fun isSigned(
        domain: FederationDomain,
        key: InstancePublicKey,
        version: Long,
        endpoints: List<String>,
        signature: ByteArray,
    ): Boolean = key.verify(text(domain, key, version, endpoints), signature)

    private fun text(domain: FederationDomain, key: InstancePublicKey, version: Long, endpoints: List<String>): ByteArray =
        (listOf("art-library-endpoints-v1", domain.toString(), encodeBase64Url(key.toByteArray()), version.toString()) + endpoints)
            .joinToString("") { "$it\n" }.encodeToByteArray()
}

internal fun encodeBase64Url(bytes: ByteArray): String = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)

/** Accepts only the one text that [encodeBase64Url] makes for [size] bytes. */
internal fun decodeBase64Url(text: String, size: Int): ByteArray? {
    val bytes = try {
        Base64.getUrlDecoder().decode(text)
    } catch (_: IllegalArgumentException) {
        return null
    }
    return bytes.takeIf { it.size == size && encodeBase64Url(it) == text }
}

private class DocumentContent(
    val version: Int,
    val domain: String,
    val keys: List<KeyContent>,
    val endpoints: List<EndpointContent>,
    val protocols: List<String>,
    val endpointsSignature: String?,
    val endpointsVersion: Long?,
) {
    companion object : DeserializationStrategy<DocumentContent> {
        private val keyList = ListSerializerOf(KeyContent)
        private val endpointList = ListSerializerOf(EndpointContent)
        private val texts = ListSerializer(String.serializer())
        override val descriptor = buildClassSerialDescriptor("InstanceDocument") {
            element<Int>("version")
            element<String>("domain")
            element("keys", keyList.descriptor)
            element("endpoints", endpointList.descriptor)
            element("protocols", texts.descriptor)
            element<String>("endpoints_signature", isOptional = true)
            element<Long>("endpoints_version", isOptional = true)
        }

        override fun deserialize(decoder: Decoder) = decoder.fields(descriptor) { index ->
            when (index) {
                0 -> decodeIntElement(descriptor, index)
                1 -> decodeStringElement(descriptor, index)
                2 -> decodeSerializableElement(descriptor, index, keyList)
                3 -> decodeSerializableElement(descriptor, index, endpointList)
                4 -> decodeSerializableElement(descriptor, index, texts)
                5 -> decodeStringElement(descriptor, index)
                else -> decodeLongElement(descriptor, index)
            }
        }.run { DocumentContent(required(0), required(1), required(2), required(3), required(4), get(5) as String?, get(6) as Long?) }
    }
}

private class KeyContent(val publicKey: String, val signature: String?) {
    companion object : DeserializationStrategy<KeyContent> {
        override val descriptor = buildClassSerialDescriptor("InstanceDocument.Key") {
            element<String>("public_key")
            element<String>("signature", isOptional = true)
        }

        override fun deserialize(decoder: Decoder) = decoder.fields(descriptor) { decodeStringElement(descriptor, it) }
            .run { KeyContent(required(0), get(1) as String?) }
    }
}

private class EndpointContent(val host: String, val port: Int) {
    companion object : DeserializationStrategy<EndpointContent> {
        override val descriptor = buildClassSerialDescriptor("InstanceDocument.Endpoint") {
            element<String>("host")
            element<Int>("port")
        }

        override fun deserialize(decoder: Decoder) = decoder.fields(descriptor) { index ->
            if (index == 0) decodeStringElement(descriptor, index) else decodeIntElement(descriptor, index)
        }.run { EndpointContent(required(0), required(1)) }
    }
}

/** Reads the known names of an object. The generated code of the library takes the last value of a name, this code fails. */
private fun Decoder.fields(descriptor: SerialDescriptor, read: CompositeDecoder.(index: Int) -> Any): Map<Int, Any> =
    decodeStructure(descriptor) {
        buildMap {
            while (true) {
                val index = decodeElementIndex(descriptor)
                if (index == CompositeDecoder.DECODE_DONE) break
                if (put(index, read(index)) != null) {
                    throw SerializationException("The name ${descriptor.getElementName(index)} is there two times.")
                }
            }
        }
    }

@Suppress("UNCHECKED_CAST")
private fun <T> Map<Int, Any>.required(index: Int): T =
    (this[index] ?: throw SerializationException("The value $index is missing.")) as T

private class ListSerializerOf<T>(private val element: DeserializationStrategy<T>) : DeserializationStrategy<List<T>> {
    @OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)
    override val descriptor = listSerialDescriptor(element.descriptor)

    override fun deserialize(decoder: Decoder): List<T> = decoder.decodeStructure(descriptor) {
        buildList {
            while (true) {
                val index = decodeElementIndex(descriptor)
                if (index == CompositeDecoder.DECODE_DONE) break
                add(decodeSerializableElement(descriptor, index, element))
            }
        }
    }
}
