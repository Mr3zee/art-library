package io.github.mr3zee.artlibrary.common

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.sql.Connection
import java.sql.DriverManager
import java.sql.SQLException
import java.util.Properties
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource

/**
 * The right to be the only process of a service with its database. For a service that keeps data in memory and doesn't see the changes of
 * another process.
 *
 * It is an advisory lock of Postgres on a connection of its own. Postgres frees it when the process ends in any way. A connection pooler that
 * shares the sessions of Postgres between clients breaks it.
 */
class DatabaseLock private constructor(private val config: DatabaseConfig, private var connection: Connection) : AutoCloseable {
    /**
     * Checks the connection of the lock, and takes the lock again after a break, for example a restart of Postgres. Call it regularly.
     *
     * @return false when another process has the lock now
     * @throws SQLException when the database isn't available
     */
    suspend fun renew(): Boolean = withContext(Dispatchers.IO) {
        synchronized(this@DatabaseLock) {
            if (connection.isValid(CHECK_SECONDS)) return@synchronized true
            connection.close()
            val next = connect(config)
            val isOwner = next.useOnFailure { tryLock(it) }
            if (isOwner) connection = next else next.close()
            isOwner
        }
    }

    /** The other connections of the same user to the same database. Another program, or an older version without this lock, can have them. */
    suspend fun hasOtherConnections(): Boolean = withContext(Dispatchers.IO) {
        val sql = "SELECT count(*) > 0 FROM pg_stat_activity " +
            "WHERE datname = current_database() AND usename = current_user AND pid <> pg_backend_pid()"
        connection.createStatement().use { statement -> statement.executeQuery(sql).use { it.next() && it.getBoolean(1) } }
    }

    override fun close() = synchronized(this) { connection.close() }

    companion object {
        /** Any number that no other program uses. A lock belongs to one database, so each service has its own. */
        private const val KEY = 0x6172_746C_6962L
        private const val CHECK_SECONDS = 5
        private val START_WAIT = 10.seconds
        private val RETRY = 200.milliseconds

        /**
         * Takes the lock for the start of a service.
         *
         * @throws StartupException when another process has it, or when the database isn't available
         */
        suspend fun open(service: String, config: DatabaseConfig): DatabaseLock = try {
            acquire(config, START_WAIT)
        } catch (e: SQLException) {
            throw cannotConnect(service, config, e)
        } ?: throw StartupException(
            "Another process of `$service` already uses the database ${config.safeUrl}. Two processes don't see the changes of each other, so " +
                "one database can have only one. Stop the other process first.",
        )

        /**
         * Takes the lock. A process that just stopped can need a moment until Postgres closes its connection.
         *
         * @return `null` when another process still has the lock after [wait]
         * @throws SQLException when the database isn't available
         */
        suspend fun acquire(config: DatabaseConfig, wait: Duration): DatabaseLock? = withContext(Dispatchers.IO) {
            val end = TimeSource.Monotonic.markNow() + wait
            val connection = connect(config)
            var isOwner = false
            try {
                while (true) {
                    isOwner = tryLock(connection)
                    if (isOwner || end.hasPassedNow()) break
                    delay(RETRY)
                }
            } finally {
                if (!isOwner) connection.close()
            }
            if (isOwner) DatabaseLock(config, connection) else null
        }

        private fun connect(config: DatabaseConfig): Connection = DriverManager.getConnection(
            config.jdbcUrl,
            Properties().apply {
                put("user", config.user)
                put("password", config.password)
                put("connectTimeout", "5")
                put("tcpKeepAlive", "true")
            },
        )

        private fun tryLock(connection: Connection): Boolean = connection.createStatement().use { statement ->
            statement.executeQuery("SELECT pg_try_advisory_lock($KEY)").use { it.next() && it.getBoolean(1) }
        }

        private fun <T> Connection.useOnFailure(block: (Connection) -> T): T = try {
            block(this)
        } catch (e: Throwable) {
            close()
            throw e
        }
    }
}
