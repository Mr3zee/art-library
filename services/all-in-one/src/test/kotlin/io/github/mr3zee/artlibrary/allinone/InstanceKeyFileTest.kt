package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.catalog.CatalogConfig
import io.github.mr3zee.artlibrary.common.DatabaseLock
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.federation.Federation
import io.github.mr3zee.artlibrary.federation.FederationConfig
import io.github.mr3zee.artlibrary.federation.startFederation
import io.github.mr3zee.artlibrary.gateway.GatewayConfig
import io.github.mr3zee.artlibrary.library.LibraryConfig
import io.github.mr3zee.artlibrary.sync.SyncConfig
import io.opentelemetry.api.OpenTelemetry
import java.io.IOException
import java.net.HttpURLConnection
import java.net.ServerSocket
import java.net.Socket
import java.net.URI
import java.nio.file.Files
import java.sql.DriverManager
import kotlin.io.path.createTempDirectory
import kotlin.io.path.exists
import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout

/** The own library works without the friends. */
class InstanceKeyFileTest {
    private val keyFile = createTempDirectory("all-in-one-test").resolve("instance.key")
    private val config = AllInOneConfig(
        catalog = CatalogConfig(grpc()),
        library = LibraryConfig(grpc()),
        // The name has no address, so the instance can't contact another one.
        federation = FederationConfig(grpc(), domain = "a.invalid", keyFile = keyFile, externalPort = 0),
        sync = SyncConfig(grpc()),
        gateway = GatewayConfig(LOOPBACK, port = 0, catalogAddress = "unused", libraryAddress = "unused"),
    )

    private fun grpc() = GrpcServiceConfig(LOOPBACK, port = 0, database = TestPostgres.createDatabase())

    private fun AllInOne.isReady() = (URI("http://$LOOPBACK:$port/api/v1/ready").toURL().openConnection() as HttpURLConnection).responseCode == 200

    /** A lost key file stops only the friends. The own library works, and no new identity appears. */
    @Test
    fun ownLibraryWorksWithoutTheKeyFile() {
        fun start(check: (Federation?) -> Unit) {
            var federation: Federation? = null
            AllInOne.start(config, OpenTelemetry.noop(), runFederation = { settings, telemetry ->
                startFederation(settings, telemetry).also { federation = it }
            }).use { app ->
                assertTrue(app.isReady())
                check(federation)
            }
        }
        start { assertNotNull(it?.externalPort) }
        Files.delete(keyFile)
        start { assertNull(it) }
        assertFalse(keyFile.exists())
    }

    /** Another process of `federation` took the database after a break. Only the friends stop, and the port for other instances closes. */
    @Test
    fun ownLibraryWorksAfterTheLossOfTheDatabase() {
        // With the port, the test needs no access to the service, and the start is the one of the real container.
        val port = ServerSocket(0).use { it.localPort }
        fun isOpen() = try {
            Socket(LOOPBACK, port).close()
            true
        } catch (_: IOException) {
            false
        }
        AllInOne.start(config.copy(federation = config.federation.copy(externalPort = port)), OpenTelemetry.noop()).use { app ->
            assertTrue(isOpen() && app.isReady())
            val database = config.federation.grpc.database
            DriverManager.getConnection(database.jdbcUrl, database.user, database.password).use { connection ->
                connection.createStatement().use {
                    it.execute("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = current_user AND pid <> pg_backend_pid()")
                }
            }
            val other = assertNotNull(runBlocking { DatabaseLock.acquire(database, Duration.ZERO) })
            runBlocking { withTimeout(20.seconds) { while (isOpen()) delay(100) } }
            other.close()
            assertTrue(app.isReady())
        }
    }
}
