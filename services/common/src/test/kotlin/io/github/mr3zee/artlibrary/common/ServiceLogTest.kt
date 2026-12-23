package io.github.mr3zee.artlibrary.common

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.slf4j.LoggerFactory
import java.sql.DriverManager
import java.sql.SQLException
import java.util.logging.Level
import java.util.logging.Logger
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TestTimeSource

private const val SECRET = "canary"

class ServiceLogTest {
    private val log = LoggerFactory.getLogger(ServiceLogTest::class.java)

    private class Safe(message: String) : Exception(message), SafeMessage

    @AfterTest
    fun reset() = startTelemetry("test", Environment(emptyMap())).close()

    /** Returns the console and the exported log. */
    private fun record(vararg settings: Pair<String, String>, block: () -> Unit): Pair<String, String> =
        TelemetryRecorder("test", *settings).use {
            block()
            it.console.joinToString("\n") to it.exported("logs")
        }

    @Test
    fun jsonHasTheFixedFields() {
        val (console) = record("LOG_FORMAT" to "json") { log.error("Two\nlines", IllegalStateException(SECRET)) }
        val line = Json.parseToJsonElement(console.trim()).jsonObject
        assertEquals(setOf("time", "level", "service", "logger", "message", "error_class", "stack_trace"), line.keys)
        assertEquals("Two lines", line.getValue("message").jsonPrimitive.content)
        assertEquals("java.lang.IllegalStateException", line.getValue("error_class").jsonPrimitive.content)
        assertFalse(SECRET in console, console)
    }

    @Test
    fun exceptionShowsOnlyMessagesThatAreSafe() {
        val (console, export) = record { log.error("Failed", IllegalStateException(SECRET, Safe("no answer"))) }
        for (text in listOf(console, export)) {
            assertFalse(SECRET in text, text)
            assertContains(text, "Caused by: ${Safe::class.java.name}: no answer")
        }
    }

    @Test
    fun databaseErrorShowsStateAndConstraint() {
        val database = TestPostgres.createDatabase()
        val error = DriverManager.getConnection(database.jdbcUrl, database.user, database.password).use { connection ->
            val statement = connection.createStatement()
            statement.execute("CREATE TABLE account (user_name text CONSTRAINT one_name UNIQUE)")
            statement.execute("INSERT INTO account VALUES ('$SECRET')")
            assertFailsWith<SQLException> { statement.execute("INSERT INTO account VALUES ('$SECRET')") }
        }
        assertContains(error.message.orEmpty(), SECRET)
        assertEquals("org.postgresql.util.PSQLException: SQL state 23505, constraint one_name", error.logText())
        val refused = assertFailsWith<SQLException> { DriverManager.getConnection("jdbc:postgresql://127.0.0.1:1/x", "a", "b") }
        assertContains(refused.logText(), "refused")
    }

    @Test
    fun messageOfUnknownLibraryIsHidden() {
        val (console, export) = record {
            LoggerFactory.getLogger("Exposed").warn("INSERT INTO account VALUES ('$SECRET')")
            // grpc-java and the driver of Postgres use this API.
            Logger.getLogger("io.grpc.Test").log(Level.WARNING, SECRET, IllegalStateException(SECRET))
        }
        for (text in listOf(console, export)) {
            assertFalse(SECRET in text, text)
            assertEquals(2, Regex("A library reports a problem").findAll(text).count(), text)
        }
        assertContains(export, "io.grpc.Test")
    }

    @Test
    fun ownMessageLosesSecrets() {
        val secrets = listOf(
            "3b1c1e5e-0000-4000-8000-00000000f41e", "ab".repeat(32), "0123456789abcdef".repeat(2), "9780140328721", "978-0-14-032872-1",
            "978 0 14 032872 1", "0140328726", "0-14-032872-6", "0 14 032872 6", "080442957X", "ann.lee+x@mail.example.org",
            "AAECAwQFBgcICQoLDA0ODw", "aB3_".repeat(10) + "x-Y",
        )
        val (console) = record { for (secret in secrets) log.info("before $secret after") }
        assertEquals(List(secrets.size) { "before ... after" }, console.trim().lines().map { it.substringAfter(" - ") })
    }

    @Test
    fun ownMessageKeepsNumbersAndNames() {
        val texts = listOf(
            "at 2026-12-23 04:16:13", "1234567890 bytes", "0.0.0.0:8480", "key abcdefghijklmnopqrstuvwxy2", "SQLTransientConnectionException",
            "constraint one_display_name_per_account_and_shelf",
        )
        val (console) = record { texts.forEach(log::info) }
        assertEquals(texts, console.trim().lines().map { it.substringAfter(" - ") })
    }

    @Test
    fun debugLevelShowsEverythingOnTheConsoleOnly() {
        val (console, export) = record("LOG_LEVEL" to "debug") {
            log.debug("The key is $SECRET")
            log.error("Failed", IllegalStateException(SECRET))
        }
        assertContains(console, "The key is $SECRET")
        assertContains(console, "IllegalStateException: $SECRET")
        assertContains(export, "Failed")
        assertFalse(SECRET in export, export)
    }

    @Test
    fun uncaughtExceptionHasNoMessage() {
        val (console) = record { Thread { throw IllegalStateException(SECRET) }.apply { start() }.join() }
        assertContains(console, "ended with an exception")
        assertFalse(SECRET in console, console)
    }

    @Test
    fun entryHasALimit() {
        fun deep(depth: Int): Nothing = if (depth == 0) throw IllegalStateException() else deep(depth - 1)
        var error: Throwable = assertFailsWith<IllegalStateException> { deep(5_000) }
        repeat(50) { error = IllegalStateException(error) }
        val (console) = record { log.error("x".repeat(1_000_000), error) }
        assertTrue(console.length < 20_000, "${console.length}")
    }

    /** Writes each entry 12 times, and returns the number of the lines with [text]. */
    private fun countAfterRepetition(text: String, repeated: () -> Unit, other: () -> Unit): Int {
        val (console, export) = record {
            repeat(12) { repeated() }
            other()
        }
        assertEquals(1, Regex(text).findAll(export).count())
        return console.lines().count { text in it }
    }

    @Test
    fun repeatedErrorIsLimited() {
        val (console) = record {
            repeat(100) { log.warn("Same") }
            repeat(100) { log.info("Info") }
        }
        assertEquals(10, console.lines().count { " - Same" in it })
        assertEquals(100, console.lines().count { " - Info" in it })
    }

    @Test
    fun limitShowsAnotherSqlState() {
        // One place in the code, so only the state is different.
        fun fail(state: String) = log.error("The call failed", IllegalStateException(SQLException("text", state)))
        val (console) = record { for (state in List(12) { "23505" } + "53100") fail(state) }
        assertEquals(10, Regex("SQL state 23505").findAll(console).count())
        assertContains(console, "SQL state 53100")
    }

    @Test
    fun limitShowsAnotherLevelAndAnotherPlace() {
        assertEquals(1, countAfterRepetition("ERROR", { log.warn("Level") }, { log.error("Level") }))
        assertEquals(
            1,
            countAfterRepetition("secondPlace", { log.warn("Place", IllegalArgumentException()) }, { log.warn("Place", secondPlace()) }),
        )
    }

    private fun secondPlace() = IllegalArgumentException()

    @Test
    fun limitShowsAnotherHiddenMessage() {
        val library = LoggerFactory.getLogger("io.ktor.test")
        val (console) = record {
            repeat(12) { library.warn("one $SECRET") }
            library.warn("two $SECRET")
        }
        assertEquals(11, Regex("A library reports a problem").findAll(console).count())
    }

    @Test
    fun hiddenMessagesWithAPathHaveALimit() {
        val library = LoggerFactory.getLogger("io.ktor.path")
        val (console) = record { repeat(5_000) { library.warn("GET /items/$it") } }
        val count = Regex("A library reports a problem").findAll(console).count()
        assertTrue(count in 1..700, "$count")
    }

    @Test
    fun changingTimesAreRepetitions() {
        val (console) = record { repeat(50) { log.warn("No connection after 50${it}ms (active=$it)") } }
        assertEquals(10, console.lines().count { "No connection" in it })
    }

    @Test
    fun summaryHasTheNumberOfSuppressedEntries() {
        val (console, export) = record {
            repeat(25) { log.warn("Suppressed often", IllegalStateException(SECRET)) }
            ServiceLog.writeSummaries(all = true)
            ServiceLog.writeSummaries(all = true)
        }
        for (text in listOf(console, export)) {
            assertEquals(1, Regex("15 more entries like this were suppressed: Suppressed often").findAll(text).count(), text)
            assertFalse(SECRET in text, text)
        }
    }

    @Test
    fun limitReportsEachMinuteOnce() {
        val time = TestTimeSource()
        val limit = RepetitionLimit<String>(time)
        repeat(10) { assertTrue(limit.tryAcquire("a", "entry")) }
        repeat(5) { assertFalse(limit.tryAcquire("a", "entry")) }
        assertTrue(limit.tryAcquire("b", "other"))
        assertEquals(emptyList(), limit.takeSkipped())
        time += 61.seconds
        assertEquals(listOf("entry" to 5), limit.takeSkipped())
        assertEquals(emptyList(), limit.takeSkipped())
        assertTrue(limit.tryAcquire("a", "entry"))
    }

    @Test
    fun forgottenEntryKeepsItsSummary() {
        val limit = RepetitionLimit<String>(TestTimeSource())
        repeat(11) { limit.tryAcquire("a", "entry") }
        repeat(1_000) { limit.tryAcquire("$it", "other") }
        assertEquals(listOf("entry" to 1), limit.takeSkipped())
    }
}
