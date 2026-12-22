package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiError
import io.ktor.client.HttpClient
import io.ktor.client.HttpClientConfig
import io.ktor.client.call.body
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.request.HttpRequestBuilder
import io.ktor.client.request.request
import io.ktor.client.statement.HttpResponse
import io.ktor.http.HttpMethod
import io.ktor.http.isSuccess
import io.ktor.serialization.kotlinx.json.json
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.Json
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

/** The JSON format of the client. It accepts responses from a newer gateway. */
private val gatewayJson = Json {
    ignoreUnknownKeys = true
    // An unknown value of an enum becomes the default value of the property.
    coerceInputValues = true
}

/** Sends requests to the gateway and turns every failure into a [GatewayException]. */
internal class GatewayHttp(
    private val baseUrl: String,
    engine: HttpClientEngine?,
    // Longer than the timeout of the gateway for a call to a service, so that the user sees the error of the gateway.
    private val timeout: Duration = 15.seconds,
) : AutoCloseable {
    private val client = if (engine == null) HttpClient { configure() } else HttpClient(engine) { configure() }

    private fun HttpClientConfig<*>.configure() {
        install(ContentNegotiation) { json(gatewayJson) }
        install(HttpTimeout) { requestTimeoutMillis = timeout.inWholeMilliseconds }
    }

    /** @param path the path after `/api/v1/` */
    suspend inline fun <reified T> get(path: String, noinline configure: HttpRequestBuilder.() -> Unit = {}): T =
        send(HttpMethod.Get, path, configure) { it.body<T>() }

    suspend fun <T> send(
        method: HttpMethod,
        path: String,
        configure: HttpRequestBuilder.() -> Unit,
        read: suspend (HttpResponse) -> T,
    ): T {
        var status: Int? = null
        try {
            val response = client.request("$baseUrl/api/v1/$path") {
                this.method = method
                configure()
            }
            status = response.status.value
            if (response.status.isSuccess()) return read(response)
            throw response.toException()
        } catch (e: Throwable) {
            // On JavaScript, a network failure is an Error and not an Exception.
            if (e is CancellationException || e is GatewayException) throw e
            val message = if (status == null) "The server doesn't answer. Check the connection."
            else "The answer of the server isn't readable."
            throw GatewayException(message, status, cause = e)
        }
    }

    override fun close() {
        client.close()
    }
}

private suspend fun HttpResponse.toException(): GatewayException {
    val error = try {
        body<ApiError>()
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        // A proxy in front of the gateway can return a body that isn't JSON.
        null
    }
    return GatewayException(error?.message ?: "The server returned the HTTP status $status.", status.value, error)
}
