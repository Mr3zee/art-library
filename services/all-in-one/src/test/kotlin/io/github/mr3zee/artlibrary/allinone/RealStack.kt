package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.api.auth.RegistrationMode
import io.github.mr3zee.artlibrary.catalog.CatalogConfig
import io.github.mr3zee.artlibrary.catalog.CatalogServer
import io.github.mr3zee.artlibrary.catalog.FakeWeb
import io.github.mr3zee.artlibrary.catalog.startCatalog
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.suite.TestClock
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.closeAll
import io.github.mr3zee.artlibrary.gateway.GatewayConfig
import io.github.mr3zee.artlibrary.library.LibraryConfig
import io.opentelemetry.api.OpenTelemetry
import java.nio.file.Files
import kotlin.io.path.ExperimentalPathApi
import kotlin.io.path.deleteRecursively
import io.github.mr3zee.artlibrary.library.account.RegistrationMode as LibraryRegistrationMode

/**
 * The three real services in one process, with their own databases and cover directory. Only the sources of books are
 * fake. The databases and the covers stay after [stop], so a second [start] is a restart.
 */
class RealStack(
    mode: RegistrationMode = RegistrationMode.OPEN,
    private val clock: TestClock = TestClock(),
    private val sources: FakeWeb.() -> Unit = FakeWeb::addBooks,
) : AutoCloseable {
    private val coverDir = Files.createTempDirectory("art-library-covers")
    private val config = AllInOneConfig(
        catalog = CatalogConfig(grpc(), coverDir, googleBooksApiKey = "key"),
        library = LibraryConfig(grpc(), registrationMode = LibraryRegistrationMode.valueOf(mode.name)),
        gateway = GatewayConfig(LOOPBACK, port = 0, catalogAddress = "unused", libraryAddress = "unused"),
    )
    private val clients = mutableListOf<GatewayClient>()
    private lateinit var app: AllInOne
    private lateinit var catalog: CatalogServer
    private lateinit var catalogConfig: CatalogConfig

    /** The sources of the running catalog. */
    lateinit var web: FakeWeb
        private set

    val url get() = "http://$LOOPBACK:${app.port}"

    init {
        start()
    }

    private fun grpc() = GrpcServiceConfig(LOOPBACK, port = 0, database = TestPostgres.createDatabase())

    fun start() {
        app = AllInOne.start(config, OpenTelemetry.noop(), clock) { config, _ -> runCatalog(config) }
    }

    private fun runCatalog(config: CatalogConfig): CatalogServer {
        web = FakeWeb().apply(sources)
        catalog = startCatalog(config, OpenTelemetry.noop(), web)
        catalogConfig = config.copy(grpc = config.grpc.copy(port = catalog.port))
        return catalog
    }

    fun stop() = app.close()

    /** Stops only the catalog. */
    fun stopCatalog() = catalog.close()

    /** Starts the catalog again on its old port. */
    fun startCatalog() {
        runCatalog(catalogConfig)
    }

    /** Creates a browser: a client with its own session. */
    fun client(): GatewayClient = GatewayClient(url).also { clients += it }

    @OptIn(ExperimentalPathApi::class)
    override fun close() {
        closeAll(listOf(AutoCloseable { coverDir.deleteRecursively() }, catalog, app) + clients)
    }
}
