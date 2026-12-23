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
 * above [MAX_WIDTH], noise could hide a leak. The test then measures again and fails after three tries. So a green test
 * excludes a difference above about 33 microseconds on each machine. One check has 280 on a laptop. On a quiet laptop, the
 * width is 4 to 9 microseconds. [findsAGuardThatSkipsTheCheck] proves on each run that the statistics find a missing check.
 *
 * The task `timingTest` runs it alone, because other tests in the same process make the interval wider.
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

    /** Returns the difference to the known domain for each other domain. */
    private fun measure(guard: CallGuard, withLoad: Boolean, rounds: Int = ROUNDS): Map<FederationDomain, Shift> {
        repeat(TRIES) {
            val shifts = measureOnce(guard, withLoad, rounds)
            println("Guard: ${guard.javaClass.simpleName}, with load: $withLoad, loads of documents: ${loads.get()}, $shifts")
            if (shifts.values.all { it.width <= MAX_WIDTH }) return shifts
        }
        error("This machine is too busy to measure a difference of $MAX_WIDTH microseconds.")
    }

    private fun measureOnce(guard: CallGuard, withLoad: Boolean, rounds: Int): Map<FederationDomain, Shift> {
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
                    val checks = LongArray(rounds)
                    val times = domains.associateWith { LongArray(rounds) }
                    repeat(rounds) { round ->
                        // Seven rounds have at most 28 failures and 7 unknown names, below each limit.
                        if (round % 7 == 0) clock.advance(1.minutes)
                        for (domain in domains.shuffled(order)) times.getValue(domain)[round] = send(channel, nameInRound(domain, round), answers)
                        val start = System.nanoTime()
                        forged.isSignedBy(key, "/$CAPABILITIES", message)
                        checks[round] = System.nanoTime() - start
                    }
                    assertEquals(1, answers.size, answers.toString())
                    assertTrue(answers.single().startsWith("UNAUTHENTICATED null ["), answers.toString())
                    val limit = checks.sorted()[rounds / 2] / 100_000.0
                    (domains - known).associateWith { shift(times.getValue(it), times.getValue(known), limit) }
                } finally {
                    load?.close()
                }
            }
        }
    }

    private fun shift(times: LongArray, reference: LongArray, limit: Double): Shift {
        val rounds = times.size
        val sorted = times.indices.map { (times[it] - reference[it]) / 1_000.0 }.sorted()
        // The number of values below the median has a binomial distribution. 3.9 is the normal quantile for 99.99%.
        val distance = (3.9 * sqrt(rounds.toDouble()) / 2).toInt() + 1
        return Shift(sorted[rounds / 2 - distance], sorted[rounds / 2], sorted[rounds / 2 + distance], limit)
    }

    /** Strangers who fill all places for incomplete requests, and send forged requests at the same time. */
    private inner class Load(port: Int) : AutoCloseable {
        private val isRunning = AtomicBoolean(true)
        private val threads = List(3) { index ->
            thread(isDaemon = true, name = "load-$index") {
                withPlainChannel(port) { channel ->
                    val waiting = ArrayDeque<RawListener>()
                    val answers = mutableSetOf<String>()
                    while (isRunning.get()) {
                        waiting.removeAll { it.answer.isDone }
                        while (waiting.size < 10) {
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
        val shifts = measure(guard(), withLoad)
        // In the run without other callers, each unknown name has its load.
        if (!withLoad) assertTrue(loads.get() >= ROUNDS, "${loads.get()} loads")
        for ((domain, shift) in shifts) assertTrue(!shift.isVisible, "$domain: $shift")
    }

    @Test
    fun isEqualOnAnIdleServer() = assertEqual(withLoad = false)

    @Test
    fun isEqualOnAFullServer() = assertEqual(withLoad = true)

    @Test
    fun findsAGuardThatSkipsTheCheck() {
        for (withLoad in listOf(false, true)) {
            val shifts = measure(LeakyGuard(guard()), withLoad, rounds = 1_000)
            for (domain in listOf(unknown, changed)) assertTrue(shifts.getValue(domain).isVisible, "$domain: $shifts")
        }
    }

    private companion object {
        /** With four domains, one measurement has 10,000 calls. */
        const val ROUNDS = 2_500
        const val WARM_UP = 4_000
        const val MAX_WIDTH = 30.0
        const val TRIES = 3
        val random = SecureRandom()
    }
}
