package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.validateInstanceDomain
import io.github.mr3zee.artlibrary.federation.instance.FederationMode
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

/**
 * @property libraryAddress `host:port` of the library service
 * @property catalogAddress `host:port` of the catalog service
 * @property domain the domain of this instance, or `null` for an instance without contact to other ones. The database
 *   keeps the first domain, and the service doesn't start with another one.
 * @property firstMode the mode for the first start with a domain. Later, the mode is in the database.
 * @property visitMemoryMib the memory in MiB for the answers of all visits together. One visit starts with 64 MiB.
 * @property visitMaxWait the longest time that a visit waits for its memory. It has no environment variable.
 */
data class FederationConfig(
    val grpc: GrpcServiceConfig,
    val libraryAddress: String = "$LOOPBACK:8482",
    val catalogAddress: String = "$LOOPBACK:8481",
    val domain: String? = null,
    val firstMode: FederationMode = FederationMode.OPEN,
    val visitMemoryMib: Int = 256,
    val visitMaxWait: Duration = 10.seconds,
) {
    companion object {
        private val MEMORY_MIB = 64..65_536

        fun fromEnvironment(environment: Environment = Environment()): FederationConfig {
            val default = FederationConfig(GrpcServiceConfig.fromEnvironment("federation", defaultPort = 8483, environment))
            return default.copy(
                libraryAddress = environment.string("LIBRARY_ADDRESS", default.libraryAddress),
                catalogAddress = environment.string("CATALOG_ADDRESS", default.catalogAddress),
                domain = environment.optional("FEDERATION_DOMAIN")?.let(::parseDomain),
                firstMode = environment.optional("FEDERATION_MODE")?.let(::parseMode) ?: default.firstMode,
                visitMemoryMib = environment.optional("FEDERATION_VISIT_MEMORY_MIB")?.let(::parseMemory) ?: default.visitMemoryMib,
            )
        }

        private fun parseDomain(text: String): String = when (val result = validateInstanceDomain(text)) {
            is Validation.Valid -> result.value
            is Validation.Invalid -> throw StartupException("FEDERATION_DOMAIN isn't valid: \"$text\". ${result.message}")
        }

        private fun parseMemory(text: String): Int = text.toIntOrNull()?.takeIf { it in MEMORY_MIB }
            ?: throw StartupException("FEDERATION_VISIT_MEMORY_MIB must be a number from 64 to 65536, but it is \"$text\".")

        private fun parseMode(text: String): FederationMode =
            FederationMode.entries.find { it.name.equals(text, ignoreCase = true) }
                ?: throw StartupException("FEDERATION_MODE must be off, open, or allowlist, but it is \"$text\".")
    }
}
