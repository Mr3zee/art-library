package io.github.mr3zee.artlibrary.catalog

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.StartupException
import java.nio.file.Path
import java.util.Properties
import kotlin.io.path.Path

/**
 * @property coverDir the directory of the cover files. The service creates it.
 * @property userAgent the name of this app in the requests to the sources
 * @property googleBooksApiKey without a key, the service doesn't use Google Books, because Google rejects
 * all requests without a key
 */
data class CatalogConfig(
    val grpc: GrpcServiceConfig,
    val coverDir: Path = Path(DEFAULT_COVER_DIR),
    val userAgent: String = defaultUserAgent,
    val googleBooksApiKey: String? = null,
) {
    init {
        // The HTTP client rejects such a header with an exception that has the value.
        checkHeader("CATALOG_USER_AGENT", userAgent)
        googleBooksApiKey?.let { checkHeader("CATALOG_GOOGLE_BOOKS_API_KEY", it) }
    }

    override fun toString(): String =
        "CatalogConfig(grpc=$grpc, coverDir=$coverDir, userAgent=$userAgent, " +
            "googleBooksApiKey=${if (googleBooksApiKey == null) "not set" else "set"})"

    companion object {
        fun fromEnvironment(environment: Environment = Environment()) = CatalogConfig(
            grpc = GrpcServiceConfig.fromEnvironment("catalog", defaultPort = 8481, environment),
            coverDir = Path(environment.string("CATALOG_COVER_DIR", DEFAULT_COVER_DIR)),
            userAgent = environment.string("CATALOG_USER_AGENT", defaultUserAgent),
            googleBooksApiKey = environment.optional("CATALOG_GOOGLE_BOOKS_API_KEY")?.trim(),
        )
    }
}

private fun checkHeader(variable: String, value: String) {
    if (value.any { it !in ' '..'~' }) {
        throw StartupException("$variable has a character that isn't valid in an HTTP header.")
    }
}

private const val DEFAULT_COVER_DIR = "./data/covers"

private val defaultUserAgent: String by lazy {
    val properties = Properties()
    CatalogConfig::class.java.getResourceAsStream("/catalog.properties").use(properties::load)
    "ArtLibrary/${properties.getProperty("version")}"
}
