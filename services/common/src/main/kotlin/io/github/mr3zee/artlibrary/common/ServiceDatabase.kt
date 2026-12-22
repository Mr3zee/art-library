package io.github.mr3zee.artlibrary.common

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import com.zaxxer.hikari.pool.HikariPool.PoolInitializationException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.flywaydb.core.Flyway
import org.flywaydb.core.api.FlywayException
import org.jetbrains.exposed.v1.jdbc.Database
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.slf4j.LoggerFactory

data class DatabaseConfig(val jdbcUrl: String, val user: String, val password: String) {
    override fun toString(): String = "DatabaseConfig(jdbcUrl=$jdbcUrl, user=$user)"

    companion object {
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
class ServiceDatabase private constructor(private val dataSource: HikariDataSource) : AutoCloseable {
    private val exposed = Database.connect(dataSource)

    // JDBC blocks the thread. More threads than connections would only wait for a connection.
    private val dispatcher = Dispatchers.IO.limitedParallelism(dataSource.maximumPoolSize)

    /** Runs [block] in one transaction. An exception rolls the transaction back. */
    suspend fun <T> query(block: JdbcTransaction.() -> T): T =
        withContext(dispatcher) { transaction(exposed) { block() } }

    suspend fun isAvailable(): Boolean = try {
        query { exec("SELECT 1") }
        true
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        log.warn("The database isn't available: {}", e.message)
        false
    }

    override fun close() {
        dataSource.close()
    }

    companion object {
        private val log = LoggerFactory.getLogger(ServiceDatabase::class.java)

        /**
         * Connects to the database of [service] and runs the migrations from `db/<service>` on the classpath.
         * Each service has its own directory because the all-in-one launcher has all services on one classpath.
         *
         * @throws StartupException when the connection or a migration fails
         */
        fun open(service: String, config: DatabaseConfig): ServiceDatabase {
            val dataSource = connect(service, config)
            try {
                Flyway.configure()
                    .dataSource(dataSource)
                    .locations("classpath:db/$service")
                    .failOnMissingLocations(true)
                    .load()
                    .migrate()
                return ServiceDatabase(dataSource)
            } catch (e: Throwable) {
                dataSource.close()
                if (e !is FlywayException) throw e
                throw StartupException("The migration of the database ${config.jdbcUrl} failed: ${e.message}", e)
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
                val prefix = "${service.uppercase()}_DB"
                throw StartupException(
                    "Can't connect to the database ${config.jdbcUrl} as the user \"${config.user}\": " +
                        "${e.cause?.message ?: e.message} " +
                        "Check that Postgres is running, and check ${prefix}_URL, ${prefix}_USER, and ${prefix}_PASSWORD.",
                    e,
                )
            }
        }
    }
}
