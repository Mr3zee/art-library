package io.github.mr3zee.artlibrary.catalog.source

import io.github.mr3zee.artlibrary.domain.BookLimits
import io.ktor.client.HttpClient
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.UserAgent
import io.ktor.client.request.HttpRequestBuilder
import io.ktor.client.request.prepareGet
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsChannel
import io.ktor.http.HttpStatusCode
import io.ktor.utils.io.readBuffer
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.instrumentation.ktor.v3_0.KtorClientTelemetry
import kotlinx.io.readByteArray
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

/** The HTTP client for all sources. The caller limits the total time of its requests. */
internal class SourceHttp(engine: HttpClientEngine, userAgent: String, telemetry: OpenTelemetry) : AutoCloseable {
    private val client = HttpClient(engine) {
        install(UserAgent) { agent = userAgent }
        install(HttpTimeout) { connectTimeoutMillis = 3_000 }
        install(KtorClientTelemetry) { setOpenTelemetry(telemetry) }
    }

    /** Returns `null` for the status 404. */
    suspend fun getJson(url: String, configure: HttpRequestBuilder.() -> Unit = {}): JsonObject? =
        client.prepareGet(url, configure).execute { response ->
            if (response.status == HttpStatusCode.NotFound) return@execute null
            val text = response.content(MAX_JSON_BYTES).decodeToString()
            try {
                Json.parseToJsonElement(text) as? JsonObject ?: throw SourceException("The answer isn't a JSON object")
            } catch (e: SerializationException) {
                throw SourceException("The answer isn't JSON", e)
            }
        }

    /** Downloads an image. */
    suspend fun download(url: String): ByteArray =
        client.prepareGet(url).execute { it.content(BookLimits.COVER_MAX_BYTES) }

    private suspend fun HttpResponse.content(maxBytes: Int): ByteArray {
        if (status != HttpStatusCode.OK) throw SourceException("The answer has the status ${status.value}")
        val content = bodyAsChannel().readBuffer(maxBytes + 1L).readByteArray()
        if (content.size > maxBytes) throw SourceException("The answer has more than $maxBytes bytes")
        return content
    }

    override fun close() = client.close()

    private companion object {
        const val MAX_JSON_BYTES = 4 * 1024 * 1024
    }
}
