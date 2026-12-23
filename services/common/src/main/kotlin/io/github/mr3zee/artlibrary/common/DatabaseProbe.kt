package io.github.mr3zee.artlibrary.common

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.slf4j.LoggerFactory
import java.sql.DriverManager
import java.sql.SQLException
import java.util.Properties
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeMark
import kotlin.time.TimeSource

/**
 * Checks if the database answers. It opens its own connection, so a busy connection pool doesn't matter.
 * The driver ends each blocking step after one second.
 */
internal class DatabaseProbe(private val config: DatabaseConfig) {
    private val mutex = Mutex()
    private var lastCheck: Pair<TimeMark, Boolean>? = null

    /** Reuses a result for one second, so that many requests don't open many connections. */
    suspend fun isAvailable(): Boolean = mutex.withLock {
        lastCheck?.takeIf { (time, _) -> time.elapsedNow() < 1.seconds }?.let { return it.second }
        withContext(Dispatchers.IO) { connect() }.also { lastCheck = TimeSource.Monotonic.markNow() to it }
    }

    private fun connect(): Boolean {
        val properties = Properties().apply {
            setProperty("user", config.user)
            setProperty("password", config.password)
            for (timeout in listOf("loginTimeout", "connectTimeout", "socketTimeout")) setProperty(timeout, "1")
        }
        return try {
            DriverManager.getConnection(config.jdbcUrl, properties).use { it.isValid(1) }
        } catch (e: SQLException) {
            log.warn("The database {} isn't available: {}", config.safeUrl, e.logText())
            false
        }
    }

    private companion object {
        private val log = LoggerFactory.getLogger(DatabaseProbe::class.java)
    }
}
