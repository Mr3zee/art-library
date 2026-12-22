package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.client.auth.AuthApi
import io.github.mr3zee.artlibrary.client.auth.HttpAuthApi
import io.github.mr3zee.artlibrary.client.books.BooksApi
import io.github.mr3zee.artlibrary.client.books.HttpBooksApi
import io.github.mr3zee.artlibrary.client.library.HttpLibraryApi
import io.github.mr3zee.artlibrary.client.library.LibraryApi
import io.ktor.client.engine.HttpClientEngine

/**
 * HTTP client of the gateway.
 *
 * @param baseUrl scheme, host, and port of the gateway, for example `http://localhost:8480`
 * @param engine the HTTP engine, or `null` for the default engine of the platform
 */
class GatewayClient(baseUrl: String, engine: HttpClientEngine? = null) : GatewayApi, AutoCloseable {
    private val http = GatewayHttp(baseUrl, engine)

    override val auth: AuthApi = HttpAuthApi()
    override val library: LibraryApi = HttpLibraryApi()
    override val books: BooksApi = HttpBooksApi(http)

    override fun close() {
        http.close()
    }
}

/** WP4 replaces each call of this function with the HTTP request. */
internal fun notImplementedInWpc(): Nothing =
    throw GatewayException("This function of the HTTP client is not implemented in WPC.")
