package io.github.mr3zee.artlibrary.federation

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.StartupException
import io.github.mr3zee.artlibrary.common.TrustedProxies
import io.github.mr3zee.artlibrary.common.federation.FederationDomain
import io.github.mr3zee.artlibrary.common.federation.Network
import io.github.mr3zee.artlibrary.domain.Validation
import io.github.mr3zee.artlibrary.domain.validateInstanceDomain
import io.github.mr3zee.artlibrary.federation.instance.FederationMode
import io.github.mr3zee.artlibrary.federation.instance.PublicEndpoint
import java.io.IOException
import java.nio.file.Files
import java.nio.file.Path
import java.security.cert.CertificateException
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import kotlin.io.path.Path
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

/**
 * @property libraryAddress `host:port` of the library service
 * @property catalogAddress `host:port` of the catalog service
 * @property syncAddress `host:port` of the service of the imports. This service calls it only for the deletion of an account.
 * @property domain the domain of this instance, or `null` for an instance without contact to other ones. The database
 *   keeps the first domain, and the service doesn't start with another one.
 * @property firstMode the mode for the first start with a domain. Later, the mode is in the database. By default, the domain only prepares the
 *   instance, and the administrator turns the contact on.
 * @property visitMemoryMib the memory in MiB for the pages of all visits together. One page starts with 8 MiB.
 * @property visitMaxWait the longest time that a visit waits for its memory. It has no environment variable.
 * @property publicEndpoint the address of the interface for other instances in the document. `null`: port 443 of [domain].
 * @property keyFile the file with the private key of the instance. The service creates it at the first start with a domain.
 * @property externalHost the address to listen on for other instances. The service opens this port only with a domain.
 * @property externalPort 0 for a free port
 * @property trustedProxies only the addresses of the reverse proxy. The header `X-Forwarded-For` of all others doesn't count.
 * @property hasSourceLimits `false` when a tunnel hides the addresses of all callers
 * @property allowsPrivateAddresses for tests and for a private network
 * @property isWebAppPublic the administrator wants the web app on the public address. It only changes the result of the self-test.
 * @property extraAuthorities certificate authorities in addition to the ones of the JDK
 */
data class FederationConfig(
    val grpc: GrpcServiceConfig,
    val libraryAddress: String = "$LOOPBACK:8482",
    val catalogAddress: String = "$LOOPBACK:8481",
    val domain: String? = null,
    val firstMode: FederationMode = FederationMode.OFF,
    val visitMemoryMib: Int = 64,
    val visitMaxWait: Duration = 10.seconds,
    val publicEndpoint: PublicEndpoint? = null,
    val keyFile: Path = Path("./data/federation/instance.key"),
    val externalHost: String = LOOPBACK,
    val externalPort: Int = 8484,
    val trustedProxies: List<Network> = emptyList(),
    val hasSourceLimits: Boolean = true,
    val allowsPrivateAddresses: Boolean = false,
    val isWebAppPublic: Boolean = false,
    val extraAuthorities: List<X509Certificate> = emptyList(),
    val syncAddress: String = "$LOOPBACK:8485",
) {
    companion object {
        private const val HTTPS_PORT = 443
        private val MEMORY_MIB = 16..65_536

        fun fromEnvironment(environment: Environment = Environment()): FederationConfig {
            val default = FederationConfig(GrpcServiceConfig.fromEnvironment("federation", defaultPort = 8483, environment))
            return default.copy(
                libraryAddress = environment.string("LIBRARY_ADDRESS", default.libraryAddress),
                catalogAddress = environment.string("CATALOG_ADDRESS", default.catalogAddress),
                syncAddress = environment.string("SYNC_ADDRESS", default.syncAddress),
                domain = environment.optional("FEDERATION_DOMAIN")?.let(::parseDomain),
                firstMode = environment.optional("FEDERATION_MODE")?.let(::parseMode) ?: default.firstMode,
                visitMemoryMib = environment.optional("FEDERATION_VISIT_MEMORY_MIB")?.let(::parseMemory) ?: default.visitMemoryMib,
                publicEndpoint = environment.optional("FEDERATION_PUBLIC_ENDPOINT")?.let(::parseEndpoint),
                keyFile = environment.optional("FEDERATION_KEY_FILE")?.let(::Path) ?: default.keyFile,
                externalHost = environment.string("FEDERATION_EXTERNAL_HOST", default.externalHost),
                externalPort = environment.port("FEDERATION_EXTERNAL_PORT", default.externalPort),
                trustedProxies = TrustedProxies.networksFromEnvironment("FEDERATION_TRUSTED_PROXIES", environment),
                hasSourceLimits = environment.optional("FEDERATION_SOURCE_LIMITS")
                    ?.let { parseSwitch("FEDERATION_SOURCE_LIMITS", it, "on", "off") } ?: default.hasSourceLimits,
                allowsPrivateAddresses = environment.optional("FEDERATION_ALLOW_PRIVATE_ADDRESSES")
                    ?.let { parseSwitch("FEDERATION_ALLOW_PRIVATE_ADDRESSES", it, "true", "false") } ?: default.allowsPrivateAddresses,
                isWebAppPublic = environment.optional("WEB_APP_PUBLIC")?.let { parseSwitch("WEB_APP_PUBLIC", it, "true", "false") }
                    ?: default.isWebAppPublic,
                extraAuthorities = environment.optional("FEDERATION_CA_FILE")?.let(::readCertificates).orEmpty(),
            )
        }

        private fun parseDomain(text: String): String = when (val result = validateInstanceDomain(text)) {
            is Validation.Valid -> FederationDomain.parse(result.value)?.toString()
                ?: throw StartupException("FEDERATION_DOMAIN isn't valid: \"$text\". Its last part must start with a letter.")

            is Validation.Invalid -> throw StartupException("FEDERATION_DOMAIN isn't valid: \"$text\". A domain has only lowercase letters from a to z, digits, hyphens, and dots, for example books.example.")
        }

        private fun parseEndpoint(text: String): PublicEndpoint {
            val host = FederationDomain.parse(text.substringBefore(':'))
            val port = if (':' in text) text.substringAfter(':').toIntOrNull() else HTTPS_PORT
            // Other instances call no other port.
            if (host == null || port == null || port != HTTPS_PORT && port !in 1_024..65_535) {
                throw StartupException(
                    "FEDERATION_PUBLIC_ENDPOINT must be a host with the port 443 or a port from 1024 to 65535, for example " +
                        "books.example.org:443, but it is \"$text\".",
                )
            }
            return PublicEndpoint(host, port)
        }

        private fun parseSwitch(name: String, text: String, on: String, off: String): Boolean = when (text) {
            on -> true
            off -> false
            else -> throw StartupException("$name must be $on or $off, but it is \"$text\".")
        }

        private fun readCertificates(file: String): List<X509Certificate> = try {
            Files.newInputStream(Path(file)).use { CertificateFactory.getInstance("X.509").generateCertificates(it) }
                .map { it as X509Certificate }.ifEmpty { throw CertificateException("The file has no certificate") }
        } catch (e: IOException) {
            throw StartupException("Can't read the file $file in FEDERATION_CA_FILE: $e", e)
        } catch (e: CertificateException) {
            throw StartupException("The file $file in FEDERATION_CA_FILE has no valid certificate: ${e.message}", e)
        }

        private fun parseMemory(text: String): Int = text.toIntOrNull()?.takeIf { it in MEMORY_MIB }
            ?: throw StartupException("FEDERATION_VISIT_MEMORY_MIB must be a number from 16 to 65536, but it is \"$text\".")

        private fun parseMode(text: String): FederationMode =
            FederationMode.entries.find { it.name.equals(text, ignoreCase = true) }
                ?: throw StartupException("FEDERATION_MODE must be off, open, or allowlist, but it is \"$text\".")
    }
}
