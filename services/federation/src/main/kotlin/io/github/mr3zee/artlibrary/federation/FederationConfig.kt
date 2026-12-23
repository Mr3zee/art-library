package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.validateInstanceDomain
import io.github.mr3zee.artlibrary.federation.instance.FederationMode

/**
 * @property libraryAddress `host:port` of the library service
 * @property catalogAddress `host:port` of the catalog service
 * @property domain the domain of this instance, or `null` for an instance without contact to other ones. The database
 *   keeps the first domain, and the service doesn't start with another one.
 * @property firstMode the mode for the first start with a domain. Later, the mode is in the database.
 */
data class FederationConfig(
    val grpc: GrpcServiceConfig,
    val libraryAddress: String = "$LOOPBACK:8482",
    val catalogAddress: String = "$LOOPBACK:8481",
    val domain: String? = null,
    val firstMode: FederationMode = FederationMode.OPEN,
) {
    companion object {
        fun fromEnvironment(environment: Environment = Environment()): FederationConfig {
            val default = FederationConfig(GrpcServiceConfig.fromEnvironment("federation", defaultPort = 8483, environment))
            return default.copy(
                libraryAddress = environment.string("LIBRARY_ADDRESS", default.libraryAddress),
                catalogAddress = environment.string("CATALOG_ADDRESS", default.catalogAddress),
                domain = environment.optional("FEDERATION_DOMAIN")?.let(::parseDomain),
                firstMode = environment.optional("FEDERATION_MODE")?.let(::parseMode) ?: default.firstMode,
            )
        }

        private fun parseDomain(text: String): String = when (val result = validateInstanceDomain(text)) {
            is Validation.Valid -> result.value
            is Validation.Invalid -> throw StartupException("FEDERATION_DOMAIN isn't valid: \"$text\". ${result.message}")
        }

        private fun parseMode(text: String): FederationMode =
            FederationMode.entries.find { it.name.equals(text, ignoreCase = true) }
                ?: throw StartupException("FEDERATION_MODE must be off, open, or allowlist, but it is \"$text\".")
    }
}
