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
 * @param ownCalls the call of the self-test
 * @param isOpen false while the instance has no account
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
    private val ownCalls: OwnCalls = OwnCalls(),
    private val isOpen: () -> Boolean = { true },
) : CallGuard {
    private val domain = ownDomain
    private val verifier = RequestVerifier(ownDomain, peers, clock, nonces)
    private val failuresOfSource = RateLimiter<String>(FAILURES_OF_SOURCE, 1.minutes, clock)
    private val failuresOfSite = RateLimiter<String>(FAILURES_OF_SITE, 1.minutes, clock)
    private val allFailures = RateLimiter<Unit>(FAILURES_IN_TOTAL, 1.minutes, clock)
    private val callsOfDomain = RateLimiter<FederationDomain>(CALLS_OF_DOMAIN, 1.minutes, clock)
    // Forged requests write many entries. They must not hide the errors.
    private val errors = LimitedLog(LoggerFactory.getLogger(FederationGuard::class.java), clock)
    private val log = LimitedLog(LoggerFactory.getLogger(FederationGuard::class.java), clock)
    private val sharedSource = SharedSourceWarning {
        ownCalls.hasSharedSource = true
        log.write { warn(it) }
    }
    private val rejected = telemetry.getMeter(FEDERATION_METER)
        .counterBuilder("artlibrary.federation.rejected_requests")
        .setDescription("Requests of other instances that failed a check").build()
    private val limits = LimitMetric(telemetry)

    init {
        telemetry.getMeter(FEDERATION_METER).gaugeBuilder("artlibrary.federation.nonces.used")
            .setDescription("The used part of the store for nonces, from 0 to 1").buildWithCallback { it.record(nonces.usedShare) }
    }

    /**
     * Each call counts as a failure until its signature is valid. Otherwise one source can start any number of calls
     * before the first one fails.
     *
     * The call of the self-test doesn't count. With a proxy that isn't trusted, all callers share one limit, and the self-test must find
     * exactly this problem while strangers use the limit up. Only this service and its proxy know the nonce, and [check] still needs the
     * signature.
     */
    override fun start(headers: Metadata, address: SocketAddress?): GuardDecision.Reject? {
        if (ownCalls.isAnnounced(headers)) return null
        // The same answer for each caller and each call, before any other check.
        if (!isOpen()) return GuardDecision.Reject(Status.UNAVAILABLE)
        if (!sourceLimits) return null
        val source = sources.of(headers, address)
        failuresOfSource.tryAcquire(source.address)?.let { return rateLimited(ReachedLimit.SOURCE, it) }
        failuresOfSite.tryAcquire(source.site)?.let { wait ->
            failuresOfSource.giveBack(source.address)
            return rateLimited(ReachedLimit.NETWORK, wait)
        }
        return null
    }

    override fun check(call: IncomingCall): GuardDecision {
        val source = if (sourceLimits) sources.of(call.headers, call.address) else null
        acceptOwn(call)?.let { return it }
        val verification = verifier.verify(call.path, call.headers, call.message, ::refuse)
        if (verification is Verification.Unproven) return reject(verification, source)
        verification as Verification.Proven
        val sign = { answer: AnswerSummary -> verification.binding.sign(ownKey(), answer) }
        if (verification is Verification.Unusable) {
            count(CheckStep.NONCE)
            if (verification.isFull) return rateLimited(ReachedLimit.CAPACITY, 1.minutes, sign)
            return GuardDecision.Reject(Status.UNAUTHENTICATED, sign = sign)
        }
        if (verification is Verification.Refused) {
            return signedError(verification.refusal.error, sign, verification.refusal.wait)
        }
        // Only a call without any problem gives the token of its source back.
        if (source != null) {
            failuresOfSource.giveBack(source.address)
            failuresOfSite.giveBack(source.site)
            sharedSource.add(verification.caller.domain, source)
        }
        val domain = verification.caller.domain
        val release = capacity.tryAcquire(domain, peers.isKnown(domain), call.path) ?: return rateLimited(ReachedLimit.CAPACITY, null, sign)
        return GuardDecision.Accept(verification.caller, release, sign)
    }

    /** The call of the self-test uses no place and no limit, because only one can run. */
    private fun acceptOwn(call: IncomingCall): GuardDecision.Accept? {
        val key = ownKey()
        val binding = ownCalls.accept(call, domain, key, clock) {
            if (sourceLimits) sources.stateOf(call.headers, call.address) else SourceState.NOT_USED
        } ?: return null
        return GuardDecision.Accept(VerifiedCaller(domain, key.publicKey)) { binding.sign(ownKey(), it) }
    }

    private fun refuse(caller: VerifiedCaller): Refusal? {
        callsOfDomain.tryAcquire(caller.domain)?.let {
            limits.count(ReachedLimit.DOMAIN)
            return Refusal(FederationError.RATE_LIMITED, it)
        }
        return if (peers.isAllowed(caller.domain)) null else Refusal(FederationError.INSTANCE_NOT_ALLOWED)
    }

    private fun reject(verification: Verification.Unproven, source: Source?): GuardDecision.Reject {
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

    /** Runs after the answer, so its time shows nothing to the caller. [loads] hides if the key is missing. */
    private fun afterFailure(verification: Verification.Unproven, source: Source?) {
        val domain = verification.claimed ?: return
        verification.failure?.let { e -> errors.write { error("The keys of other instances aren't available", e) } }
        val isBelowTotal = allFailures.tryAcquire(Unit) == null
        if (!isBelowTotal) limits.count(ReachedLimit.TOTAL)
        // The domain passed the check of its form, so it can't change the structure of the log.
        log.write { warn("A request in the name of {} has no valid signature", domain) }
        if (isBelowTotal) loads.signatureFailed(domain, source?.site, verification.isKeyMissing)
    }

    private fun rateLimited(limit: ReachedLimit, wait: Duration?, sign: ((AnswerSummary) -> Metadata)? = null): GuardDecision.Reject {
        limits.count(limit)
        return signedError(FederationError.RATE_LIMITED, sign, wait)
    }

    private fun signedError(error: FederationError, sign: ((AnswerSummary) -> Metadata)?, wait: Duration? = null) =
        GuardDecision.Reject(error.toStatus(), error.toTrailers(wait), sign)

    private fun count(step: CheckStep) = rejected.add(1, Attributes.of(STEP, step.name))

    companion object {
        const val FAILURES_OF_SOURCE = 60
        const val FAILURES_OF_SITE = 300
        const val FAILURES_IN_TOTAL = 600
        const val CALLS_OF_DOMAIN = 600
        private val STEP = AttributeKey.stringKey("step")
    }
}

/**
 * Warns one time when instances of several owners all have the same source address. Then the reverse proxy hides the addresses, and
 * one attacker can block all callers. The service changes no limit because of it: one attacker can look the same.
 */
internal class SharedSourceWarning(private val warn: (String) -> Unit) {
    private val owners = mutableSetOf<String>()
    private var source: String? = null
    private var isDone = false

    @Synchronized
    fun add(caller: FederationDomain, from: Source) {
        if (isDone) return
        // Two addresses: the service sees the real ones.
        if (source != null && source != from.address) isDone = true
        source = from.address
        owners += caller.registrable
        if (isDone || owners.size < OWNERS) return
        isDone = true
        warn(
            "All other instances have the source address ${from.address}. Add the address of the reverse proxy to " +
                "FEDERATION_TRUSTED_PROXIES, or set FEDERATION_SOURCE_LIMITS=off for a tunnel without the PROXY protocol.",
        )
    }

    private companion object {
        const val OWNERS = 3
    }
}

/**
 * The places for calls with a valid signature. Domains without a friendship can use only a part of them, so they can't
 * stop the friends.
 *
 * @param perDomain the calls at the same time for one domain with a friendship
 * @param perStranger the calls at the same time for one registrable domain without a friendship
 * @param librariesOfDomain the library streams at the same time for one domain
 */
internal class CallCapacity(
    private val total: Int = 128,
    private val strangers: Int = total / 2,
    private val perDomain: Int = 32,
    private val perStranger: Int = 8,
    private val librariesOfDomain: Int = 4,
) {
    private var used = 0
    private var usedByStrangers = 0
    private val calls = HashMap<String, Int>()
    private val libraries = HashMap<String, Int>()

    /** Returns the function that gives the place back, or `null` without a free place. */
    @Synchronized
    fun tryAcquire(domain: FederationDomain, isKnown: Boolean, path: String): (() -> Unit)? {
        val isLibrary = path == "/${FederationLimits.READ_LIBRARY}"
        if (used >= total || !isKnown && usedByStrangers >= strangers) return null
        val owner = domain.owner(isKnown)
        if ((calls[owner] ?: 0) >= (if (isKnown) perDomain else perStranger)) return null
        if (isLibrary && (libraries[owner] ?: 0) >= librariesOfDomain) return null
        used++
        if (!isKnown) usedByStrangers++
        calls.merge(owner, 1, Int::plus)
        if (isLibrary) libraries.merge(owner, 1, Int::plus)
        return { release(owner, isKnown, isLibrary) }
    }

    @Synchronized
    private fun release(owner: String, isKnown: Boolean, isLibrary: Boolean) {
        used--
        if (!isKnown) usedByStrangers--
        calls.removeOne(owner)
        if (isLibrary) libraries.removeOne(owner)
    }

    private fun HashMap<String, Int>.removeOne(owner: String) {
        computeIfPresent(owner) { _, count -> if (count == 1) null else count - 1 }
    }

    @get:Synchronized
    val free: Int get() = total - used
}
