package io.github.mr3zee.artlibrary.common

import org.junit.jupiter.api.extension.AfterAllCallback
import org.junit.jupiter.api.extension.AfterEachCallback
import org.junit.jupiter.api.extension.BeforeAllCallback
import org.junit.jupiter.api.extension.ExtensionContext
import org.junit.jupiter.api.extension.TestInstanceFactoryContext
import org.junit.jupiter.api.extension.TestInstancePreConstructCallback
import org.testcontainers.postgresql.PostgreSQLContainer
import java.net.ServerSocket
import java.sql.DriverManager
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger

/**
 * One Postgres container for all tests of the JVM. Testcontainers removes it when the JVM exits.
 *
 * Its data is in memory, so it needs no space on the disk of Docker, and a stopped run leaves no volume. [DropTestDatabases] keeps the data
 * small. A test that needs more than [DATA_LIMIT] fails with "No space left on device", but no other container does.
 */
object TestPostgres : PostgresServer({ withTmpFs(mapOf("/var/lib/postgresql" to "rw,size=$DATA_LIMIT")) })

/** `LargeLibraryTest` needs 360 MB, and all other tests need less than 200 MB. */
private const val DATA_LIMIT = "1g"

/** A Postgres container that keeps its port and its data between [stop] and [restart]. Its data is on the disk, because a stop clears the memory. */
class RestartablePostgres : PostgresServer({ portBindings = listOf("${ServerSocket(0).use { it.localPort }}:5432") }), AutoCloseable {
    fun stop() {
        container.dockerClient.stopContainerCmd(container.containerId).exec()
    }

    fun restart() {
        container.dockerClient.startContainerCmd(container.containerId).exec()
    }

    override fun close() {
        servers -= this
        container.stop()
    }
}

abstract class PostgresServer internal constructor(configure: PostgreSQLContainer.() -> Unit) {
    internal val container = PostgreSQLContainer("postgres:18-alpine").apply {
        withLabel("art-library.run", System.getProperty("docker.run") ?: "unknown")
        // The data doesn't outlive the container, so nothing protects it from a crash. By default, the log of the changes grows to 1 GB.
        val settings = listOf(
            "fsync=off", "full_page_writes=off", "wal_level=minimal", "max_wal_senders=0", "min_wal_size=32MB", "max_wal_size=64MB",
            "shared_buffers=64MB",
            // All instances of a test class share the server. One instance has 4 services with 10 connections each, and a test can start more than two.
            "max_connections=300",
        )
        setCommand("postgres", *settings.flatMap { listOf("-c", it) }.toTypedArray())
        configure()
        start()
    }
    private val counter = AtomicInteger()
    private val databases = CopyOnWriteArrayList<String>()
    private val templates = mutableMapOf<String, String>()

    init {
        servers += this
    }

    internal val names: Set<String> get() = databases.toSet()

    /** Drops all databases except [kept], also when a service still has a connection. */
    internal fun dropDatabases(kept: Set<String> = emptySet()) {
        val names = names - kept
        if (names.isEmpty()) return
        execute(names.map { "DROP DATABASE IF EXISTS $it WITH (FORCE)" } + names.map { "DROP ROLE IF EXISTS $it" })
        databases -= names
    }

    /** Creates an empty database with its own owner role, as `deploy/postgres/init-databases.sh` does. */
    fun createDatabase(): DatabaseConfig = createDatabase(newName(), template = null)

    /**
     * Creates a database that has the result of all migrations of [service] already. The first call for a service runs them, and the other calls
     * copy its database, which needs a tenth of the time. A test of a migration uses the function without a parameter.
     */
    fun createDatabase(service: String): DatabaseConfig {
        val template = synchronized(templates) { templates.getOrPut(service) { createTemplate(service) } }
        val config = createDatabase(newName(), template)
        // The tables of a copy belong to the user of the template.
        execute(listOf("REASSIGN OWNED BY $template TO ${config.user}"), database = config.user)
        return config
    }

    private fun createDatabase(name: String, template: String?): DatabaseConfig {
        execute(
            listOf(
                "CREATE ROLE $name LOGIN PASSWORD '$name'",
                "CREATE DATABASE $name OWNER $name" + template?.let { " TEMPLATE $it" }.orEmpty(),
                "REVOKE CONNECT ON DATABASE $name FROM PUBLIC",
            ),
        )
        return DatabaseConfig(
            jdbcUrl = urlOf(name),
            user = name,
            password = name,
        )
    }

    private fun createTemplate(service: String): String {
        val name = "template_$service"
        ServiceDatabase.open(service, createDatabase(name, template = null)).close()
        // `REASSIGN OWNED` in a copy also changes the owner of each database that the user of the template owns.
        execute(listOf("ALTER DATABASE $name OWNER TO CURRENT_USER"))
        return name
    }

    /**
     * Returns a new database with the data of [source], as the restore of a backup does. It ends all connections to [source], so close its
     * service first.
     */
    fun copyOf(source: DatabaseConfig): DatabaseConfig {
        val name = newName()
        // A copy has the owner of its source, so the name of the user can be another one.
        val old = source.jdbcUrl.substringAfterLast('/')
        execute(
            listOf(
                "ALTER DATABASE $old ALLOW_CONNECTIONS false",
                "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$old'",
                "CREATE DATABASE $name TEMPLATE $old OWNER ${source.user}",
                "ALTER DATABASE $old ALLOW_CONNECTIONS true",
            ),
        )
        return source.copy(jdbcUrl = source.jdbcUrl.removeSuffix(old) + name)
    }

    private fun newName() = "test_${counter.incrementAndGet()}".also { databases += it }

    private val address = container.host.let { if (':' in it) "[$it]" else it }

    private fun urlOf(database: String) = "jdbc:postgresql://$address:${container.firstMappedPort}/$database"

    /** Runs [statements] as the administrator of the server. */
    private fun execute(statements: List<String>, database: String = container.databaseName) {
        DriverManager.getConnection(urlOf(database), container.username, container.password).use { connection ->
            connection.createStatement().use { statement -> statements.forEach { statement.execute(it) } }
        }
    }
}

private val servers = CopyOnWriteArrayList<PostgresServer>()

/**
 * Drops the databases of each test when it ends, and the databases of a test class after its last test. Without this, a run keeps up to 600
 * databases with 8 MB each. JUnit finds this class through `META-INF/services` and `junit-platform.properties`, so no test has to name it.
 *
 * It needs a new instance of the class for each test, which is the default of JUnit, and tests that run one after the other.
 */
class DropTestDatabases : BeforeAllCallback, TestInstancePreConstructCallback, AfterEachCallback, AfterAllCallback {
    private var ofClass = emptyMap<PostgresServer, Set<String>>()

    override fun beforeAll(context: ExtensionContext) {
        // The companion object can create a database. It exists now, and not later than the first instance.
        val type = context.requiredTestClass
        Class.forName(type.name, true, type.classLoader)
    }

    override fun preConstructTestInstance(factoryContext: TestInstanceFactoryContext, context: ExtensionContext) {
        ofClass = servers.associateWith { it.names }
    }

    override fun afterEach(context: ExtensionContext) = servers.forEach { it.dropDatabases(kept = ofClass[it].orEmpty()) }

    override fun afterAll(context: ExtensionContext) = servers.forEach { it.dropDatabases() }
}
