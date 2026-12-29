package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.common.TrustedProxies
import java.io.File

/**
 * @property host the address to listen on: `127.0.0.1` for this computer only, `0.0.0.0` for all networks
 * @property port the HTTP port to listen on, or 0 for a free port
 * @property catalogAddress `host:port` of the catalog service
 * @property libraryAddress `host:port` of the library service
 * @property publicUrl the address that the browser uses. With `https`, the session cookie is `Secure`. The invite links of
 * an instance without a domain start with it.
 * @property webDir the directory of the built web app, or `null` to serve only the API
 * @property federationAddress `host:port` of the federation service. Without this service, only the friends don't work.
 * @property syncAddress `host:port` of the service of the imports. Without this service, only the export of a reader with a room of books doesn't work.
 * @property trustedProxies the reverse proxies that can name the source of a request in `X-Forwarded-For`
 * @property recordRequestsPerSecond the books, films, series, and games that one account can write or change by hand in a second, for a longer
 * time. [AccountRequestLimits] permits more at once. `catalog` has the limit for a day.
 */
data class GatewayConfig(
    val host: String,
    val port: Int,
    val catalogAddress: String,
    val libraryAddress: String,
    val publicUrl: String = DEFAULT_PUBLIC_URL,
    val webDir: File? = null,
    val federationAddress: String = DEFAULT_FEDERATION_ADDRESS,
    val trustedProxies: TrustedProxies = TrustedProxies.NONE,
    val recordRequestsPerSecond: Int = DEFAULT_RECORD_REQUESTS_PER_SECOND,
    val syncAddress: String = DEFAULT_SYNC_ADDRESS,
) {
    companion object {
        private const val DEFAULT_PUBLIC_URL = "http://localhost:8480"
        private const val DEFAULT_FEDERATION_ADDRESS = "$LOOPBACK:8483"
        private const val DEFAULT_SYNC_ADDRESS = "$LOOPBACK:8485"
        private const val DEFAULT_RECORD_REQUESTS_PER_SECOND = 2
        private val RECORD_REQUESTS_PER_SECOND = 1..1_000

        fun fromEnvironment(environment: Environment = Environment()) = GatewayConfig(
            host = environment.string("GATEWAY_HTTP_HOST", LOOPBACK),
            port = environment.port("GATEWAY_HTTP_PORT", 8480),
            catalogAddress = environment.string("CATALOG_ADDRESS", "$LOOPBACK:8481"),
            libraryAddress = environment.string("LIBRARY_ADDRESS", "$LOOPBACK:8482"),
            publicUrl = publicUrl(environment),
            webDir = webDir(environment),
            federationAddress = environment.string("FEDERATION_ADDRESS", DEFAULT_FEDERATION_ADDRESS),
            trustedProxies = TrustedProxies.fromEnvironment("GATEWAY_TRUSTED_PROXIES", environment),
            recordRequestsPerSecond = recordRequestsPerSecond(environment),
            syncAddress = environment.string("SYNC_ADDRESS", DEFAULT_SYNC_ADDRESS),
        )

        private fun recordRequestsPerSecond(environment: Environment): Int {
            val text = environment.optional("GATEWAY_RECORD_REQUESTS_PER_SECOND") ?: return DEFAULT_RECORD_REQUESTS_PER_SECOND
            val range = RECORD_REQUESTS_PER_SECOND
            return text.trim().toIntOrNull()?.takeIf { it in range } ?: throw StartupException(
                "GATEWAY_RECORD_REQUESTS_PER_SECOND must be a number from ${range.first} to ${range.last}, but it is \"$text\".",
            )
        }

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
