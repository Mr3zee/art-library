package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.client.books.BooksApi
import io.github.mr3zee.artlibrary.client.books.HttpBooksApi
import io.ktor.client.engine.HttpClientEngine

/**
 * HTTP client of the gateway. Each feature has its own API, which throws a [GatewayException] when a call fails.
 *
 * @param baseUrl scheme, host, and port of the gateway, for example `http://localhost:8480`
 * @param engine the HTTP engine, or `null` for the default engine of the platform
 */
class GatewayClient(baseUrl: String, engine: HttpClientEngine? = null) : AutoCloseable {
    private val http = GatewayHttp(baseUrl, engine)

    val books: BooksApi = HttpBooksApi(http)

    override fun close() {
        http.close()
    }
}
