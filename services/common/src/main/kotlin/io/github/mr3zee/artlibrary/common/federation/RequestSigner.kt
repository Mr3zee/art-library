package io.github.mr3zee.artlibrary.common.federation

import io.github.mr3zee.artlibrary.common.SafeMessage
import io.grpc.Status
import kotlinx.coroutines.withContext
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import java.security.SecureRandom
import java.time.Instant
import java.util.Base64
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.time.Duration

/**
 * Signs the calls of this instance and checks the answers.
 *
 * @param key gives the current key. Each call asks again, so a rotation needs no new object.
 */
class RequestSigner internal constructor(
    private val ownDomain: FederationDomain,
    private val clock: FederationClock,
    private val key: () -> SigningKey,
) {
    constructor(ownDomain: FederationDomain, key: () -> SigningKey) : this(ownDomain, FederationClock.System, key)

    private val random = SecureRandom()

    /**
     * Runs one call of another instance in [block]. Use the client from [FederationClients] in it, and collect a stream
     * inside it. A second call in the same block fails before it is sent. Otherwise nobody can tell which of the two calls
     * the other instance answered. For another try, use this function again. The memory of the answer counts until the end of [block].
     *
     * @param expectedKey the key that must sign the answer: the key of the friendship, or without a friendship the key that
     *   this instance trusts for [destination]
     * @throws FederationCallException when the call fails
     */
    suspend fun <T> call(destination: FederationDomain, expectedKey: InstancePublicKey, block: suspend () -> T): T =
        call({ held -> signerFor(destination, expectedKey, held) }, block)

    /** One call of this instance itself, for the self-test. [onNonce] runs before the request leaves. */
    internal suspend fun <T> callOwn(onNonce: (String) -> Unit, block: suspend () -> T): T =
        call({ held -> signerFor(ownDomain, key().publicKey, held, onNonce) }, block)

    private suspend fun <T> call(signerOf: (HeldAnswer) -> CallSigner, block: suspend () -> T): T {
        val held = HeldAnswer()
        val signer = OneCallSigner(signerOf(held))
        try {
            return withContext(signer.asContextElement()) { block() }
        } catch (e: GrpcStatusException) {
            throw FederationCallException.of(e, signer)
        } catch (e: FederationCallException) {
            // The block called a third instance. Its signature says nothing about this call.
            throw FederationCallException.unsigned(e)
        } finally {
            held.release()
        }
    }

    internal fun signerFor(
        destination: FederationDomain,
        expectedKey: InstancePublicKey,
        held: HeldAnswer? = null,
        onNonce: (String) -> Unit = {},
    ) = CallSigner { path, message ->
        val currentKey = key()
        val nonce = Base64.getEncoder().encodeToString(ByteArray(NONCE_BYTES).also(random::nextBytes))
        onNonce(nonce)
        val parameters = SignatureParameters(clock.now().epochSecond, nonce, ownDomain, currentKey.publicKey.id)
        val request = RequestSignature.create(currentKey, path, message, destination, parameters)
        val binding = AnswerBinding(ownDomain, destination, path, nonce)
        SignedRequest(
            headers = request.toMetadata(),
            owner = destination.registrable,
            namesAnotherKey = { binding.namesAnotherKey(expectedKey, it) },
            held = held,
            verify = { answer, trailers -> binding.isSigned(expectedKey, answer, trailers) },
        )
    }

    private companion object {
        const val NONCE_BYTES = 16
    }
}

/** Signs only one request, so the proof of an error belongs to one call. */
private class OneCallSigner(private val signer: CallSigner) : CallSigner {
    private val isUsed = AtomicBoolean()

    override fun sign(path: String, message: ByteArray): SignedRequest {
        check(!isUsed.getAndSet(true)) { "A block can have only one call of another instance." }
        return signer.sign(path, message)
    }
}

/**
 * A call of another instance failed.
 *
 * @property isSigned the other instance signed this error as the answer to this call. All other errors prove nothing, for
 *   example an error of the own code in the block. They must not change a record.
 * @property code the status of the other instance, or the local reason
 * @property reason `null` when the answer has no reason or a reason that this release doesn't know
 * @property retryAfter the time that the other instance asks for, at most 1 hour. It has no signature.
 * @property receiverTime the clock of the other instance, only for [FederationReason.CLOCK_SKEW]. It has no signature.
 * @property hasUnknownKey the answer names another key than the expected one. The instance can have a new key, so load its
 *   document.
 */
class FederationCallException private constructor(
    val isSigned: Boolean,
    val code: GrpcStatusCode,
    val reason: FederationReason?,
    val retryAfter: Duration?,
    val receiverTime: Instant?,
    val hasUnknownKey: Boolean,
    cause: Throwable,
) : Exception("The call of another instance failed: $code, $reason, signed: $isSigned", cause), SafeMessage {
    internal companion object {
        fun of(e: GrpcStatusException, signer: CallSigner): FederationCallException {
            val unverified = e.status.cause as? UnverifiedAnswerException
            val isSigned = (e.status.cause as? SignedAnswerProof)?.signer === signer
            val trailers = unverified?.trailers ?: e.trailers.takeIf { isSigned }
            val status = unverified?.status ?: e.status
            return FederationCallException(
                isSigned = isSigned,
                code = GrpcStatusCode.entries.find { it.value == status.code.value() } ?: GrpcStatusCode.UNKNOWN,
                reason = trailers?.single(FederationMetadata.REASON)?.let { text ->
                    FederationReason.entries.find { it.name == text }
                },
                retryAfter = trailers?.retryAfter(),
                receiverTime = trailers?.single(FederationMetadata.TIME)?.toLongOrNull()
                    ?.takeIf { it in 0..MAX_TIME }?.let(Instant::ofEpochSecond),
                hasUnknownKey = unverified?.namesAnotherKey == true,
                cause = e,
            )
        }

        fun unsigned(e: FederationCallException) =
            FederationCallException(false, e.code, reason = null, retryAfter = null, receiverTime = null, hasUnknownKey = false, e)

        /** The end of the year 9999. */
        private const val MAX_TIME = 253_402_300_799L
    }
}
