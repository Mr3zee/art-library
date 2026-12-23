package io.github.mr3zee.artlibrary.common.federation

import io.grpc.CallOptions
import io.grpc.ManagedChannel
import io.grpc.Metadata
import io.opentelemetry.api.OpenTelemetry
import org.junit.jupiter.api.Tag
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread
import kotlin.math.sqrt
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.TimeSource

/**
 * The required test of "Request signing" in `docs/federation.md`: a stranger sends requests in the name of a known, an
 * unknown, a blocked, and a changed domain. The answers and their times must not show the difference.
 *
 * The statistics: each round sends one request for each domain in a random order. For each domain, the test takes the
 * difference to the known domain in the same round, and the confidence interval of its median (99.99%). The test fails when
 * the complete interval is more than 1% of one signature check away from zero. The order is random, so a slow machine makes
 * the interval wider, but it doesn't move it.
 *
 * The power: the test finds each difference that is larger than the width of the interval plus 1% of a check. With a width
 * above [MAX_WIDTH], noise could hide a leak. The test then adds rounds, and it fails when [MAX_TIME] isn't enough. So a green
 * test excludes a difference above about 35 microseconds on each machine. One check has 280 on a laptop and 550 on a runner of
 * GitHub. [findsAGuardThatSkipsTheCheck] proves on each run that the statistics find a missing check.
 *
 * The task `timingTest` runs it, because other tests in the same process make the interval wider. In CI, this task has its
 * own job, because other tasks at the same time have the same effect.
 *
 * The clock of the guard moves with the calls. So the limits for failures don't end the loads in a part of the test.
 */
@Tag("timing")
class GeneralAnswerTest {
    private val stranger = InstanceKey.generate()
    private val known = domain("aaaaaaa.example")
    private val unknown = domain("bbbbbbb.example")
    private val blocked = domain("ccccccc.example")
    private val changed = domain("ddddddd.example")

    // The JDK reads these two keys in different times. The guard must hide it.
    private val key = key(isSlow = true)
    private val fastKey = key(isSlow = false)
    private val message = ByteArray(200)

    private val peers = InMemoryPeers().apply {
        setKeys(known, key)
        setKnown(known, true)
        setKeys(blocked, fastKey)
        setAllowed(blocked, false)
        setKeys(changed, InstanceKey.generate().publicKey)
        setKnown(changed, true)
        repeat(1_000) { setKeys(domain("other$it.example"), key) }
    }

    private fun key(isSlow: Boolean): InstancePublicKey =
        generateSequence { InstanceKey.generate().publicKey }.first { it.isSlow == isSlow }

    private val clock = TestClock()
    private val loads = AtomicInteger()

    /** Each load has a result at once. A failed one doesn't change the keys. */
    private val scheduler = DocumentLoadScheduler(
        peers, clock,
        createLoader = {
            DocumentLoader {
                loads.incrementAndGet()
                DocumentLoad.Failed(DocumentLoad.Problem.STATUS)
            }
        },
        onLoad = { _, _ -> },
    )

    private fun guard() = FederationGuard(
        RECEIVER, { receiverKey }, peers, scheduler, SourceAddresses(emptyList()), sourceLimits = false,
        OpenTelemetry.noop(), clock,
    )

    /** The mistake that the test must find: no work for a domain without a key. */
    private inner class LeakyGuard(private val guard: CallGuard) : CallGuard {
        override fun check(call: IncomingCall): GuardDecision {
            val parameters = RequestSignature.parse(call.headers)?.parameters
            if (parameters != null && peers.key(parameters.domain, parameters.keyId) == null) return GuardInterceptor.generalRejection()
            return guard.check(call)
        }
    }

    /** All parts are public, only the signature is by another key. */
    private fun forgedHeaders(domain: FederationDomain): Metadata {
        val nonce = Base64.getEncoder().encodeToString(ByteArray(16).also(random::nextBytes))
        val parameters = SignatureParameters(clock.now().epochSecond, nonce, domain, (if (domain == blocked) fastKey else key).id)
        return RequestSignature.create(stranger, "/$CAPABILITIES", message, RECEIVER, parameters).toMetadata()
    }

    /** Each unknown name is new, so each of its requests causes a load. */
    private fun nameInRound(domain: FederationDomain, round: Int): FederationDomain =
        if (domain == unknown) domain("b%06d.example".format(round)) else domain

    private fun send(channel: ManagedChannel, domain: FederationDomain, answers: MutableSet<String>): Long {
        val headers = forgedHeaders(domain)
        val call = channel.newCall(bytesMethod(CAPABILITIES), CallOptions.DEFAULT)
        val listener = RawListener()
        val start = System.nanoTime()
        call.start(listener, headers)
        call.request(1)
        call.sendMessage(message)
        call.halfClose()
        val answer = listener.answer.get(20, TimeUnit.SECONDS)
        val time = System.nanoTime() - start
        val trailers = answer.trailers.keys().sorted().map { it to answer.trailers.get(Metadata.Key.of(it, Metadata.ASCII_STRING_MARSHALLER)) }
        answers += "${answer.status.code} ${answer.status.description} $trailers ${answer.messages.size}"
        return time
    }

    private class Shift(val low: Double, val median: Double, val high: Double, val limit: Double) {
        val width: Double get() = high - low
        val isVisible: Boolean get() = low > limit || high < -limit
        override fun toString() = "%.1f (%.1f to %.1f) microseconds, limit %.1f".format(median, low, high, limit)
    }

    /**
     * Returns the difference to the known domain for each other domain. It adds rounds until [isEnough], so a noisy machine
     * needs more rounds. It never decides with too few.
     */
    private fun measure(guard: CallGuard, withLoad: Boolean, isEnough: (Map<FederationDomain, Shift>) -> Boolean): Map<FederationDomain, Shift> {
        val unchecked = UncheckedLimits(1.hours, calls = 32)
        val domains = listOf(known, unknown, blocked, changed)
        val order = Random(3)
        TestInstance(callGuard = guard, unchecked = unchecked).use { instance ->
            return withPlainChannel(instance.port) { channel ->
                val load = if (withLoad) Load(instance.port) else null
                try {
                    val answers = mutableSetOf<String>()
                    repeat(WARM_UP) { send(channel, domains[it % domains.size], answers) }
                    val forged = checkNotNull(RequestSignature.parse(forgedHeaders(known)))
                    val checks = mutableListOf<Long>()
                    val differences = (domains - known).associateWith { mutableListOf<Long>() }
                    val end = TimeSource.Monotonic.markNow() + MAX_TIME
                    var shifts: Map<FederationDomain, Shift>
                    var isDone: Boolean
                    do {
                        repeat(BLOCK) {
                            val round = checks.size
                            // Seven rounds have at most 28 failures and 7 unknown names, below each limit.
                            if (round % 7 == 0) clock.advance(1.minutes)
                            val times = domains.shuffled(order).associateWith { send(channel, nameInRound(it, round), answers) }
                            for ((domain, list) in differences) list += times.getValue(domain) - times.getValue(known)
                            val start = System.nanoTime()
                            forged.isSignedBy(key, "/$CAPABILITIES", message)
                            checks += System.nanoTime() - start
                        }
                        assertEquals(1, answers.size, answers.toString())
                        assertTrue(answers.single().startsWith("UNAUTHENTICATED null ["), answers.toString())
                        val limit = checks.sorted()[checks.size / 2] / 100_000.0
                        shifts = differences.mapValues { shift(it.value, limit) }
                        isDone = isEnough(shifts)
                    } while (!isDone && end.hasNotPassedNow())
                    val result = "${guard.javaClass.simpleName}, with load: $withLoad, rounds: ${checks.size}, loads of documents: ${loads.get()}, $shifts"
                    println("Guard: $result")
                    assertTrue(isDone, "No result after $MAX_TIME. $result")
                    shifts
                } finally {
                    load?.close()
                }
            }
        }
    }

    private fun shift(differences: List<Long>, limit: Double): Shift {
        val rounds = differences.size
        val sorted = differences.map { it / 1_000.0 }.sorted()
        // The number of values below the median has a binomial distribution. 3.9 is the normal quantile for 99.99%.
        val distance = (3.9 * sqrt(rounds.toDouble()) / 2).toInt() + 1
        return Shift(sorted[rounds / 2 - distance], sorted[rounds / 2], sorted[rounds / 2 + distance], limit)
    }

    /**
     * Strangers who fill all places for incomplete requests, and send forged requests at the same time.
     *
     * A sender keeps about two processors busy: one for its own work, and one for the check in the guard. The senders leave two
     * for the measured requests. Three senders on two processors need about 10,000 rounds and not 2,500 to 4,000, because the
     * measured times then show the wait for a processor and not the work.
     */
    private inner class Load(port: Int) : AutoCloseable {
        private val isRunning = AtomicBoolean(true)
        private val senders = (Runtime.getRuntime().availableProcessors() / 2 - 1).coerceIn(1, 3)
        private val threads = List(senders) { index ->
            thread(isDaemon = true, name = "load-$index") {
                withPlainChannel(port) { channel ->
                    val waiting = ArrayDeque<RawListener>()
                    val answers = mutableSetOf<String>()
                    while (isRunning.get()) {
                        waiting.removeAll { it.answer.isDone }
                        while (waiting.size < 30 / senders) {
                            waiting += RawListener().also { listener ->
                                val call = channel.newCall(bytesMethod(CAPABILITIES), CallOptions.DEFAULT)
                                call.start(listener, Metadata())
                                call.sendMessage(message)
                            }
                        }
                        send(channel, listOf(known, unknown).random(), answers)
                    }
                }
            }
        }

        override fun close() {
            isRunning.set(false)
            threads.forEach { it.join(20_000) }
        }
    }

    private fun assertEqual(withLoad: Boolean) {
        var rounds = 0
        val shifts = measure(guard(), withLoad) { shifts ->
            rounds += BLOCK
            // Only the width decides about the end, not the difference. So more rounds don't make a false result more probable.
            rounds >= MIN_ROUNDS && shifts.values.all { it.width <= MAX_WIDTH }
        }
        // In the run without other callers, each unknown name has its load.
        if (!withLoad) assertTrue(loads.get() >= rounds, "${loads.get()} loads")
        for ((domain, shift) in shifts) assertTrue(!shift.isVisible, "$domain: $shift")
    }

    @Test
    fun isEqualOnAnIdleServer() = assertEqual(withLoad = false)

    @Test
    fun isEqualOnAFullServer() = assertEqual(withLoad = true)

    /** The width doesn't matter here: an interval that is completely beside zero already shows the leak. */
    @Test
    fun findsAGuardThatSkipsTheCheck() {
        for (withLoad in listOf(false, true)) {
            measure(LeakyGuard(guard()), withLoad) { shifts -> listOf(unknown, changed).all { shifts.getValue(it).isVisible } }
        }
    }

    private companion object {
        const val BLOCK = 500

        /** With four domains, one measurement has at least 10,000 calls. */
        const val MIN_ROUNDS = 2_500
        const val WARM_UP = 4_000
        const val MAX_WIDTH = 30.0

        /** A machine that needs more time can't measure the difference, and the test fails. */
        val MAX_TIME = 5.minutes
        val random = SecureRandom()
    }
}
