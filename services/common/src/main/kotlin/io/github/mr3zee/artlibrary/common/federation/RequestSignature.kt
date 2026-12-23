package io.github.mr3zee.artlibrary.common.federation

import io.grpc.Metadata
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.util.Base64

/**
 * The parameters of the signature of a request. It is one fixed profile of RFC 9421, see "Request signing" in
 * `docs/federation.md`.
 *
 * @property created the Unix time in seconds
 * @property nonce 16 random bytes in base64
 * @property domain the domain that the caller claims. Only a valid signature proves it.
 */
internal data class SignatureParameters(
    val created: Long,
    val nonce: String,
    val domain: FederationDomain,
    val keyId: String,
) {
    /** The value of `@signature-params`. */
    override fun toString(): String =
        """$COMPONENTS;created=$created;nonce="$nonce";keyid="$domain#$keyId";alg="ed25519";tag="$TAG""""

    companion object {
        private const val COMPONENTS = """("@method" "@path" "content-digest" "art-library-destination")"""
        private const val TAG = "artlibrary-federation-v1"

        // The last character of 16 bytes in base64 has only two bits, so only four characters are canonical.
        private val FORMAT = Regex(
            Regex.escape("$COMPONENTS;created=") + "(0|[1-9][0-9]{0,11})" +
                Regex.escape(";nonce=\"") + "([A-Za-z0-9+/]{21}[AQgw]==)" +
                Regex.escape("\";keyid=\"") + "([a-z0-9.-]{1,253})#([a-z2-7]{26})" +
                Regex.escape("\";alg=\"ed25519\";tag=\"$TAG\""),
        )

        /** Accepts only the exact text that [toString] makes. */
        fun parse(text: String): SignatureParameters? {
            val (created, nonce, domain, keyId) = FORMAT.matchEntire(text)?.destructured ?: return null
            return SignatureParameters(created.toLong(), nonce, FederationDomain.parse(domain) ?: return null, keyId)
        }
    }
}

/** The signature of a request as it is in the headers. */
internal class RequestSignature(
    val parameters: SignatureParameters,
    val contentDigest: String,
    val destination: String,
    val signature: ByteArray,
) {
    /**
     * Checks the content, the path, and the signature. It does all the work also when one part is wrong. Only
     * [RequestVerifier] uses it, because a request needs more checks.
     */
    fun isSignedBy(key: InstancePublicKey, path: String, message: ByteArray): Boolean {
        val expected = contentDigest(message).encodeToByteArray()
        val hasContent = MessageDigest.isEqual(contentDigest.encodeToByteArray(), expected)
        val hasSignature = key.verify(signatureBase(path, contentDigest, destination, parameters), signature)
        return hasContent and hasSignature
    }

    fun toMetadata(): Metadata = Metadata().apply {
        put(FederationMetadata.CONTENT_DIGEST, contentDigest)
        put(FederationMetadata.DESTINATION, destination)
        put(FederationMetadata.SIGNATURE_INPUT, "$LABEL=$parameters")
        put(FederationMetadata.SIGNATURE, "$LABEL=:${Base64.getEncoder().encodeToString(signature)}:")
    }

    companion object {
        private const val LABEL = "sig1"
        private val SIGNATURE_FORMAT = Regex("$LABEL=:([A-Za-z0-9+/]{85}[AQgw]==):")

        /** Signs [message], which must be the bytes that the caller sends. [path] starts with `/`. */
        fun create(
            key: SigningKey,
            path: String,
            message: ByteArray,
            destination: FederationDomain,
            parameters: SignatureParameters,
        ): RequestSignature {
            val digest = contentDigest(message)
            val signature = key.sign(signatureBase(path, digest, destination.toString(), parameters))
            return RequestSignature(parameters, digest, destination.toString(), signature)
        }

        /** Returns `null` when a header is missing, is there two times, or has another form than the profile. */
        fun parse(headers: Metadata): RequestSignature? {
            val input = headers.single(FederationMetadata.SIGNATURE_INPUT) ?: return null
            if (!input.startsWith("$LABEL=")) return null
            val signature = headers.single(FederationMetadata.SIGNATURE)?.let(SIGNATURE_FORMAT::matchEntire) ?: return null
            return RequestSignature(
                parameters = SignatureParameters.parse(input.removePrefix("$LABEL=")) ?: return null,
                contentDigest = headers.single(FederationMetadata.CONTENT_DIGEST) ?: return null,
                destination = headers.single(FederationMetadata.DESTINATION) ?: return null,
                signature = Base64.getDecoder().decode(signature.groupValues[1]),
            )
        }
    }
}

/** The digest covers the gRPC content: the byte 0 for "not compressed", the length, and the message. */
internal fun contentDigest(message: ByteArray): String {
    val hash = MessageDigest.getInstance("SHA-256").run {
        update(0)
        update(lengthPrefix(message))
        digest(message)
    }
    return "sha-256=:${Base64.getEncoder().encodeToString(hash)}:"
}

internal fun lengthPrefix(message: ByteArray): ByteArray = ByteBuffer.allocate(Int.SIZE_BYTES).putInt(message.size).array()

/** The signature base of RFC 9421, section 2.5. gRPC always uses the method POST. */
internal fun signatureBase(
    path: String,
    contentDigest: String,
    destination: String,
    parameters: SignatureParameters,
): ByteArray = listOf(
    "\"@method\": POST",
    "\"@path\": $path",
    "\"content-digest\": $contentDigest",
    "\"art-library-destination\": $destination",
    "\"@signature-params\": $parameters",
).joinToString("\n").encodeToByteArray()
