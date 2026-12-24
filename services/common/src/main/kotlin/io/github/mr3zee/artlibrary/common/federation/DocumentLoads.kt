package io.github.mr3zee.artlibrary.common.federation

import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.slf4j.LoggerFactory
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes

/** Gets each request with a signature that isn't valid. */
fun interface DocumentLoads {
    /**
     * It must return at once. The caller of the request already has its answer.
     *
     * @param domain the domain that the request claims
     * @param source the source network, or `null` when the limits for sources are off
     * @param isKeyMissing the key of the request isn't stored, so the document can have a new one
     */
    fun signatureFailed(domain: FederationDomain, source: String?, isKeyMissing: Boolean)
}

/**
 * Loads the documents that failed signatures and own users ask for.
 *
 * A stranger can watch the loads of an own domain. So neither the limits nor the time of a load may depend on what this
 * instance knows about another domain:
 *
 * - Each failed signature uses the limits of the source and of all callers, also when no load is necessary.
 * - A domain with a friendship also has a load above these limits. This depends only on the domain itself. The friends have
 *   no common limit, because the owner of many such domains could see which other domains use it. One load in 5 minutes for
 *   each domain, and the limit for all failed signatures, bound the number of these loads.
 * - Each failed signature waits for [LOAD_DELAY] before the first look at the domain, also when no load is necessary. Without it, the load
 *   starts while the server still sends the answer, and the answer is 1 to 5 microseconds later than one without a load.
 * - After this time, each load starts next to the others. The limits bound their number, so there is no queue that shows a load by
 *   a delay.
 * - Strangers, friends, and own users each have their own connections and threads for DNS.
 *
 * @param createLoader makes one loader for each of the three groups
 * @param onLoad gets the result of a load that a failed signature caused. It decides about the key.
 */
class DocumentLoadScheduler internal constructor(
    private val peers: Peers,
    private val clock: FederationClock,
    createLoader: () -> DocumentLoader,
    dispatcher: CoroutineDispatcher = Dispatchers.Default,
    telemetry: OpenTelemetry = OpenTelemetry.noop(),
    private val onLoad: suspend (FederationDomain, DocumentLoad) -> Unit,
) : DocumentLoads, AutoCloseable {
    constructor(
        peers: Peers,
        createLoader: () -> DocumentLoader,
        telemetry: OpenTelemetry = OpenTelemetry.noop(),
        onLoad: suspend (FederationDomain, DocumentLoad) -> Unit,
    ) : this(peers, FederationClock.System, createLoader, telemetry = telemetry, onLoad = onLoad)

    private val metric = LoadMetric(telemetry)

    private val strangers = createLoader()
    private val friends = createLoader()
    private val ownUsers = createLoader()
    private val scope = CoroutineScope(SupervisorJob() + dispatcher)
    private val log = LimitedLog(LoggerFactory.getLogger(DocumentLoadScheduler::class.java), clock)

    private val loadsOfSource = RateLimiter<String>(LOADS_OF_SOURCE, 1.minutes, clock)
    private val loadsInTotal = RateLimiter<Unit>(LOADS_IN_TOTAL, 1.minutes, clock)
    private val loadsOfUsers = RateLimiter<Unit>(LOADS_OF_USERS, 1.minutes, clock)
    private val loadsOfDomain = RateLimiter<FederationDomain>(1, 5.minutes, clock)

    override fun signatureFailed(domain: FederationDomain, source: String?, isKeyMissing: Boolean) {
        clock.schedule(LOAD_DELAY) { startLoad(domain, source, isKeyMissing) }
    }

    private fun startLoad(domain: FederationDomain, source: String?, isKeyMissing: Boolean) {
        // This comes before each look at the domain.
        val isWithinLimits = (source == null || loadsOfSource.tryAcquire(source) == null) &&
            loadsInTotal.tryAcquire(Unit) == null
        if (!isKeyMissing || !peers.isAllowed(domain)) return
        val isKnown = peers.isKnown(domain)
        if (!isWithinLimits && !isKnown || loadsOfDomain.tryAcquire(domain) != null) return metric.count(LoadCause.SIGNATURE, null)
        val loader = if (isKnown) friends else strangers
        scope.launch {
            try {
                onLoad(domain, loader.load(domain).also { metric.count(LoadCause.SIGNATURE, it) })
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                log.write { error("The result of a loaded document wasn't stored", e) }
            }
        }
    }

    /**
     * Loads the document of a domain that an own user wants to contact. Returns `null` when the administrator doesn't allow
     * the domain, or when the users of this instance reached their limit of 30 loads in 1 minute.
     */
    suspend fun loadForUser(domain: FederationDomain): DocumentLoad? {
        if (!peers.isAllowed(domain)) return null
        val load = if (loadsOfUsers.tryAcquire(Unit) == null) ownUsers.load(domain) else null
        metric.count(LoadCause.OWN, load)
        return load
    }

    override fun close() {
        scope.cancel()
        for (loader in listOf(strangers, friends, ownUsers)) if (loader is AutoCloseable) loader.close()
    }

    internal companion object {
        /** Much longer than the time to send an answer without a message. */
        val LOAD_DELAY = 100.milliseconds
        private const val LOADS_OF_SOURCE = 5
        private const val LOADS_IN_TOTAL = 30
        private const val LOADS_OF_USERS = 30
    }
}
