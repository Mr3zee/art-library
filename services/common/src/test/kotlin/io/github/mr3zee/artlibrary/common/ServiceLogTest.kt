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
import kotlin.test.assertNotNull
import kotlin.test.assertNull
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
    fun ownMessageLosesIds() {
        val id = "3b1c1e5e-0000-4000-8000-00000000f41e"
        val (console) = record { log.warn("{} {} {} {}", id, "ab".repeat(32), "9780140328721", "978-0-14-032872-1 of 1234567890123456") }
        assertContains(console, "- ... ... ... ... of 1234567890123456")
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

    @Test
    fun repeatedErrorIsLimited() {
        val (console) = record {
            repeat(100) { log.warn("Same") }
            repeat(100) { log.info("Info") }
            log.warn("Other")
        }
        val lines = console.lines()
        assertEquals(10, lines.count { " - Same" in it })
        assertEquals(100, lines.count { " - Info" in it })
        assertEquals(1, lines.count { " - Other" in it })
    }

    @Test
    fun limitCountsTheEntriesThatItLeavesOut() {
        val time = TestTimeSource()
        val limit = RepetitionLimit(time)
        repeat(9) { assertEquals("", limit.check("a")) }
        assertContains(assertNotNull(limit.check("a")), "leaves out")
        repeat(5) { assertNull(limit.check("a")) }
        assertEquals("", limit.check("b"))
        time += 61.seconds
        assertContains(assertNotNull(limit.check("a")), "left out 5")
        assertEquals("", limit.check("a"))
    }
}
