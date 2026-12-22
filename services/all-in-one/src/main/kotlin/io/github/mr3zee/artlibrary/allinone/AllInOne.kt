package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.catalog.catalogConfig
import io.github.mr3zee.artlibrary.catalog.startCatalog
import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.gateway.Gateway
import io.github.mr3zee.artlibrary.gateway.GatewayConfig
import io.github.mr3zee.artlibrary.library.libraryConfig
import io.github.mr3zee.artlibrary.library.startLibrary

/**
 * All services in one JVM. They call each other with gRPC on localhost, as in the distributed setup,
 * because kotlinx-rpc has no in-process transport. The gRPC ports are free ports that the system selects.
 */
class AllInOne private constructor(private val services: List<AutoCloseable>, val port: Int) : AutoCloseable {
    override fun close() {
        services.asReversed().forEach { it.close() }
    }

    companion object {
        fun start(environment: Environment = Environment()): AllInOne {
            val started = mutableListOf<AutoCloseable>()
            try {
                val catalog = startCatalog(catalogConfig(environment).copy(port = 0)).also { started += it }
                startLibrary(libraryConfig(environment).copy(port = 0)).also { started += it }
                val gatewayConfig = GatewayConfig.fromEnvironment(environment)
                    .copy(catalogAddress = "localhost:${catalog.port}")
                val gateway = Gateway.start(gatewayConfig).also { started += it }
                return AllInOne(started, gateway.port)
            } catch (e: Throwable) {
                started.asReversed().forEach { it.close() }
                throw e
            }
        }
    }
}
