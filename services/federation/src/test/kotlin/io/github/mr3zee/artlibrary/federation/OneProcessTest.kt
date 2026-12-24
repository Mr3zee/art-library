package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.DatabaseLock
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.common.TestPostgres
import java.io.IOException
import java.net.Socket
import java.sql.DriverManager
import kotlin.io.path.createTempDirectory
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout

/** The service has its keys and its rules in memory, so one database can have only one process. */
class OneProcessTest {
    private val database = TestPostgres.createDatabase("federation")
    private val keyFile = createTempDirectory("one-process").resolve("instance.key")

    @Test
    fun aSecondProcessDoesNotStart() {
        val key = TestFederation("a.example", database = database, keyFile = keyFile).use { first ->
            val message = assertFailsWith<StartupException> { TestFederation("a.example", database = database, keyFile = keyFile) }.message
            assertContains(message.orEmpty(), "Another process of `federation` already uses the database")
            first.key
        }
        assertEquals(key, TestFederation("a.example", database = database, keyFile = keyFile).use { it.key })
    }

    /** After a break of the connection, the service continues when it gets the lock again, and stops when another process has it. */
    @Test
    fun aProcessThatLosesTheDatabaseStops() = runBlocking {
        TestFederation("a.example", clock = null, database = database, keyFile = keyFile, hasJobs = true).use { first ->
            val ports = listOf(first.server.port, assertNotNull(first.server.externalPort))
            database.breakConnections()
            // Longer than the time between two checks.
            delay(12.seconds)
            assertTrue(ports.all(::isOpen))

            database.breakConnections()
            val other = assertNotNull(DatabaseLock.acquire(database, 0.seconds))
            withTimeout(20.seconds) { while (ports.any(::isOpen)) delay(100) }
            other.close()
        }
        // The first one doesn't hold the lock any more.
        TestFederation("a.example", database = database, keyFile = keyFile).close()
    }

    private fun isOpen(port: Int) = try {
        Socket(LOOPBACK, port).close()
        true
    } catch (_: IOException) {
        false
    }

    private fun DatabaseConfig.breakConnections() = DriverManager.getConnection(jdbcUrl, user, password).use { connection ->
        connection.createStatement().use {
            it.execute("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = current_user AND pid <> pg_backend_pid()")
        }
    }
}
