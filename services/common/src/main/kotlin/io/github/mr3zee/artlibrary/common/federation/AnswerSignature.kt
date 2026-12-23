package io.github.mr3zee.artlibrary.common.federation

import io.grpc.Metadata
import io.grpc.Status
import java.security.MessageDigest
import java.util.Base64

/** The parts of an answer that the signature covers, without the parts that come from the request. */
internal data class AnswerSummary(val status: Int, val reason: String, val messages: Int, val hash: String)

/** Counts and hashes the messages of an answer. */
internal class AnswerDigest {
    private val hash = MessageDigest.getInstance("SHA-256")
    private var messages = 0

    fun add(message: ByteArray) {
        messages++
        hash.update(lengthPrefix(message))
        hash.update(message)
    }

    /** Ends the digest. Returns `null` when [trailers] has the reason two times. */
    fun finish(status: Status, trailers: Metadata): AnswerSummary? {
        val reasons = trailers.getAll(FederationMetadata.REASON)?.toList().orEmpty()
        if (reasons.size > 1) return null
        return AnswerSummary(
            status = status.code.value(),
            reason = reasons.firstOrNull().orEmpty(),
            messages = messages,
            hash = Base64.getEncoder().encodeToString(hash.digest()),
        )
    }
}

/**
 * The parts of an answer that come from the request. See "Response signing" in `docs/federation.md`.
 *
 * @property path the path of the call, with `/` at the start
 * @property nonce the nonce of the request, as in the request
 */
internal data class AnswerBinding(
    val caller: FederationDomain,
    val receiver: FederationDomain,
    val path: String,
    val nonce: String,
) {
    /** Returns the trailers with the signature. */
    fun sign(key: SigningKey, answer: AnswerSummary): Metadata = Metadata().apply {
        put(FederationMetadata.RESPONSE_KEY_ID, "$receiver#${key.publicKey.id}")
        put(FederationMetadata.RESPONSE_SIGNATURE, Base64.getEncoder().encodeToString(key.sign(text(answer))))
    }

    fun isSigned(key: InstancePublicKey, answer: AnswerSummary, trailers: Metadata): Boolean {
        if (trailers.single(FederationMetadata.RESPONSE_KEY_ID) != "$receiver#${key.id}") return false
        val encoded = trailers.single(FederationMetadata.RESPONSE_SIGNATURE) ?: return false
        val signature = try {
            Base64.getDecoder().decode(encoded)
        } catch (_: IllegalArgumentException) {
            return false
        }
        return key.verify(text(answer), signature)
    }

    /** Tells if the answer names a key of the receiver that isn't [key]. The text has no proof. */
    fun namesAnotherKey(key: InstancePublicKey, trailers: Metadata): Boolean {
        val named = trailers.single(FederationMetadata.RESPONSE_KEY_ID) ?: return false
        return named.startsWith("$receiver#") && named != "$receiver#${key.id}"
    }

    private fun text(answer: AnswerSummary): ByteArray = listOf(
        "art-library-response-v1",
        caller.toString(),
        receiver.toString(),
        path,
        nonce,
        answer.status.toString(),
        answer.reason,
        answer.messages.toString(),
        answer.hash,
    ).joinToString("") { "$it\n" }.encodeToByteArray()
}
