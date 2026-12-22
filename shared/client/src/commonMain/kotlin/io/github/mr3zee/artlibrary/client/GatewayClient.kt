package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.BookEdition
import io.github.mr3zee.artlibrary.api.BookLookupResponse
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.request.get
import io.ktor.client.request.parameter
import io.ktor.client.statement.HttpResponse
import io.ktor.http.isSuccess
import io.ktor.serialization.kotlinx.json.json
import kotlinx.coroutines.CancellationException

/**
 * HTTP client of the gateway.
 *
 * @param baseUrl scheme, host, and port of the gateway, for example `http://localhost:8480`
 * @param engine the HTTP engine, or `null` for the default engine of the platform
 */
class GatewayClient(private val baseUrl: String, engine: HttpClientEngine? = null) : AutoCloseable {
    private val http = if (engine == null) HttpClient { install(ContentNegotiation) { json() } }
    else HttpClient(engine) { install(ContentNegotiation) { json() } }

    /** @throws GatewayException when the gateway returns an error */
    suspend fun lookupBook(isbn: String): BookEdition {
        val response = http.get("$baseUrl/api/v1/books/lookup") { parameter("isbn", isbn) }
        if (!response.status.isSuccess()) throw response.toException()
        return response.body<BookLookupResponse>().edition
    }

    override fun close() {
        http.close()
    }
}

/** @property error the error from the gateway, or `null` when the response has no readable error body */
class GatewayException(val status: Int, val error: ApiError?) :
    Exception(error?.message ?: "The gateway returned the HTTP status $status.")

private suspend fun HttpResponse.toException(): GatewayException {
    val error = try {
        body<ApiError>()
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        // A proxy in front of the gateway can return a body that isn't JSON.
        null
    }
    return GatewayException(status.value, error)
}
