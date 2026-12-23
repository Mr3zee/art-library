package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.catalog.CatalogConfig
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.federation.Federation
import io.github.mr3zee.artlibrary.federation.FederationConfig
import io.github.mr3zee.artlibrary.federation.startFederation
import io.github.mr3zee.artlibrary.gateway.GatewayConfig
import io.github.mr3zee.artlibrary.library.LibraryConfig
import io.opentelemetry.api.OpenTelemetry
import java.net.HttpURLConnection
import java.net.URI
import java.nio.file.Files
import kotlin.io.path.createTempDirectory
import kotlin.io.path.exists
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class InstanceKeyFileTest {
    /** A lost key file stops only the friends. The own library works, and no new identity appears. */
    @Test
    fun ownLibraryWorksWithoutTheKeyFile() {
        fun grpc() = GrpcServiceConfig(LOOPBACK, port = 0, database = TestPostgres.createDatabase())
        val keyFile = createTempDirectory("all-in-one-test").resolve("instance.key")
        val config = AllInOneConfig(
            catalog = CatalogConfig(grpc()),
            library = LibraryConfig(grpc()),
            // The name has no address, so the instance can't contact another one.
            federation = FederationConfig(grpc(), domain = "a.invalid", keyFile = keyFile, externalPort = 0),
            gateway = GatewayConfig(LOOPBACK, port = 0, catalogAddress = "unused", libraryAddress = "unused"),
        )
        fun start(check: (Federation?) -> Unit) {
            var federation: Federation? = null
            AllInOne.start(config, OpenTelemetry.noop(), runFederation = { settings, telemetry ->
                startFederation(settings, telemetry).also { federation = it }
            }).use { app ->
                val connection = URI("http://$LOOPBACK:${app.port}/api/v1/ready").toURL().openConnection() as HttpURLConnection
                assertEquals(200, connection.responseCode)
                check(federation)
            }
        }
        start { assertNotNull(it?.externalPort) }
        Files.delete(keyFile)
        start { assertNull(it) }
        assertFalse(keyFile.exists())
    }
}
