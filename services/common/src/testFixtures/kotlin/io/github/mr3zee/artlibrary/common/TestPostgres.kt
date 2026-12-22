package io.github.mr3zee.artlibrary.common

import org.testcontainers.postgresql.PostgreSQLContainer
import java.util.concurrent.atomic.AtomicInteger

/** One Postgres container for all tests of the JVM. Testcontainers removes it when the JVM exits. */
object TestPostgres {
    private val container = PostgreSQLContainer("postgres:18-alpine").apply { start() }
    private val counter = AtomicInteger()

    /** Creates an empty database with its own owner role, as `deploy/postgres/init-databases.sh` does. */
    fun createDatabase(): DatabaseConfig {
        val name = "test_${counter.incrementAndGet()}"
        execute("CREATE ROLE $name LOGIN PASSWORD '$name'")
        execute("CREATE DATABASE $name OWNER $name")
        execute("REVOKE CONNECT ON DATABASE $name FROM PUBLIC")
        return DatabaseConfig(
            jdbcUrl = "jdbc:postgresql://${container.host}:${container.firstMappedPort}/$name",
            user = name,
            password = name,
        )
    }

    private fun execute(sql: String) {
        container.createConnection("").use { connection ->
            connection.createStatement().use { it.execute(sql) }
        }
    }
}
