package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.StartupException
import io.ktor.server.application.Application
import io.ktor.server.engine.EmbeddedServer
import io.ktor.server.engine.embeddedServer
import io.ktor.server.netty.Netty
import kotlinx.coroutines.runBlocking
import kotlinx.rpc.grpc.client.GrpcClient
import kotlinx.rpc.withService
import org.slf4j.LoggerFactory
import java.net.BindException

/**
 * @property port the HTTP port to listen on, or 0 for a free port
 * @property catalogAddress `host:port` of the catalog service
 */
data class GatewayConfig(val port: Int, val catalogAddress: String) {
    companion object {
        fun fromEnvironment(environment: Environment = Environment()) = GatewayConfig(
            port = environment.port("GATEWAY_HTTP_PORT", 8480),
            catalogAddress = environment.string("CATALOG_ADDRESS", "localhost:8481"),
        )
    }
}

/** A running gateway. The services behind it can start later: gRPC connects on the first call. */
class Gateway private constructor(
    private val server: EmbeddedServer<*, *>,
    private val catalogClient: GrpcClient,
) : AutoCloseable {
    val port: Int get() = runBlocking { server.engine.resolvedConnectors().first().port }

    override fun close() {
        server.stop(gracePeriodMillis = 500, timeoutMillis = 5_000)
        catalogClient.shutdownNow()
    }

    companion object {
        private val log = LoggerFactory.getLogger(Gateway::class.java)

        /** @throws StartupException when the port is in use */
        fun start(config: GatewayConfig = GatewayConfig.fromEnvironment()): Gateway {
            val catalogClient = GrpcClient(config.catalogAddress) { credentials = plaintext() }
            try {
                val catalog = catalogClient.withService<CatalogService>()
                val server = embeddedServer(Netty, port = config.port, module = { gatewayModule(catalog) })
                server.start(wait = false)
                return Gateway(server, catalogClient).also { log.info("The gateway listens for HTTP on port {}", it.port) }
            } catch (e: Throwable) {
                catalogClient.shutdownNow()
                if (e !is BindException) throw e
                throw StartupException("Can't listen on port ${config.port}: ${e.message}", e)
            }
        }
    }
}

internal fun Application.gatewayModule(catalog: CatalogService) {
    installApiErrors()
    installRoutes(catalog)
}
