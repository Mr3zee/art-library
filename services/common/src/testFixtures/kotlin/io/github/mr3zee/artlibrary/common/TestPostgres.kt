package io.github.mr3zee.artlibrary.common

import org.testcontainers.postgresql.PostgreSQLContainer
import java.net.ServerSocket
import java.util.concurrent.atomic.AtomicInteger

/** One Postgres container for all tests of the JVM. Testcontainers removes it when the JVM exits. */
object TestPostgres : PostgresServer()

/** A Postgres container that keeps its port and its data between [stop] and [restart]. */
class RestartablePostgres : PostgresServer(hostPort = ServerSocket(0).use { it.localPort }), AutoCloseable {
    fun stop() {
        container.dockerClient.stopContainerCmd(container.containerId).exec()
    }

    fun restart() {
        container.dockerClient.startContainerCmd(container.containerId).exec()
    }

    override fun close() = container.stop()
}

/** @param hostPort the port on the host, or `null` for a free port that Docker selects at each start */
abstract class PostgresServer internal constructor(hostPort: Int? = null) {
    internal val container = PostgreSQLContainer("postgres:18-alpine").apply {
        withLabel("art-library.run", System.getProperty("docker.run") ?: "unknown")
        hostPort?.let { portBindings = listOf("$it:5432") }
        start()
    }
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

    /**
     * Returns a new database with the data of [source], as the restore of a backup does. It ends all connections to [source], so close its
     * service first.
     */
    fun copyOf(source: DatabaseConfig): DatabaseConfig {
        val name = "test_${counter.incrementAndGet()}"
        // A copy has the owner of its source, so the name of the user can be another one.
        val old = source.jdbcUrl.substringAfterLast('/')
        execute("ALTER DATABASE $old ALLOW_CONNECTIONS false")
        execute("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$old'")
        execute("CREATE DATABASE $name TEMPLATE $old OWNER ${source.user}")
        execute("ALTER DATABASE $old ALLOW_CONNECTIONS true")
        return source.copy(jdbcUrl = source.jdbcUrl.removeSuffix(old) + name)
    }

    private fun execute(sql: String) {
        container.createConnection("").use { connection ->
            connection.createStatement().use { it.execute(sql) }
        }
    }
}
