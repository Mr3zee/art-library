package io.github.mr3zee.artlibrary.common

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import com.zaxxer.hikari.pool.HikariPool.PoolInitializationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.flywaydb.core.Flyway
import org.flywaydb.core.api.FlywayException
import org.jetbrains.exposed.v1.jdbc.Database
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import java.sql.SQLException

data class DatabaseConfig(val jdbcUrl: String, val user: String, val password: String) {
    override fun toString(): String = "DatabaseConfig(jdbcUrl=$safeUrl, user=$user)"

    /** The URL for a message. It has only the hosts and the database, because the user info and the parameters can have a password. */
    val safeUrl: String
        get() {
            // A password with a "?" makes the URL ambiguous. Then the user info ends after the "?".
            val url = jdbcUrl.substringBefore('?').replace(Regex("//.*@"), "//")
            return if (SAFE_URL.matches(url)) url else "jdbc:postgresql:..."
        }

    companion object {
        private val SAFE_URL = Regex("jdbc:postgresql:(//(,?([\\w.-]+|\\[[0-9a-fA-F:.]+])(:\\d+)?)*/)?[\\w.-]*")

        /** Reads `<SERVICE>_DB_URL`, `<SERVICE>_DB_USER`, and `<SERVICE>_DB_PASSWORD`. The password has no default. */
        fun fromEnvironment(service: String, environment: Environment): DatabaseConfig {
            val prefix = "${service.uppercase()}_DB"
            return DatabaseConfig(
                jdbcUrl = environment.string("${prefix}_URL", "jdbc:postgresql://localhost:15432/$service"),
                user = environment.string("${prefix}_USER", service),
                password = environment.required("${prefix}_PASSWORD"),
            )
        }
    }
}

/** The connection pool of the one database that a service owns. */
class ServiceDatabase private constructor(
    private val dataSource: HikariDataSource,
    private val probe: DatabaseProbe,
    dispatcher: CoroutineDispatcher?,
) : AutoCloseable {
    private val exposed = Database.connect(dataSource)

    // JDBC blocks the thread. More threads than connections would only wait for a connection.
    private val dispatcher = dispatcher ?: Dispatchers.IO.limitedParallelism(dataSource.maximumPoolSize)

    /**
     * Reads data in one transaction. An exception rolls the transaction back.
     *
     * After an [SQLException], Exposed runs [block] again, up to 3 times in total. Use
     * [write] to change data.
     */
    suspend fun <T> query(block: JdbcTransaction.() -> T): T =
        withContext(dispatcher) { transaction(exposed) { block() } }

    /**
     * Changes data in one transaction. An exception rolls the transaction back.
     *
     * [block] runs at most one time. When the connection breaks during the commit, the database can have stored
     * the change. A second run then stores it twice.
     */
    suspend fun <T> write(block: JdbcTransaction.() -> T): T = query {
        maxAttempts = 1
        block()
    }

    suspend fun isAvailable(): Boolean = probe.isAvailable()

    override fun close() {
        dataSource.close()
    }

    companion object {
        /**
         * Connects to the database of [service] and runs the migrations from `db/<service>` on the classpath.
         * Each service has its own directory because the all-in-one launcher has all services on one classpath.
         *
         * @param dispatcher runs the transactions. A test with virtual time gives its own one, so that the time stands still
         * during a transaction.
         * @throws StartupException when the connection or a migration fails
         */
        fun open(service: String, config: DatabaseConfig, dispatcher: CoroutineDispatcher? = null): ServiceDatabase =
            open(service, config, dispatcher, migrates = true)

        /**
         * Connects without a migration, for a command that only reads. The database can belong to a running service of an older version, so it
         * can have older tables, or none.
         *
         * @throws StartupException when the connection fails
         */
        fun openWithoutMigration(service: String, config: DatabaseConfig): ServiceDatabase =
            open(service, config, dispatcher = null, migrates = false)

        private fun open(service: String, config: DatabaseConfig, dispatcher: CoroutineDispatcher?, migrates: Boolean): ServiceDatabase {
            val dataSource = connect(service, config)
            try {
                if (migrates) {
                    Flyway.configure()
                        .dataSource(dataSource)
                        .locations("classpath:db/$service")
                        .failOnMissingLocations(true)
                        .load()
                        .migrate()
                }
                return ServiceDatabase(dataSource, DatabaseProbe(config), dispatcher)
            } catch (e: Throwable) {
                dataSource.close()
                if (e !is FlywayException) throw e
                // The message of a database error can have the values of a row.
                val reason = if (generateSequence<Throwable>(e) { it.cause }.any { it is SQLException }) e.logText() else e.message
                throw StartupException("The migration of the database ${config.safeUrl} failed: $reason", e)
            }
        }

        private fun connect(service: String, config: DatabaseConfig): HikariDataSource {
            val hikari = HikariConfig().apply {
                poolName = "$service-db"
                jdbcUrl = config.jdbcUrl
                username = config.user
                password = config.password
                connectionTimeout = 5_000
            }
            try {
                return HikariDataSource(hikari)
            } catch (e: PoolInitializationException) {
                throw cannotConnect(service, config, e, e.cause ?: e)
            }
        }
    }
}

internal fun cannotConnect(service: String, config: DatabaseConfig, e: Exception, reason: Throwable = e): StartupException {
    val prefix = "${service.uppercase()}_DB"
    return StartupException(
        "Can't connect to the database ${config.safeUrl} as the user \"${config.user}\": ${reason.logText()}. " +
            "Check that Postgres is running, and check ${prefix}_URL, ${prefix}_USER, and ${prefix}_PASSWORD.",
        e,
    )
}
