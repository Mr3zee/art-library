package io.github.mr3zee.artlibrary.common

import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import java.sql.DriverManager
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

class DatabaseLockTest {
    private val config = TestPostgres.createDatabase()

    private fun breakConnections() = DriverManager.getConnection(config.jdbcUrl, config.user, config.password).use { connection ->
        connection.createStatement().use {
            it.execute("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = current_user AND pid <> pg_backend_pid()")
        }
    }

    @Test
    fun oneProcessHasTheLock() = runBlocking {
        val first = assertNotNull(DatabaseLock.acquire(config, Duration.ZERO))
        assertNull(DatabaseLock.acquire(config, Duration.ZERO))
        assertFalse(first.hasOtherConnections())
        // Another database has its own lock.
        assertNotNull(DatabaseLock.acquire(TestPostgres.createDatabase(), Duration.ZERO)).close()

        val second = async { DatabaseLock.acquire(config, 20.seconds) }
        delay(300.milliseconds)
        assertFalse(second.isCompleted)
        first.close()
        assertNotNull(second.await()).close()
    }

    @Test
    fun takesTheLockAgainAfterABreak() = runBlocking {
        val first = assertNotNull(DatabaseLock.acquire(config, Duration.ZERO))
        assertTrue(first.renew())
        breakConnections()
        assertTrue(first.renew())
        assertNull(DatabaseLock.acquire(config, Duration.ZERO))

        breakConnections()
        val second = assertNotNull(DatabaseLock.acquire(config, Duration.ZERO))
        assertFalse(first.renew())
        second.close()
        assertTrue(first.renew())
        first.close()
    }

    @Test
    fun namesTheProblemOfTheDatabase() {
        val wrong = config.copy(password = "wrong-secret")
        val message = assertFailsWith<StartupException> { runBlocking { DatabaseLock.open("federation", wrong) } }.message.orEmpty()
        assertContains(message, "FEDERATION_DB_PASSWORD")
        assertFalse("wrong-secret" in message)
    }
}
