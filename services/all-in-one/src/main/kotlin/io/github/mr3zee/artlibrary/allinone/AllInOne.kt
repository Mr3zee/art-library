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
import io.github.mr3zee.artlibrary.federation.startFederation
import io.github.mr3zee.artlibrary.gateway.Gateway
import io.github.mr3zee.artlibrary.gateway.GatewayConfig
import io.github.mr3zee.artlibrary.library.LibraryConfig
import io.github.mr3zee.artlibrary.library.startLibrary
import io.opentelemetry.api.OpenTelemetry

data class AllInOneConfig(
    val catalog: CatalogConfig,
    val library: LibraryConfig,
    val federation: FederationConfig,
    val gateway: GatewayConfig,
) {
    companion object {
        fun fromEnvironment(environment: Environment = Environment()) = AllInOneConfig(
            catalog = CatalogConfig.fromEnvironment(environment),
            library = LibraryConfig.fromEnvironment(environment),
            federation = FederationConfig.fromEnvironment(environment),
            gateway = GatewayConfig.fromEnvironment(environment),
        )
    }
}

/**
 * All services in one JVM. They call each other with gRPC, as separate services do, because kotlinx-rpc
 * has no in-process transport. The gRPC servers ignore the configured addresses: they listen only on
 * the loopback interface, on free ports that the system selects.
 */
class AllInOne private constructor(private val services: List<AutoCloseable>, val port: Int) : AutoCloseable {
    override fun close() {
        closeAll(services)
    }

    companion object {
        /**
         * @param runCatalog a test replaces it to use other sources of books
         * @param runLibrary a test replaces it to use another clock
         * @param runFederation a test replaces it to use another clock
         */
        fun start(
            config: AllInOneConfig,
            telemetry: OpenTelemetry,
            runCatalog: (CatalogConfig, OpenTelemetry) -> CatalogServer = ::startCatalog,
            runLibrary: (LibraryConfig, OpenTelemetry) -> GrpcService = { library, tracing -> startLibrary(library, tracing) },
            runFederation: (FederationConfig, OpenTelemetry) -> Federation =
                { federation, tracing -> startFederation(federation, tracing) },
        ): AllInOne {
            val started = mutableListOf<AutoCloseable>()
            try {
                val catalog = runCatalog(config.catalog.copy(grpc = config.catalog.grpc.internal()), telemetry)
                    .also { started += it }
                val library = runLibrary(config.library.copy(grpc = config.library.grpc.internal()), telemetry)
                    .also { started += it }
                val federationConfig = config.federation.copy(
                    grpc = config.federation.grpc.internal(),
                    catalogAddress = "$LOOPBACK:${catalog.port}",
                    libraryAddress = "$LOOPBACK:${library.port}",
                )
                val federation = runFederation(federationConfig, telemetry).also { started += it }
                val gatewayConfig = config.gateway.copy(
                    catalogAddress = "$LOOPBACK:${catalog.port}",
                    libraryAddress = "$LOOPBACK:${library.port}",
                    federationAddress = "$LOOPBACK:${federation.port}",
                )
                val gateway = Gateway.start(gatewayConfig, telemetry).also { started += it }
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

        private fun GrpcServiceConfig.internal() = copy(host = LOOPBACK, port = 0)
    }
}
