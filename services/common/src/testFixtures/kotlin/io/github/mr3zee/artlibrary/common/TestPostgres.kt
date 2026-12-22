package io.github.mr3zee.artlibrary.common

import org.testcontainers.postgresql.PostgreSQLContainer

/** One Postgres container for all tests of the JVM. Testcontainers removes it when the JVM exits. */
object TestPostgres {
    private val container = PostgreSQLContainer("postgres:18-alpine").apply { start() }

    fun createDatabase(name: String): DatabaseConfig {
        container.createConnection("").use { connection ->
            connection.createStatement().use { it.execute("CREATE DATABASE $name") }
        }
        return DatabaseConfig(
            jdbcUrl = "jdbc:postgresql://${container.host}:${container.firstMappedPort}/$name",
            user = container.username,
            password = container.password,
        )
    }
}
