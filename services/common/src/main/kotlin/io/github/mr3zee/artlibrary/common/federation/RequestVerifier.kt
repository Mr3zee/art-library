package io.github.mr3zee.artlibrary.common.federation

import io.grpc.Metadata
import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes

/** The checks of [RequestVerifier] in their order. The metric for rejected requests has these values. */
internal enum class CheckStep { FORMAT, DESTINATION, OWN_DOMAIN, TIME, SIGNATURE, NONCE }

internal sealed interface Verification {
    /** The request has no valid signature. The answer has no signature. */
    class Unproven(
        val step: CheckStep,
        /** The domain that the request claims, when only the signature was wrong. */
        val claimed: FederationDomain? = null,
        /** The key that the request names isn't stored. */
        val isKeyMissing: Boolean = false,
        /** The error of [Peers]. */
        val failure: Exception? = null,
    ) : Verification

    /** The signature is valid. */
    sealed interface Proven : Verification {
        val caller: VerifiedCaller
        val binding: AnswerBinding
    }

    /** The rules after the signature refused the call. Its nonce isn't stored. */
    class Refused(
        override val caller: VerifiedCaller,
        override val binding: AnswerBinding,
        val refusal: Refusal,
    ) : Proven

    /** All checks passed. */
    class Valid(override val caller: VerifiedCaller, override val binding: AnswerBinding) : Proven

    /** The nonce is not new, or the store for nonces [isFull]. */
    class Unusable(
        override val caller: VerifiedCaller,
        override val binding: AnswerBinding,
        val isFull: Boolean,
    ) : Proven
}

/** @property wait the time after which the caller can try again */
internal class Refusal(val error: FederationError, val wait: Duration? = null)

/**
 * Checks a request completely: the format, the destination, the time, the content, the signature, and the nonce. This is
 * the only way to accept a request, so no code can forget one of the checks.
 *
 * The work is the same for a known and an unknown key. For an unknown one, it checks the signature with a key that nobody has.
 * The JDK reads half of all keys about 10 microseconds slower than the others. So each check also reads a key of the other
 * half. Otherwise the time shows if the key of a domain, which is public, is in use.
 */
internal class RequestVerifier(
    private val ownDomain: FederationDomain,
    private val peers: Peers,
    private val clock: FederationClock,
    private val nonces: NonceStore = NonceStore(clock),
) {
    private val fastDummyKey = dummyKey(isSlow = false)
    private val slowDummyKey = dummyKey(isSlow = true)

    private fun dummyKey(isSlow: Boolean): InstancePublicKey =
        generateSequence { InstanceKey.generate().publicKey }.first { it.isSlow == isSlow }

    /**
     * @param path the path of the call, with `/` at the start
     * @param refuse the limit of the domain and the rules of the administrator. They come before the nonce, so a refused
     *   call takes no place in the store, and each second use counts for the limit.
     */
    fun verify(
        path: String,
        headers: Metadata,
        message: ByteArray,
        refuse: (VerifiedCaller) -> Refusal?,
    ): Verification {
        val signature = RequestSignature.parse(headers) ?: return Verification.Unproven(CheckStep.FORMAT)
        if (signature.destination != ownDomain.toString()) return Verification.Unproven(CheckStep.DESTINATION)
        val parameters = signature.parameters
        val domain = parameters.domain
        if (domain == ownDomain) return Verification.Unproven(CheckStep.OWN_DOMAIN)
        val skew = clock.now().toEpochMilli() - parameters.created * 1_000
        if (skew !in -MAX_CLOCK_SKEW.inWholeMilliseconds..MAX_CLOCK_SKEW.inWholeMilliseconds) {
            return Verification.Unproven(CheckStep.TIME)
        }

        var failure: Exception? = null
        val key = try {
            peers.key(domain, parameters.keyId)?.takeIf { it.id == parameters.keyId }
        } catch (e: Exception) {
            // With an answer at this place, a stranger sees which domains need the broken store.
            failure = e
            null
        }
        val checkedKey = key ?: fastDummyKey
        (if (checkedKey.isSlow) fastDummyKey else slowDummyKey).prepare()
        val isSigned = signature.isSignedBy(checkedKey, path, message)
        if (key == null || !isSigned) {
            return Verification.Unproven(CheckStep.SIGNATURE, domain, isKeyMissing = key == null, failure)
        }

        val caller = VerifiedCaller(domain, key)
        val binding = AnswerBinding(domain, ownDomain, path, parameters.nonce)
        refuse(caller)?.let { return Verification.Refused(caller, binding, it) }
        return when (nonces.add(domain, parameters.nonce, peers.isKnown(domain))) {
            NonceStore.Result.NEW -> Verification.Valid(caller, binding)
            NonceStore.Result.REPEATED -> Verification.Unusable(caller, binding, isFull = false)
            NonceStore.Result.FULL -> Verification.Unusable(caller, binding, isFull = true)
        }
    }

    companion object {
        val MAX_CLOCK_SKEW: Duration = 5.minutes
    }
}
