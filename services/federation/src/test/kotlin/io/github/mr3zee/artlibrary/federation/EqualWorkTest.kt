package io.github.mr3zee.artlibrary.federation

import ch.qos.logback.classic.Level
import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import io.github.mr3zee.artlibrary.common.federation.FederationError
import io.github.mr3zee.artlibrary.friends.v1.SetAccountFederationRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import org.slf4j.LoggerFactory
import kotlin.math.abs
import kotlin.math.sqrt
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.nanoseconds
import kotlin.time.DurationUnit
import kotlin.time.measureTime
import kotlin.uuid.Uuid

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

        compare(times)
    }

    // Requests from other instances.

    /** Each recipient has another state for `eve@evil.example`. No answer may tell which one, or that the user exists. */
    private suspend fun TestFederation.recipients(eve: Stranger, sender: String): List<String> {
        val names = listOf("waiting", "declining", "confirming", "friend", "blocking", "disabled", "full")
        val people = names.associateWith { person(it) }
        settings.setAccountFederation(SetAccountFederationRequest { accountId = people.getValue("disabled").owner.id; enabled = false })
        execute(
            """
            INSERT INTO friendship (id, friendship_id, account_id, friend_user_name, friend_domain, display_name, state, is_own_request, is_canceled, started_at, expires_at)
            SELECT gen_random_uuid(), gen_random_uuid(), '${people.getValue("full").owner.id}', 'x' || n, 'full.example', 'x', 'RECEIVED', false, false,
                '${clock.now()}', '${clock.now()}'::timestamptz + interval '30 days' FROM generate_series(1, 100) n
            """,
        )
        prepare(eve, sender)
        return listOf("unknown") + names
    }

    private suspend fun TestFederation.prepare(eve: Stranger, sender: String) {
        for (name in listOf("declining", "confirming", "friend")) assertNull(eve.request(name, from = sender))
        contact.messages.handleInbox()
        fun person(name: String) = Person(this, library.owner(name))
        person("declining").declineFrom(sender)
        for (name in listOf("confirming", "friend")) person(name).acceptFrom(sender)
        execute("UPDATE friendship SET state = 'ACTIVE', expires_at = NULL WHERE friend_user_name = '$sender' AND account_id = '${library.owner("friend").id}'")
        execute("DELETE FROM outbox")
        person("blocking").block("$sender@${eve.domain}")
    }

    @Test
    fun runsTheSameStatementsForOtherInstances() = federationTest(domain = "b.example") {
        val eve = Stranger(this, "evil.example").introduce()
        val names = recipients(eve, "eve")
        for (proof in listOf(null, ByteArray(32))) {
            val requests = names.associateWith { name ->
                statementsOf {
                    assertNull(eve.request(name, proof = proof))
                    contact.messages.handleInbox()
                }
            }
            val expected = requests.getValue("unknown")
            assertTrue(expected.count { it.startsWith("INSERT INTO") } >= 4 && expected.size > 15, expected.joinToString("\n"))
            for ((name, statements) in requests) assertEquals(expected, statements, name)
        }
        // The user accepted, and the other instance doesn't know it. An unknown ID and another key show nothing.
        val accepted = select("SELECT friendship_id, account_id FROM friendship WHERE state = 'RECEIVED' AND friend_user_name = 'eve'") {
            Uuid.parse(it.getString(1)) to it.getString(2)
        }.associate { (id, account) -> library.userName(account) to id }
        assertTrue("waiting" in accepted && "confirming" in accepted)
        val other = Stranger(this, "evil.example")
        for (caller in listOf(eve, other)) {
            for (call in listOf<suspend (String, Uuid) -> FederationError?>({ name, id -> caller.confirm(name, id) }, { name, id -> caller.end(name, id) })) {
                val answers = mutableMapOf<String, FederationError?>()
                val statements = (accepted.keys + "unknown" + "declining").associateWith { name ->
                    statementsOf { answers[name] = call(name, accepted[name] ?: Uuid.random()) }
                }
                assertEquals(1, answers.values.toSet().size, "$answers")
                for ((name, list) in statements) assertEquals(statements.getValue("unknown"), list, name)
                execute("DELETE FROM inbox")
            }
        }
    }

    /**
     * The same comparison as in [takesTheSameTime]. A confirmation with an unknown ID first handles the waiting request, so its time has
     * the complete work for the recipient. The control does this work without a request.
     */
    @Test
    fun takesTheSameTimeForOtherInstances() = federationTest(domain = "b.example") {
        val eve = Stranger(this, "s0.evil0.example").introduce()
        val names = recipients(eve, "eve") - setOf("disabled", "full")
        val random = Random(46)
        val times = (names + CONTROL).associateWith { mutableListOf<Duration>() }
        repeat(WARM_UP + ROUNDS) { round ->
            // One owner can send 60 requests in 1 hour.
            clock.advance(1.hours)
            execute("DELETE FROM friendship WHERE friend_user_name LIKE 'sender%'")
            val sender = "sender$round"
            prepare(eve, sender)
            for (name in (names + CONTROL).shuffled(random)) {
                val recipient = if (name == CONTROL) "unknown" else name
                val time = measureTime {
                    if (name != CONTROL) assertNull(eve.request(recipient, from = sender))
                    assertEquals(FederationError.NO_REQUEST, eve.confirm(recipient, Uuid.random(), from = sender))
                }
                if (round >= WARM_UP) times.getValue(name) += time
            }
        }
        compare(times)
    }

    /** Fails when the time of a name differs from the time of "unknown", or when the control doesn't differ. */
    private fun compare(times: Map<String, List<Duration>>) {
        val base = times.getValue("unknown")
        println("Request to an unknown user: ${base.median()}")
        for (name in times.keys - "unknown") {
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
