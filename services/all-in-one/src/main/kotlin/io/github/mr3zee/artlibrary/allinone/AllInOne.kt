package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.catalog.CatalogConfig
import io.github.mr3zee.artlibrary.catalog.CatalogServer
import io.github.mr3zee.artlibrary.catalog.startCatalog
import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.GrpcService
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.closeAll
import io.github.mr3zee.artlibrary.federation.Federation
import io.github.mr3zee.artlibrary.federation.FederationConfig
import io.github.mr3zee.artlibrary.federation.instance.InstanceKeyException
import io.github.mr3zee.artlibrary.federation.startFederation
import io.github.mr3zee.artlibrary.gateway.Gateway
import io.github.mr3zee.artlibrary.gateway.GatewayConfig
import io.github.mr3zee.artlibrary.library.LibraryConfig
import io.github.mr3zee.artlibrary.library.startLibrary
import io.github.mr3zee.artlibrary.sync.SyncConfig
import io.github.mr3zee.artlibrary.sync.SyncServer
import io.github.mr3zee.artlibrary.sync.startSync
import io.opentelemetry.api.OpenTelemetry
import org.slf4j.LoggerFactory

/** Nothing listens on it. Without the federation service, each call of the gateway to it fails, as for a service that is down. */
private const val NO_SERVICE_PORT = 1

data class AllInOneConfig(
    val catalog: CatalogConfig,
    val library: LibraryConfig,
    val federation: FederationConfig,
    val sync: SyncConfig,
    val gateway: GatewayConfig,
) {
    companion object {
        fun fromEnvironment(environment: Environment = Environment()) = AllInOneConfig(
            catalog = CatalogConfig.fromEnvironment(environment),
            library = LibraryConfig.fromEnvironment(environment),
            federation = FederationConfig.fromEnvironment(environment),
            sync = SyncConfig.fromEnvironment(environment),
            gateway = GatewayConfig.fromEnvironment(environment),
        )
    }
}

/**
 * All services in one JVM. They call each other with gRPC, as separate services do, because kotlinx-rpc
 * has no in-process transport. The gRPC servers ignore the configured addresses: they listen only on
 * the loopback interface, on free ports that the system selects. Only the port for other instances has its configured
 * address.
 */
class AllInOne private constructor(private val services: List<AutoCloseable>, val port: Int) : AutoCloseable {
    override fun close() {
        closeAll(services)
    }

    companion object {
        private val log = LoggerFactory.getLogger(AllInOne::class.java)

        /**
         * @param runCatalog a test replaces it to use other sources of books
         * @param runLibrary a test replaces it to use another clock
         * @param runSync a test replaces it to use another clock
         * @param runFederation a test replaces it to use another clock
         * @param runGateway a test replaces it to use another clock
         */
        fun start(
            config: AllInOneConfig,
            telemetry: OpenTelemetry,
            runCatalog: (CatalogConfig, OpenTelemetry) -> CatalogServer = ::startCatalog,
            runLibrary: (LibraryConfig, OpenTelemetry) -> GrpcService = { library, tracing -> startLibrary(library, tracing) },
            runSync: (SyncConfig, OpenTelemetry) -> SyncServer = { sync, tracing -> startSync(sync, tracing) },
            runFederation: (FederationConfig, OpenTelemetry) -> Federation =
                { federation, tracing -> startFederation(federation, tracing, onLostDatabase = ::stopOnly) },
            runGateway: (GatewayConfig, OpenTelemetry) -> Gateway = { gateway, tracing -> Gateway.start(gateway, tracing) },
        ): AllInOne {
            val started = mutableListOf<AutoCloseable>()
            try {
                val catalog = runCatalog(config.catalog.copy(grpc = config.catalog.grpc.internal()), telemetry)
                    .also { started += it }
                val library = runLibrary(config.library.copy(grpc = config.library.grpc.internal()), telemetry)
                    .also { started += it }
                val syncConfig = config.sync.copy(grpc = config.sync.grpc.internal(), libraryAddress = "$LOOPBACK:${library.port}")
                val sync = runSync(syncConfig, telemetry).also { started += it }
                val federationConfig = config.federation.copy(
                    grpc = config.federation.grpc.internal(),
                    catalogAddress = "$LOOPBACK:${catalog.port}",
                    libraryAddress = "$LOOPBACK:${library.port}",
                    syncAddress = "$LOOPBACK:${sync.port}",
                )
                val federation = try {
                    runFederation(federationConfig, telemetry).also { started += it }
                } catch (e: InstanceKeyException) {
                    // A wrong key must not make a new identity, and the own library works without the friends.
                    log.error("The friends aren't available: {}", e.message)
                    null
                }
                val gatewayConfig = config.gateway.copy(
                    catalogAddress = "$LOOPBACK:${catalog.port}",
                    libraryAddress = "$LOOPBACK:${library.port}",
                    federationAddress = "$LOOPBACK:${federation?.port ?: NO_SERVICE_PORT}",
                    syncAddress = "$LOOPBACK:${sync.port}",
                )
                val gateway = runGateway(gatewayConfig, telemetry).also { started += it }
                return AllInOne(started, gateway.port)
            } catch (e: Throwable) {
                try {
                    closeAll(started)
                } catch (closeFailure: Throwable) {
                    e.addSuppressed(closeFailure)
                }
                throw e
            }
        }

        /** The own library works without the friends, as with a wrong key. */
        private fun stopOnly(federation: Federation) {
            federation.close()
            log.error("The friends aren't available. After you stopped the other process, start this container again.")
        }

        private fun GrpcServiceConfig.internal() = copy(host = LOOPBACK, port = 0)
    }
}
