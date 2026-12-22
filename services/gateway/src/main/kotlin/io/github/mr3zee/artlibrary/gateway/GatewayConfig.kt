package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.LOOPBACK

/**
 * @property host the address to listen on: `127.0.0.1` for this computer only, `0.0.0.0` for all networks
 * @property port the HTTP port to listen on, or 0 for a free port
 * @property catalogAddress `host:port` of the catalog service
 * @property libraryAddress `host:port` of the library service
 */
data class GatewayConfig(
    val host: String,
    val port: Int,
    val catalogAddress: String,
    val libraryAddress: String,
) {
    companion object {
        fun fromEnvironment(environment: Environment = Environment()) = GatewayConfig(
            host = environment.string("GATEWAY_HTTP_HOST", LOOPBACK),
            port = environment.port("GATEWAY_HTTP_PORT", 8480),
            catalogAddress = environment.string("CATALOG_ADDRESS", "$LOOPBACK:8481"),
            libraryAddress = environment.string("LIBRARY_ADDRESS", "$LOOPBACK:8482"),
        )
    }
}
