package io.github.mr3zee.artlibrary.federation

import ch.qos.logback.classic.Level
import ch.qos.logback.classic.Logger
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.core.read.ListAppender
import io.github.mr3zee.artlibrary.common.federation.FederationError
import io.github.mr3zee.artlibrary.domain.FriendAddress
import io.github.mr3zee.artlibrary.domain.valueOrNull
import io.github.mr3zee.artlibrary.federation.friends.InviteCodes
import io.github.mr3zee.artlibrary.federation.friends.nobody
import io.github.mr3zee.artlibrary.federation.v1.ReadSharedLibraryResponse
import io.github.mr3zee.artlibrary.federation.v1.Wing
import io.github.mr3zee.artlibrary.friends.v1.LetterKind
import io.github.mr3zee.artlibrary.friends.v1.SetAccountFederationRequest
import io.github.mr3zee.artlibrary.friends.v1.invoke
import kotlin.math.abs
import kotlin.math.sqrt
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.nanoseconds
import kotlin.time.DurationUnit
import kotlin.time.measureTime
import kotlin.uuid.Uuid
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.launch
import kotlinx.io.bytestring.ByteString
import org.junit.jupiter.api.Tag
import org.slf4j.LoggerFactory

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
        person("off").owner.isOff = true

        addDeleted()

        val names = listOf("unknown", waiting.name, declining.name, blocking.name, full.name, "off", DELETED)
        for (code in listOf(null, "a".repeat(26))) {
            val sends = names.associateWith { statementsOf { ann.send(it, code) } }
            val expected = sends.getValue("unknown")
            // Two reads and one write for each side, at least. So the collection works.
            assertTrue(expected.count { it.startsWith("INSERT INTO friendship") } == 2 && expected.size > 10, expected.joinToString("\n"))
            for ((name, statements) in sends) assertEquals(expected, statements, name)
            assertEquals(1, names.map { name -> ann.cancelTo(name).let { statementsOf { ann.view() } } }.toSet().size)
        }

        // One user can send 20 requests in 24 hours.
        clock.advance(25.hours)
        names.forEach { ann.send(it) }
        val ids = ann.view().sentRequests.associate { it.address.userName to it.id }
        val cancels = names.associateWith { statementsOf { ann.cancel(ids.getValue(it)) } }
        for ((name, statements) in cancels) assertEquals(cancels.getValue("unknown"), statements, name)

        clock.advance(25.hours)
        names.forEach { ann.send(it) }
        assertSameForAll(names) { ann.block(it) }
    }

    /**
     * Makes the work for the accounts of [names] longer: the lookup of the name and each change of a row of `friendship` take [SLOW_STEP]
     * more. The unknown name has no account, so its work stays short. A deleted account has only the slow lookup. For [CONTROL], a change takes
     * longer than [EQUAL_TIME], so its answer must be later.
     *
     * Without this, the difference between two recipients is about 0.1 ms, because PostgreSQL inserts a row for one and changes a row for
     * the other one. That is as small as the noise of [ROUNDS] rounds, so the test would find a leak only sometimes.
     */
    private fun TestFederation.slowDown(names: Collection<String>) {
        val accounts = names - "unknown"
        library.duringLookup = { if (it in accounts) delay(SLOW_STEP) }
        execute("CREATE TABLE slow_account (account_id uuid PRIMARY KEY, seconds float8 NOT NULL)")
        for (name in accounts - DELETED) {
            val time = if (name == CONTROL) EQUAL_TIME + CONTROL_EXTRA else SLOW_STEP
            execute("INSERT INTO slow_account VALUES ('${library.owner(name).id}', ${time.toDouble(DurationUnit.SECONDS)})")
        }
        execute(
            """
            CREATE FUNCTION slow_row() RETURNS trigger LANGUAGE plpgsql AS ${'$'}${'$'}
            BEGIN
                PERFORM pg_sleep(seconds) FROM slow_account WHERE account_id = NEW.account_id;
                RETURN NEW;
            END ${'$'}${'$'}
            """,
        )
        execute("CREATE TRIGGER slow_row BEFORE INSERT OR UPDATE ON friendship FOR EACH ROW EXECUTE FUNCTION slow_row()")
    }

    /** The name stays reserved in `library`, which answers for it as for an unknown name. */
    private suspend fun TestFederation.addDeleted() {
        library.delete(person(DELETED).owner)
        server.deletions.run()
        assertTrue(library.deletions.isEmpty())
    }

    /**
     * Each round has a new sender and measures one request to each recipient and its end, in a random order. The end is a cancel or, in each
     * second round, a block of the recipient. A leak of one of the two changes the sign in half of the rounds, which is enough for [compare]. The
     * test compares the pairs of one round, so a slow moment of the machine changes both values.
     *
     * It fails when the sign of the differences isn't random: 4 standard deviations. For equal times, this happens for 1 of 16,000
     * comparisons, also on a busy machine, because the order is random. [slowDown] makes a leak large enough to find, and the control shows
     * that the test finds it.
     */
    @Test
    @Tag("timing")
    fun takesTheSameTime() = federationTest(equalTime = EQUAL_TIME) {
        val names = listOf("unknown", "waiting", "declining", "blocking", "off", DELETED, CONTROL)
        val people = (names - "unknown" - DELETED).associateWith { person(it) }
        people.getValue("off").owner.isOff = true
        addDeleted()
        slowDown(names)
        val random = Random(46)
        val (sends, ends) = List(2) { names.associateWith { mutableListOf<Duration>() } }
        repeat(WARM_UP + ROUNDS) { round ->
            val sender = person("sender$round")
            sender.send("declining")
            people.getValue("declining").declineFrom(sender.name)
            sender.cancelTo("declining")
            people.getValue("blocking").block(sender.name)
            for (name in names.shuffled(random)) {
                val time = measureTime { sender.send(name) }
                if (round >= WARM_UP) sends.getValue(name) += time
            }
            // The list of a recipient has at most 100 letters, and the cancel removes the letter.
            val ids = sender.view().sentRequests.associate { it.address.userName to it.id }
            for (name in names.shuffled(random)) {
                val time = measureTime { if (round % 2 == 0) sender.cancel(ids.getValue(name)) else sender.block(name) }
                if (round >= WARM_UP) ends.getValue(name) += time
            }
        }
        compare(sends)
        compare(ends)
    }

    // Requests from other instances.

    /** Each recipient has another state for `eve@evil.example`. No answer may tell which one, or that the user exists. */
    private suspend fun TestFederation.recipients(eve: Stranger, sender: String): List<String> {
        val names = listOf("waiting", "declining", "confirming", "friend", "blocking", "disabled", "off", "full")
        val people = names.associateWith { person(it) }
        settings.setAccountFederation(SetAccountFederationRequest { accountId = people.getValue("disabled").owner.id; enabled = false })
        people.getValue("off").owner.isOff = true
        execute(
            """
            INSERT INTO friendship (id, friendship_id, account_id, friend_user_name, friend_domain, display_name, state, is_own_request, is_canceled, started_at, expires_at)
            SELECT gen_random_uuid(), gen_random_uuid(), '${people.getValue("full").owner.id}', 'x' || n, 'full.example', 'x', 'RECEIVED', false, false,
                '${clock.now()}', '${clock.now()}'::timestamptz + interval '30 days' FROM generate_series(1, 100) n
            """,
        )
        addDeleted()
        prepare(eve, sender)
        return listOf("unknown", DELETED) + names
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
        val ids = names.associateWith { Uuid.random() }
        for (proof in listOf(null, ByteArray(32))) {
            val requests = names.associateWith { name ->
                statementsOf {
                    assertNull(eve.request(name, ids.getValue(name).takeIf { proof != null } ?: Uuid.random(), proof = proof))
                    contact.messages.handleInbox()
                }
            }
            val expected = requests.getValue("unknown")
            assertTrue(expected.count { it.startsWith("INSERT INTO") } >= 4 && expected.size > 15, expected.joinToString("\n"))
            for ((name, statements) in requests) assertEquals(expected, statements, name)
        }
        assertSameForAll(names) { assertEquals(FederationError.NOT_FRIENDS, eve.read(ids.getValue(it))) }
        assertSameForAll(names) { assertEquals("NOT_FRIENDS", eve.outcome(eve.library(ids.getValue(it)))) }
        for (wing in listOf(Wing.VIDEO, Wing.GAMES, Wing.UNRECOGNIZED(9))) {
            assertSameForAll(names) { assertEquals("NOT_FRIENDS", eve.outcome(eve.library(ids.getValue(it), wing = wing, features = listOf("wing-video", "wing-games")))) }
        }
        // A later page, with a wrong token and with a token of another friendship.
        library.maxItemsOfPart = 1
        val ally = person("ally").also { person -> person.owner.setBooks { List(2) { FakeBook() } } }
        val allyId = eve.befriend(ally)
        val start = eve.library(allyId).toList().first().part as ReadSharedLibraryResponse.Part.Start
        for (token in listOf(ByteString(1), start.value.nextPageToken)) {
            assertSameForAll(names) { assertEquals("NOT_FRIENDS", eve.outcome(eve.library(ids.getValue(it), token = token))) }
        }
        assertSameForAll(names) { assertEquals("NOT_FRIENDS", eve.outcome(eve.cover(ids.getValue(it), "item"))) }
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
        // The end of the request, and then a second one with an ID that nothing has any more.
        repeat(2) {
            assertSameForAll(names) {
                assertNull(eve.end(it, ids.getValue(it)))
                contact.messages.handleInbox()
            }
        }
    }

    private suspend fun assertSameForAll(names: List<String>, call: suspend (String) -> Unit) {
        val statements = names.associateWith { statementsOf { call(it) } }
        assertTrue(statements.getValue("unknown").isNotEmpty())
        for ((name, list) in statements) assertEquals(statements.getValue("unknown"), list, name)
    }

    /**
     * The same comparison as in [takesTheSameTime], for a request, a read with its ID, and its end. The next call handles the waiting
     * message, so its time has the complete work for the recipient. For a read, the control is a read that a friendship allows.
     */
    @Test
    @Tag("timing")
    fun takesTheSameTimeForOtherInstances() = federationTest(domain = "b.example", equalTime = EQUAL_TIME) {
        val eve = Stranger(this, "s0.evil0.example").introduce()
        val names = recipients(eve, "eve") - setOf("disabled", "full")
        val random = Random(46)
        val ally = person("ally")
        val allowed = Uuid.random()
        assertNull(eve.request("ally", allowed))
        contact.messages.handleInbox()
        ally.acceptFrom("eve")
        person(CONTROL)
        slowDown(names + CONTROL)
        // The first pages and the later ones have the same check.
        val wrongToken = ByteString(ByteArray(100))
        val (requests, reads, ends) = List(3) { (names + CONTROL).associateWith { mutableListOf<Duration>() } }
        repeat(WARM_UP + ROUNDS) { round ->
            // One owner can send 60 requests in 1 hour.
            clock.advance(1.hours)
            execute("DELETE FROM friendship WHERE friend_user_name LIKE 'sender%'")
            val sender = "sender$round"
            prepare(eve, sender)
            val ids = (names + CONTROL).associateWith { Uuid.random() }
            suspend fun measure(times: Map<String, MutableList<Duration>>, call: suspend (String) -> Unit) {
                for (name in (names + CONTROL).shuffled(random)) {
                    val time = measureTime { call(name) }
                    if (round >= WARM_UP) times.getValue(name) += time
                }
            }

            // A confirmation and a read with an unknown ID first handle the waiting messages of the sender.
            suspend fun handle(name: String) =
                if (round % 4 < 2) assertEquals(FederationError.NO_REQUEST, eve.confirm(name, Uuid.random(), from = sender))
                else assertEquals(FederationError.NOT_FRIENDS, eve.read(Uuid.random(), from = sender))
            measure(requests) {
                assertNull(eve.request(it, ids.getValue(it), from = sender))
                handle(it)
            }
            val token = wrongToken.takeIf { round % 2 == 0 }
            measure(reads) {
                if (it == CONTROL) assertNull(eve.read(allowed))
                else assertEquals("NOT_FRIENDS", eve.outcome(eve.library(ids.getValue(it), from = sender, token = token)))
            }
            measure(ends) {
                assertNull(eve.end(it, ids.getValue(it), from = sender))
                handle(it)
            }
        }
        compare(requests)
        compare(reads)
        compare(ends)
    }

    /**
     * Prepares a user for each reason why an invite link has no effect. Returns the code of each link. The user "none" never had one, and the
     * names "unknown" and [DELETED] have no account. The links of "off" and "blocking" are open.
     *
     * @param senders the addresses that "blocking" blocks
     */
    private suspend fun TestFederation.closedLinks(senders: List<String>): Map<String, String> = CLOSED_LINKS.associateWith { name ->
        if (name == "unknown" || name == "none" || name == DELETED) return@associateWith InviteCodes.create()
        val maker = Person(this, library.owner(name))
        maker.owner.isOff = false
        val invite = maker.createInvite()
        maker.owner.isOff = name == "off"
        if (name == "blocking") senders.forEach { maker.block(it) }
        when (name) {
            "revoked" -> maker.revoke(invite.inviteId)
            "used" -> execute("UPDATE friend_invite SET key = NULL, used_at = '${clock.now()}' WHERE id = '${invite.inviteId}'")
            "expired" -> execute("UPDATE friend_invite SET expires_at = '${clock.now()}' WHERE id = '${invite.inviteId}'")
        }
        invite.ticket.code
    }

    private suspend fun TestFederation.addLinkMakers() {
        for (name in CLOSED_LINKS - setOf("unknown", DELETED)) person(name)
        addDeleted()
    }

    private fun proof(name: String, code: String, id: Uuid, sender: String): ByteArray {
        val maker = FriendAddress(name, "b.example")
        return InviteCodes.proof(InviteCodes.key(maker, code), id, FriendAddress.parse(sender).valueOrNull()!!, maker)
    }

    /** A revoked link is the same as an unknown, a used, and an expired one (P-057). */
    @Test
    fun runsTheSameStatementsForEachClosedLink() = federationTest(domain = "b.example") {
        addLinkMakers()
        val codes = closedLinks(listOf("eve@evil.example", "ann"))
        val eve = Stranger(this, "evil.example").introduce()
        // The first message of an instance makes its record.
        assertNull(eve.request("unknown", Uuid.random(), from = "mallory"))
        contact.messages.handleInbox()
        assertSameForAll(CLOSED_LINKS) {
            val id = Uuid.random()
            assertNull(eve.request(it, id, proof = proof(it, codes.getValue(it), id, "eve@evil.example")))
            contact.messages.handleInbox()
        }
        for (name in CLOSED_LINKS - setOf("unknown", DELETED, "off", "blocking")) {
            assertEquals(LetterKind.FRIEND_REQUEST, Person(this, library.owner(name)).view().letters.single().kind, name)
        }
        // A sender on this instance.
        val ann = person("ann")
        assertSameForAll(CLOSED_LINKS) { ann.send(it, codes.getValue(it)) }
        val answers = ann.view().sentRequests.map { it.state to it.expiresAt }
        assertEquals(CLOSED_LINKS.size, answers.size)
        assertEquals(1, answers.toSet().size)
    }

    /** The sender is a user of this instance in each second round, and a user of another instance in the other ones. */
    @Test
    @Tag("timing")
    fun takesTheSameTimeForEachClosedLink() = federationTest(domain = "b.example", equalTime = EQUAL_TIME) {
        addLinkMakers()
        val eve = Stranger(this, "s0.evil0.example").introduce()
        // An instance without a friendship can send only a few messages in one day.
        val ally = person("ally")
        assertNull(eve.request("ally", Uuid.random()))
        contact.messages.handleInbox()
        ally.acceptFrom("eve")
        val random = Random(46)
        person(CONTROL)
        slowDown(CLOSED_LINKS + CONTROL)
        val times = (CLOSED_LINKS + CONTROL).associateWith { mutableListOf<Duration>() }
        repeat(WARM_UP + ROUNDS) { round ->
            clock.advance(1.hours)
            execute("DELETE FROM friendship WHERE friend_user_name LIKE 'sender%'")
            execute("DELETE FROM friend_invite")
            execute("DELETE FROM user_block")
            val sender = "sender$round"
            val own = person(sender)
            val codes = closedLinks(listOf("$sender@${eve.domain}", sender))
            for (name in times.keys.shuffled(random)) {
                val id = Uuid.random()
                val code = codes[name] ?: InviteCodes.create()
                val proof = proof(name, code, id, "$sender@${eve.domain}")
                val time = measureTime {
                    if (round % 2 == 0) own.send(name, code) else {
                        assertNull(eve.request(name, id, from = sender, proof = proof))
                        contact.messages.handleInbox()
                    }
                }
                if (round >= WARM_UP) times.getValue(name) += time
            }
        }
        compare(times)
    }

    // The fixed time. These tests have only a lower limit, so a slow machine can't make them fail. The time is LONG_TIME: on a busy machine, the
    // work alone can take longer than EQUAL_TIME, and then a test would pass without the rule.

    private suspend fun assertFixedTime(count: Int, what: String, call: suspend () -> Unit) {
        val time = measureTime { call() }
        assertTrue(time >= LONG_TIME * count, "$what: $time")
    }

    @Test
    fun eachActionTakesTheFixedTime() = federationTest(domain = "b.example", equalTime = LONG_TIME) {
        val ann = person("ann")
        person("waiting")
        val eve = Stranger(this, "evil.example").introduce()
        for (name in listOf("unknown", "waiting")) {
            assertFixedTime(1, "send") { ann.send(name) }
            val id = ann.view().sentRequests.single { it.address.userName == name }.id
            assertFixedTime(1, "cancel") { ann.cancel(id) }
            ann.send(name)
            assertFixedTime(1, "block") { ann.block(name) }
            val request = Uuid.random()
            assertFixedTime(1, "request") { eve.request(name, request) }
            assertFixedTime(1, "job") { contact.messages.handleInbox() }
            assertFixedTime(1, "confirm") { eve.confirm(name, request) }
            assertFixedTime(1, "end") { eve.end(name, request) }
        }
    }

    /** One time for all messages would be too short for many of them, and then the sum of the small differences is visible. */
    @Test
    fun eachWaitingMessageHasItsOwnTime() = federationTest(domain = "b.example", equalTime = LONG_TIME) {
        val names = listOf("unknown") + listOf("waiting", "third").map { person(it).name }
        val eve = Stranger(this, "evil.example").introduce()
        for (name in names) {
            repeat(4) { assertNull(eve.request(name)) }
            assertFixedTime(5, "confirm for $name") { eve.confirm(name, Uuid.random()) }
        }
        names.forEach { assertNull(eve.request(it)) }
        assertFixedTime(3, "read") { eve.read(Uuid.random()) }
    }

    /**
     * The job handles a message at any time. When the work is over, the message is gone, but the fixed time isn't over. A call at this moment must
     * not show that, also when another call handled the message and the other instance canceled it.
     */
    @Test
    fun aCallWaitsForTheFixedTimeOfTheJob() = federationTest(domain = "b.example", equalTime = LONG_TIME) {
        person("waiting")
        val eve = Stranger(this, "evil.example").introduce()
        for (name in listOf("unknown", "waiting")) for (isCanceled in listOf(false, true)) {
            assertNull(eve.request(name))
            coroutineScope {
                assertFixedTime(1, "$name, canceled: $isCanceled") {
                    val job = launch { contact.messages.handleInbox() }
                    while (select("SELECT count(*) FROM inbox") { it.getInt(1) }.single() > 0) delay(1.milliseconds)
                    if (isCanceled) job.cancel()
                    assertEquals(FederationError.NOT_FRIENDS, eve.read(Uuid.random()))
                }
            }
        }
    }

    /**
     * A patient attacker sends [EARLIER_REQUESTS] requests to one name. The rows are the worst case: the database also has one row in
     * `friendship` for each request to the unknown name, as before a cleanup.
     */
    @Test
    @Tag("timing")
    fun manyEarlierRequestsDoNotChangeTheTime() = federationTest(domain = "b.example", equalTime = EQUAL_TIME) {
        val eve = Stranger(this, "evil.example").introduce()
        val accounts = mapOf("unknown" to nobody("unknown").toString(), "waiting" to person("waiting").owner.id)
        for (id in accounts.values) {
            execute(
                "INSERT INTO seen_request SELECT '$id', 'evil.example', 'eve', gen_random_uuid(), '${clock.now()}' " +
                    "FROM generate_series(1, $EARLIER_REQUESTS)",
            )
        }
        execute(
            """
            INSERT INTO friendship (id, friendship_id, account_id, friend_user_name, friend_domain, state, is_own_request, is_canceled, started_at, ended_at)
            SELECT gen_random_uuid(), gen_random_uuid(), '${accounts["unknown"]}', 'eve', 'evil.example', 'ENDED', false, false,
                '${clock.now()}', '${clock.now()}'::timestamptz + interval '100 days' FROM generate_series(1, $EARLIER_REQUESTS)
            """,
        )
        // An instance without a friendship can send only a few messages in one day.
        val ally = person("ally")
        assertNull(eve.request("ally", Uuid.random()))
        contact.messages.handleInbox()
        ally.acceptFrom("eve")
        person(CONTROL)
        execute("ANALYZE")
        // Only the control: this test looks for work that grows with the rows. Here, PostgreSQL scans the table for each recipient, so the
        // work is near EQUAL_TIME on a slow machine.
        slowDown(listOf(CONTROL))
        val random = Random(46)
        val times = (accounts.keys + CONTROL).associateWith { mutableListOf<Duration>() }
        repeat(WARM_UP + ROUNDS) { round ->
            clock.advance(1.hours)
            for (name in times.keys.shuffled(random)) {
                val time = measureTime {
                    assertNull(eve.request(name))
                    assertEquals(FederationError.NO_REQUEST, eve.confirm(name, Uuid.random()))
                }
                if (round >= WARM_UP) times.getValue(name) += time
            }
        }
        compare(times)
    }

    /** Fails when the time of a name differs from the time of "unknown", or when the control doesn't differ. The report has all values. */
    private fun compare(times: Map<String, List<Duration>>) {
        val base = times.getValue("unknown")
        println("Request to an unknown user: ${base.median()}")
        val isDifferent = (times.keys - "unknown").associateWith { name ->
            val differences = times.getValue(name).zip(base) { time, unknown -> time - unknown }
            val share = differences.median() / base.median()
            // Without a real difference, each sign has the probability 1/2.
            val deviations = (differences.count { it > Duration.ZERO } - ROUNDS / 2.0) / (sqrt(ROUNDS.toDouble()) / 2)
            val detectable = differences.sorted()[(ROUNDS * (0.5 + 2 / sqrt(ROUNDS.toDouble()))).toInt()] - differences.median()
            println("$name: the test finds a difference of $detectable in this run")
            println("$name: median difference ${differences.median()} (${(share * 100).toInt()}%), $deviations standard deviations")
            abs(deviations) > 4
        }
        assertEquals(setOf(CONTROL), isDifferent.filterValues { it }.keys, "Only the control must have another time")
    }

    private fun List<Duration>.median(): Duration =
        map { it.toDouble(DurationUnit.NANOSECONDS) }.sorted()[size / 2].nanoseconds

    private companion object {
        const val WARM_UP = 40
        const val ROUNDS = 200
        const val CONTROL = "control"
        const val DELETED = "deleted"

        /** Much longer than the work for one message on a busy machine. */
        val LONG_TIME = 500.milliseconds

        /** Much longer than the noise. An end has a lookup and up to three calls of the trigger. Their sum must stay below [EQUAL_TIME]. */
        val SLOW_STEP = 4.milliseconds
        val CONTROL_EXTRA = 20.milliseconds
        val CLOSED_LINKS = listOf("unknown", DELETED, "none", "revoked", "used", "expired", "off", "blocking")
        const val EARLIER_REQUESTS = 40_000
        val VALUE = Regex("""'[^']*'|\bNULL\b(?=[,)])|\bTRUE\b|\bFALSE\b|-?\b\d+\b""")
    }
}
