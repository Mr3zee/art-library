package io.github.mr3zee.artlibrary.common.federation

import io.grpc.Metadata
import io.grpc.Status
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.api.common.AttributeKey
import io.opentelemetry.api.common.Attributes
import org.slf4j.LoggerFactory
import java.net.SocketAddress
import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes

/**
 * The checks of each call of another instance, in the order of "Request signing" in `docs/federation.md`.
 *
 * Before a valid signature, each caller gets the same answer after the same work. So a stranger can't find out which
 * instances have contact.
 *
 * @param sourceLimits `false` for `FEDERATION_SOURCE_LIMITS=off`. Only the administrator decides it.
 */
internal class FederationGuard(
    ownDomain: FederationDomain,
    private val ownKey: () -> SigningKey,
    private val peers: Peers,
    private val loads: DocumentLoads,
    private val sources: SourceAddresses,
    private val sourceLimits: Boolean,
    telemetry: OpenTelemetry,
    private val clock: FederationClock,
    nonces: NonceStore = NonceStore(clock),
    private val capacity: CallCapacity = CallCapacity(),
) : CallGuard {
    private val verifier = RequestVerifier(ownDomain, peers, clock, nonces)
    private val failuresOfSource = RateLimiter<String>(FAILURES_OF_SOURCE, 1.minutes, clock)
    private val allFailures = RateLimiter<Unit>(FAILURES_IN_TOTAL, 1.minutes, clock)
    private val callsOfDomain = RateLimiter<FederationDomain>(CALLS_OF_DOMAIN, 1.minutes, clock)
    private val logLines = RateLimiter<Unit>(LOG_LINES, 1.minutes, clock)
    private val rejected = telemetry.getMeter("io.github.mr3zee.artlibrary.federation")
        .counterBuilder("artlibrary.federation.rejected_requests")
        .setDescription("Requests of other instances that failed a check").build()

    /**
     * Each call counts as a failure until its signature is valid. Otherwise one source can start any number of calls
     * before the first one fails.
     */
    override fun start(headers: Metadata, address: SocketAddress?): GuardDecision.Reject? {
        if (!sourceLimits) return null
        val wait = failuresOfSource.tryAcquire(sources.of(headers, address)) ?: return null
        return rateLimited(wait)
    }

    override fun check(call: IncomingCall): GuardDecision {
        val source = if (sourceLimits) sources.of(call.headers, call.address) else null
        val verification = verifier.verify(call.path, call.headers, call.message)
        if (verification is Verification.Unproven) return reject(verification, source)
        verification as Verification.Proven
        if (source != null) failuresOfSource.giveBack(source)

        val domain = verification.caller.domain
        val sign = { answer: AnswerSummary -> verification.binding.sign(ownKey(), answer) }
        if (verification is Verification.Unusable) {
            count(CheckStep.NONCE)
            if (verification.isFull) return rateLimited(1.minutes, sign)
            return GuardDecision.Reject(Status.UNAUTHENTICATED, sign = sign)
        }
        if (!peers.isAllowed(domain)) return signedError(FederationError.INSTANCE_NOT_ALLOWED, sign)
        callsOfDomain.tryAcquire(domain)?.let { wait -> return rateLimited(wait, sign) }
        val release = capacity.tryAcquire(domain, peers.isKnown(domain), call.path) ?: return rateLimited(null, sign)
        return GuardDecision.Accept(verification.caller, release, sign)
    }

    private fun reject(verification: Verification.Unproven, source: String?): GuardDecision.Reject {
        count(verification.step)
        return when (verification.step) {
            CheckStep.DESTINATION -> withReason(FederationReason.WRONG_DESTINATION)
            CheckStep.TIME -> withReason(FederationReason.CLOCK_SKEW) {
                put(FederationMetadata.TIME, clock.now().epochSecond.toString())
            }

            else -> GuardInterceptor.generalRejection { afterFailure(verification, source) }
        }
    }

    private fun withReason(reason: FederationReason, change: Metadata.() -> Unit = {}) = GuardDecision.Reject(
        Status.UNAUTHENTICATED,
        Metadata().apply {
            put(FederationMetadata.REASON, reason.name)
            change()
        },
    )

    /** Runs after the answer, so its time shows nothing to the caller. */
    private fun afterFailure(verification: Verification.Unproven, source: String?) {
        val domain = verification.claimed ?: return
        verification.failure?.let { log.error("The keys of other instances aren't available", it) }
        val isBelowTotal = allFailures.tryAcquire(Unit) == null
        // The domain passed the check of its form, so it can't change the structure of the log.
        if (logLines.tryAcquire(Unit) == null) log.warn("A request in the name of {} has no valid signature", domain)
        if (isBelowTotal && verification.isKeyMissing) loads.request(domain, source)
    }

    private fun rateLimited(wait: Duration?, sign: ((AnswerSummary) -> Metadata)? = null): GuardDecision.Reject =
        signedError(FederationError.RATE_LIMITED, sign, wait)

    private fun signedError(error: FederationError, sign: ((AnswerSummary) -> Metadata)?, wait: Duration? = null) =
        GuardDecision.Reject(error.toStatus(), error.toTrailers(wait), sign)

    private fun count(step: CheckStep) = rejected.add(1, Attributes.of(STEP, step.name))

    companion object {
        const val FAILURES_OF_SOURCE = 60
        const val FAILURES_IN_TOTAL = 600
        const val CALLS_OF_DOMAIN = 600
        private const val LOG_LINES = 10
        private val STEP = AttributeKey.stringKey("step")
        private val log = LoggerFactory.getLogger(FederationGuard::class.java)
    }
}

/**
 * The places for calls with a valid signature. Domains without a friendship can use only a part of them, so they can't
 * stop the friends.
 *
 * @param perDomain the calls at the same time for one domain
 * @param librariesOfDomain the library streams at the same time for one domain
 */
internal class CallCapacity(
    private val total: Int = 128,
    private val strangers: Int = total / 2,
    private val perDomain: Int = 32,
    private val librariesOfDomain: Int = 4,
) {
    private var used = 0
    private var usedByStrangers = 0
    private val calls = HashMap<FederationDomain, Int>()
    private val libraries = HashMap<FederationDomain, Int>()

    /** Returns the function that gives the place back, or `null` without a free place. */
    @Synchronized
    fun tryAcquire(domain: FederationDomain, isKnown: Boolean, path: String): (() -> Unit)? {
        val isLibrary = path == "/${FederationLimits.READ_LIBRARY}"
        if (used >= total || !isKnown && usedByStrangers >= strangers) return null
        if ((calls[domain] ?: 0) >= perDomain) return null
        if (isLibrary && (libraries[domain] ?: 0) >= librariesOfDomain) return null
        used++
        if (!isKnown) usedByStrangers++
        calls.merge(domain, 1, Int::plus)
        if (isLibrary) libraries.merge(domain, 1, Int::plus)
        return { release(domain, isKnown, isLibrary) }
    }

    @Synchronized
    private fun release(domain: FederationDomain, isKnown: Boolean, isLibrary: Boolean) {
        used--
        if (!isKnown) usedByStrangers--
        calls.removeOne(domain)
        if (isLibrary) libraries.removeOne(domain)
    }

    private fun HashMap<FederationDomain, Int>.removeOne(domain: FederationDomain) {
        computeIfPresent(domain) { _, count -> if (count == 1) null else count - 1 }
    }

    @get:Synchronized
    val free: Int get() = total - used
}
