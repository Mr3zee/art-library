package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.catalog.CatalogConfig
import io.github.mr3zee.artlibrary.catalog.CatalogServer
import io.github.mr3zee.artlibrary.catalog.FakeWeb
import io.github.mr3zee.artlibrary.catalog.startCatalog
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.suite.TestClock
import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.GrpcService
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.PostgresServer
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.TrustedProxies
import io.github.mr3zee.artlibrary.common.closeAll
import io.github.mr3zee.artlibrary.domain.Wing
import io.github.mr3zee.artlibrary.federation.Federation
import io.github.mr3zee.artlibrary.federation.FederationConfig
import io.github.mr3zee.artlibrary.federation.startFederation
import io.github.mr3zee.artlibrary.gateway.Gateway
import io.github.mr3zee.artlibrary.gateway.GatewayConfig
import io.github.mr3zee.artlibrary.library.LibraryConfig
import io.github.mr3zee.artlibrary.library.startLibrary
import io.github.mr3zee.artlibrary.sync.SyncConfig
import io.github.mr3zee.artlibrary.sync.SyncServer
import io.github.mr3zee.artlibrary.sync.startSync
import io.opentelemetry.api.OpenTelemetry
import java.io.File
import java.net.InetAddress
import java.net.ServerSocket
import java.net.SocketException
import java.nio.file.Files
import java.sql.Connection
import java.sql.DriverManager
import java.sql.Timestamp
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.TimeMark
import kotlin.time.TimeSource
import kotlin.io.path.ExperimentalPathApi
import kotlin.io.path.deleteRecursively
import io.github.mr3zee.artlibrary.library.account.AttemptLimits
import io.github.mr3zee.artlibrary.library.account.RegistrationMode as LibraryRegistrationMode

/**
 * The five real services in one process, with their own databases and cover directory. Only the sources of books are
 * fake. The databases and the covers stay after [stop], so a second [start] is a restart.
 */
class RealStack(
    mode: RegistrationMode = RegistrationMode.OPEN,
    val clock: TestClock = TestClock(),
    private val postgres: PostgresServer = TestPostgres,
    private val telemetry: OpenTelemetry = OpenTelemetry.noop(),
    private val urlParameters: String = "",
    trustedProxies: TrustedProxies = TrustedProxies.NONE,
    registrationLimits: AttemptLimits = AttemptLimits.REGISTRATION,
    wings: Set<Wing> = Wing.entries.toSet(),
    webDir: File? = null,
    configureFederation: (FederationConfig) -> FederationConfig = { it },
    private val startsFederation: (FederationConfig) -> Federation = { startFederation(it, telemetry, clock) },
    private val sources: FakeWeb.() -> Unit = FakeWeb::addBooks,
) : AutoCloseable {
    private val coverDir = Files.createTempDirectory("art-library-covers")
    private val catalogDatabase = postgres.createDatabase("catalog")
    private val libraryDatabase = postgres.createDatabase("library")
    private val federationDatabase = postgres.createDatabase("federation")
    private val syncDatabase = postgres.createDatabase("sync")
    private val databases = mapOf("catalog" to catalogDatabase, "library" to libraryDatabase, "federation" to federationDatabase, "sync" to syncDatabase)
    private val config = AllInOneConfig(
        catalog = CatalogConfig(grpc(catalogDatabase), coverDir, googleBooksApiKey = "key"),
        library = LibraryConfig(
            grpc(libraryDatabase), firstRegistrationMode = LibraryRegistrationMode.valueOf(mode.name), registrationLimits = registrationLimits, instanceWings = wings,
        ),
        federation = configureFederation(FederationConfig(grpc(federationDatabase))),
        sync = SyncConfig(grpc(syncDatabase)),
        gateway = GatewayConfig(
            LOOPBACK, port = 0, catalogAddress = "unused", libraryAddress = "unused", webDir = webDir, trustedProxies = trustedProxies,
        ),
    )
    private val clients = mutableListOf<GatewayClient>()
    private lateinit var app: AllInOne
    private lateinit var catalog: CatalogServer
    private lateinit var catalogConfig: CatalogConfig
    private lateinit var library: GrpcService
    private lateinit var libraryConfig: LibraryConfig
    private lateinit var sync: SyncServer
    private lateinit var syncConfig: SyncConfig
    private lateinit var federation: Federation
    private lateinit var federationConfig: FederationConfig

    /** The sources of the running catalog. */
    lateinit var web: FakeWeb
        private set

    /** The port of `federation` for other instances. */
    val externalPort: Int get() = checkNotNull(federation.externalPort)

    /** The gRPC port of `sync`. A test can call it as the gateway does. */
    val syncPort: Int get() = sync.port
    val port: Int get() = app.port
    val url get() = "http://$LOOPBACK:${app.port}"

    init {
        start()
    }

    private fun grpc(database: DatabaseConfig) = GrpcServiceConfig(LOOPBACK, port = 0, database.copy(jdbcUrl = database.jdbcUrl + urlParameters))

    fun start() {
        app = AllInOne.start(
            config,
            telemetry,
            { config, _ -> runCatalog(config) },
            { config, _ -> runLibrary(config) },
            { config, _ -> runSync(config) },
            { config, _ -> runFederation(config) },
            { config, _ -> Gateway.start(config, telemetry, ClockTime(clock)) },
        )
    }

    private fun runCatalog(config: CatalogConfig): CatalogServer {
        web = FakeWeb().apply(sources)
        catalog = startCatalog(config, telemetry, web)
        catalogConfig = config.copy(grpc = config.grpc.copy(port = catalog.port))
        return catalog
    }

    private fun runLibrary(config: LibraryConfig): GrpcService {
        library = startLibrary(config, telemetry, clock, time = ClockTime(clock))
        libraryConfig = config.copy(grpc = config.grpc.copy(port = library.port))
        return library
    }

    private fun runSync(config: SyncConfig): SyncServer {
        sync = startSync(config, telemetry, clock)
        syncConfig = config.copy(grpc = config.grpc.copy(port = sync.port))
        return sync
    }

    private fun runFederation(config: FederationConfig): Federation {
        federation = startsFederation(config)
        federationConfig = config.copy(grpc = config.grpc.copy(port = federation.port))
        return federation
    }

    fun stop() = app.close()

    /** Stops only the catalog. */
    fun stopCatalog() = catalog.close()

    /** Starts the catalog again on its old port. */
    fun startCatalog() {
        runCatalog(catalogConfig)
    }

    /** Stops only the library. */
    fun stopLibrary() = library.close()

    /** Starts the library again on its old port. */
    fun startLibrary() {
        runLibrary(libraryConfig)
    }

    /** Stops only the service of the imports. */
    fun stopSync() = sync.close()

    /** Starts the service of the imports again on its old port. */
    fun startSync() {
        runSync(syncConfig)
    }

    /** Stops only the federation service. */
    fun stopFederation() = federation.close()

    /**
     * Stops only the federation service, and counts who calls it while [block] runs. So a test also sees a call whose failure nobody reports. Each call
     * makes a connection here, because the counter closes it at once.
     */
    suspend fun countCallsToFederation(block: suspend (calls: () -> Int) -> Unit) {
        stopFederation()
        val calls = AtomicInteger()
        ServerSocket(federationConfig.grpc.port, 50, InetAddress.getByName(LOOPBACK)).use { socket ->
            thread(isDaemon = true) {
                try {
                    while (true) socket.accept().use { calls.incrementAndGet() }
                } catch (_: SocketException) {
                    // The test closed the counter.
                }
            }
            block(calls::get)
        }
    }

    /** Starts the federation service again on its old port. */
    fun startFederation() {
        runFederation(federationConfig)
    }

    /** Returns the number of stored editions. */
    fun countEditions(): Int = catalogDatabase.connect { connection ->
        connection.createStatement().executeQuery("SELECT count(*) FROM edition").use { it.next(); it.getInt(1) }
    }

    /** Runs [sql] in the database of the library. */
    fun changeLibrary(sql: String): Unit = libraryDatabase.connect { it.createStatement().execute(sql) }

    /** Runs [sql] in the database of the catalog. */
    fun changeCatalog(sql: String): Unit = catalogDatabase.connect { it.createStatement().execute(sql) }

    /** Writes the file of a cover. Its row in the database is the work of the caller. */
    fun storeCoverFile(key: String, content: ByteArray) {
        Files.write(Files.createDirectories(coverDir.resolve(key.take(2))).resolve(key), content)
    }

    /** Returns the paths of all stored covers. */
    fun storedCovers(): Set<String> =
        Files.walk(coverDir).use { files -> files.filter(Files::isRegularFile).map { it.toString() }.toList().toSet() }

    /** Returns all rows of all tables in the four databases. */
    fun storedData(): Map<String, List<String>> =
        databases
            .flatMap { (name, database) -> database.connect { it.readTables() }.map { (table, rows) -> "$name.$table" to rows } }
            .toMap()

    /**
     * Returns the values of each column in the databases of the catalog, the library, and the imports, as `library.item.format`. A column without a value is there
     * too. An array has its elements.
     */
    fun storedValues(): Map<String, Set<String>> = databases.filterKeys { it != "federation" }.flatMap { (name, database) ->
        database.connect { connection ->
            connection.readTables().keys.flatMap { table -> connection.readColumns(table).map { (column, values) -> "$name.$table.$column" to values } }
        }
    }.toMap()

    private fun Connection.readColumns(table: String): Map<String, Set<String>> =
        createStatement().executeQuery("SELECT * FROM \"$table\"").use { rows ->
            val columns = (1..rows.metaData.columnCount).associateBy { rows.metaData.getColumnName(it) }
            val values = columns.keys.associateWith { mutableSetOf<String>() }
            while (rows.next()) for ((column, index) in columns) values.getValue(column) += texts(rows.getObject(index))
            values
        }

    private fun texts(value: Any?): List<String> = when (value) {
        null -> emptyList()
        is java.sql.Array -> (value.array as Array<*>).flatMap(::texts)
        is Timestamp -> listOf(value.toInstant().toString())
        else -> listOf(value.toString())
    }

    private fun Connection.readTables(): Map<String, List<String>> {
        fun query(sql: String) = createStatement().executeQuery(sql).use { rows ->
            buildList { while (rows.next()) add(rows.getString(1).orEmpty()) }
        }
        return query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
            .associateWith { table -> query("SELECT t::text FROM \"$table\" t").sorted() }
    }

    private fun <T> DatabaseConfig.connect(use: (Connection) -> T): T =
        DriverManager.getConnection(jdbcUrl, user, password).use(use)

    /** Creates a browser: a client with its own session. */
    fun client(): GatewayClient = GatewayClient(url).also { clients += it }

    @OptIn(ExperimentalPathApi::class)
    override fun close() {
        closeAll(listOf(AutoCloseable { coverDir.deleteRecursively() }, catalog, library, sync, federation, app) + clients)
    }
}

/** The time of [clock], for the limits of attempts. */
private class ClockTime(private val clock: Clock) : TimeSource {
    override fun markNow(): TimeMark = object : TimeMark {
        private val start = clock.now()
        override fun elapsedNow(): Duration = clock.now() - start
    }
}
