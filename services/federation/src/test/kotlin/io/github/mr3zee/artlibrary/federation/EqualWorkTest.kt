package io.github.mr3zee.artlibrary.federation

import ch.qos.logback.classic.Level
import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import org.slf4j.LoggerFactory
import kotlin.math.abs
import kotlin.math.sqrt
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Duration
import kotlin.time.Duration.Companion.nanoseconds
import kotlin.time.DurationUnit
import kotlin.time.measureTime

/** P-046: the time of an answer tells nothing about the recipient, because the work is the same for each one. */
class EqualWorkTest {
    /** Collects the SQL statements of [action], without their values. */
    private suspend fun statementsOf(action: suspend () -> Unit): List<String> {
        val logger = LoggerFactory.getLogger("Exposed") as Logger
        val appender = ListAppender<ILoggingEvent>().apply { start() }
        val level = logger.level
        logger.level = Level.DEBUG
        logger.isAdditive = false
        logger.addAppender(appender)
        try {
            action()
        } finally {
            logger.detachAppender(appender)
            logger.isAdditive = true
            logger.level = level
        }
        return appender.list.map { it.formattedMessage.replace(VALUE, "?") }
    }

    @Test
    fun runsTheSameStatements() = federationTest {
        val ann = person("ann")
        val (waiting, declining, blocking) = listOf("waiting", "declining", "blocking").map { person(it) }
        val full = person("full")
        repeat(100) { person("sender$it").send(full.name) }
        ann.send(declining.name)
        declining.declineFrom("ann")
        ann.cancelTo(declining.name)
        blocking.block("ann")

        val names = listOf("unknown", waiting.name, declining.name, blocking.name, full.name)
        for (code in listOf(null, "a".repeat(26))) {
            val sends = names.associateWith { statementsOf { ann.send(it, code) } }
            val expected = sends.getValue("unknown")
            // Two reads and one write for each side, at least. So the collection works.
            assertTrue(expected.count { it.startsWith("INSERT INTO friendship") } == 2 && expected.size > 10, expected.joinToString("\n"))
            for ((name, statements) in sends) assertEquals(expected, statements, name)
            assertEquals(1, names.map { name -> ann.cancelTo(name).let { statementsOf { ann.view() } } }.toSet().size)
        }

        names.forEach { ann.send(it) }
        val ids = ann.view().sentRequests.associate { it.address.userName to it.id }
        val cancels = names.associateWith { statementsOf { ann.cancel(ids.getValue(it)) } }
        for ((name, statements) in cancels) assertEquals(cancels.getValue("unknown"), statements, name)
    }

    /**
     * Each round has a new sender and measures one request to each recipient, in a random order. The test compares the pairs of
     * one round, so a slow moment of the machine changes both values.
     *
     * It fails when the sign of the differences isn't random: 4 standard deviations. For equal work, this happens in 1 of
     * 5,000 runs, also on a busy machine, because the order is random. The control shows that the test finds a real difference: a request
     * that the sender sent already ends after the checks of the sender.
     */
    @Test
    fun takesTheSameTime() = federationTest {
        val names = listOf("unknown", "waiting", "declining", "blocking")
        val people = names.drop(1).associateWith { person(it) }
        val random = Random(46)
        val times = (names + CONTROL).associateWith { mutableListOf<Duration>() }
        repeat(WARM_UP + ROUNDS) { round ->
            val sender = person("sender$round")
            sender.send("declining")
            people.getValue("declining").declineFrom(sender.name)
            sender.cancelTo("declining")
            people.getValue("blocking").block(sender.name)
            // The list of a recipient has at most 100 letters.
            for (name in names.shuffled(random)) {
                val time = measureTime { sender.send(name) }
                if (round >= WARM_UP) times.getValue(name) += time
            }
            val time = measureTime { sender.send("unknown") }
            if (round >= WARM_UP) times.getValue(CONTROL) += time
            people.getValue("waiting").declineFrom(sender.name)
        }

        val base = times.getValue("unknown")
        println("Request to an unknown user: ${base.median()}")
        for (name in names.drop(1) + CONTROL) {
            val differences = times.getValue(name).zip(base) { time, unknown -> time - unknown }
            val share = differences.median() / base.median()
            // Without a real difference, each sign has the probability 1/2.
            val deviations = (differences.count { it > Duration.ZERO } - ROUNDS / 2.0) / (sqrt(ROUNDS.toDouble()) / 2)
            val detectable = differences.sorted()[(ROUNDS * (0.5 + 2 / sqrt(ROUNDS.toDouble()))).toInt()] - differences.median()
            println("$name: the test finds a difference of $detectable in this run")
            println("$name: median difference ${differences.median()} (${(share * 100).toInt()}%), $deviations standard deviations")
            val isDifferent = abs(deviations) > 4
            if (name == CONTROL) assertTrue(isDifferent, "The control must be faster") else assertFalse(isDifferent, name)
        }
    }

    private fun List<Duration>.median(): Duration =
        map { it.toDouble(DurationUnit.NANOSECONDS) }.sorted()[size / 2].nanoseconds

    private companion object {
        const val WARM_UP = 40
        const val ROUNDS = 200
        const val CONTROL = "control"
        val VALUE = Regex("""'[^']*'|\bNULL\b(?=[,)])|\bTRUE\b|\bFALSE\b|-?\b\d+\b""")
    }
}
