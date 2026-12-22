package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.StartupException
import java.io.File

/**
 * @property host the address to listen on: `127.0.0.1` for this computer only, `0.0.0.0` for all networks
 * @property port the HTTP port to listen on, or 0 for a free port
 * @property catalogAddress `host:port` of the catalog service
 * @property libraryAddress `host:port` of the library service
 * @property publicUrl the address that the browser uses. With `https`, the session cookie is `Secure`.
 * @property webDir the directory of the built web app, or `null` to serve only the API
 */
data class GatewayConfig(
    val host: String,
    val port: Int,
    val catalogAddress: String,
    val libraryAddress: String,
    val publicUrl: String = DEFAULT_PUBLIC_URL,
    val webDir: File? = null,
) {
    companion object {
        private const val DEFAULT_PUBLIC_URL = "http://localhost:8480"

        fun fromEnvironment(environment: Environment = Environment()) = GatewayConfig(
            host = environment.string("GATEWAY_HTTP_HOST", LOOPBACK),
            port = environment.port("GATEWAY_HTTP_PORT", 8480),
            catalogAddress = environment.string("CATALOG_ADDRESS", "$LOOPBACK:8481"),
            libraryAddress = environment.string("LIBRARY_ADDRESS", "$LOOPBACK:8482"),
            publicUrl = publicUrl(environment),
            webDir = webDir(environment),
        )

        private fun publicUrl(environment: Environment): String {
            val url = environment.string("GATEWAY_PUBLIC_URL", DEFAULT_PUBLIC_URL)
            if (listOf("http://", "https://").none { url.startsWith(it, ignoreCase = true) }) {
                throw StartupException("GATEWAY_PUBLIC_URL must start with http:// or https://, but it is \"$url\".")
            }
            return url
        }

        private fun webDir(environment: Environment): File? = environment.optional("GATEWAY_WEB_DIR")?.let {
            val dir = File(it)
            if (!dir.resolve(WEB_INDEX).isFile) {
                throw StartupException("GATEWAY_WEB_DIR must be a directory with the file $WEB_INDEX, but it is \"$it\".")
            }
            dir
        }
    }
}
