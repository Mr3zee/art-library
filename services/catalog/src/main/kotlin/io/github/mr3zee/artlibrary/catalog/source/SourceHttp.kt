package io.github.mr3zee.artlibrary.catalog.source

import io.github.mr3zee.artlibrary.catalog.core.BackgroundWork
import io.github.mr3zee.artlibrary.common.BOOK_SOURCE_ATTRIBUTE
import io.github.mr3zee.artlibrary.common.withoutPropagation
import io.github.mr3zee.artlibrary.domain.BookLimits
import io.ktor.client.HttpClient
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.UserAgent
import io.ktor.client.request.header
import io.ktor.client.request.prepareGet
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsChannel
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.URLBuilder
import io.ktor.http.URLParserException
import io.ktor.http.URLProtocol
import io.ktor.http.Url
import io.ktor.http.takeFrom
import io.ktor.utils.io.readBuffer
import io.opentelemetry.api.OpenTelemetry
import io.opentelemetry.instrumentation.ktor.v3_0.KtorClientTelemetry
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.io.readByteArray
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlin.time.Duration.Companion.seconds

/**
 * The HTTP client for all sources. The caller limits the total time of its requests.
 *
 * The addresses of covers and of redirects come from the sources, so the client checks each address before
 * the request. Without the check, wrong data in a source could send requests into the network of the instance.
 *
 * @param openLibraryLimit the limit for the requests to openlibrary.org
 */
internal class SourceHttp(
    engine: HttpClientEngine,
    userAgent: String,
    telemetry: OpenTelemetry,
    private val openLibraryLimit: RateLimit,
) : AutoCloseable {
    private val client = HttpClient(engine) {
        followRedirects = false
        install(UserAgent) { agent = userAgent }
        install(HttpTimeout) { connectTimeoutMillis = 3_000 }
        install(KtorClientTelemetry) {
            setOpenTelemetry(telemetry.withoutPropagation())
            attributesExtractor { onStart { attributes.put(BOOK_SOURCE_ATTRIBUTE, sourceName(request.url.host)) } }
        }
    }

    /** Follows only redirects to the same host. Returns `null` for the status 404. */
    suspend fun getJson(
        url: String,
        parameters: Map<String, Any> = emptyMap(),
        headers: Map<String, String> = emptyMap(),
    ): JsonObject? {
        val start = URLBuilder(url).apply {
            for ((name, value) in parameters) this.parameters.append(name, value.toString())
        }.build()
        return get(start, headers, isAllowedHost = { it == start.host }) { response ->
            if (response.status == HttpStatusCode.NotFound) return@get null
            val text = response.content(MAX_JSON_BYTES).decodeToString()
            try {
                Json.parseToJsonElement(text) as? JsonObject ?: throw SourceException("The answer isn't a JSON object")
            } catch (e: SerializationException) {
                throw SourceException("The answer isn't JSON", e)
            }
        }
    }

    /** Downloads a cover from one of the cover hosts of the sources. */
    suspend fun downloadCover(url: String): ByteArray =
        get(parse { Url(url) }, emptyMap(), ::isCoverHost) { it.content(BookLimits.COVER_MAX_BYTES) }

    private suspend fun <T> get(
        start: Url,
        headers: Map<String, String>,
        isAllowedHost: (String) -> Boolean,
        read: suspend (HttpResponse) -> T,
    ): T {
        var url = start
        repeat(MAX_REDIRECTS + 1) {
            if (!url.isPlainHttps() || !isAllowedHost(url.host)) {
                throw SourceRejectedException("An address at the host ${url.host} isn't allowed")
            }
            if (url.host == OPEN_LIBRARY_HOST) waitForOpenLibrary()
            var result: Result<T>? = null
            client.prepareGet(url) { for ((name, value) in headers) header(name, value) }.execute { response ->
                val location = response.headers[HttpHeaders.Location]
                if (response.status in REDIRECTS && location != null) {
                    url = parse { URLBuilder(url).apply { parameters.clear() }.takeFrom(location).build() }
                } else {
                    result = Result.success(read(response))
                }
            }
            result?.let { return it.getOrThrow() }
        }
        throw SourceRejectedException("An address at the host ${start.host} has too many redirects")
    }

    private suspend fun waitForOpenLibrary() =
        if (currentCoroutineContext()[BackgroundWork] == null) openLibraryLimit.acquire()
        else openLibraryLimit.acquireWhenIdle()

    private fun parse(block: () -> Url): Url = try {
        block()
    } catch (e: URLParserException) {
        throw SourceRejectedException("The address isn't valid", e)
    }

    private fun Url.isPlainHttps() = protocol == URLProtocol.HTTPS && port == 443 && user == null && password == null

    private suspend fun HttpResponse.content(maxBytes: Int): ByteArray {
        if (status != HttpStatusCode.OK) {
            // The header can also have a date. The pause without the header is long enough then.
            throw SourceStatusException(status.value, headers[HttpHeaders.RetryAfter]?.toLongOrNull()?.seconds)
        }
        val content = bodyAsChannel().readBuffer(maxBytes + 1L).readByteArray()
        if (content.size > maxBytes) throw SourceRejectedException("The answer has more than $maxBytes bytes")
        return content
    }

    override fun close() = client.close()

    companion object {
        const val MAX_JSON_BYTES = 4 * 1024 * 1024
        private const val MAX_REDIRECTS = 5
        private const val OPEN_LIBRARY_HOST = "openlibrary.org"
        private val REDIRECTS = setOf(
            HttpStatusCode.MovedPermanently, HttpStatusCode.Found, HttpStatusCode.SeeOther,
            HttpStatusCode.TemporaryRedirect, HttpStatusCode.PermanentRedirect,
        )

        // covers.openlibrary.org redirects to archive.org, and that redirects to a server such as
        // ia800603.us.archive.org.
        private val COVER_HOSTS = setOf("covers.openlibrary.org", "archive.org", "books.google.com")

        /** The covers come from many hosts, so the name doesn't have the host. */
        private fun sourceName(host: String) = when {
            host == OPEN_LIBRARY_HOST -> "open_library"
            host == "www.googleapis.com" -> "google_books"
            isCoverHost(host) -> "covers"
            else -> "other"
        }

        private fun isCoverHost(host: String) = host in COVER_HOSTS || host.endsWith(".us.archive.org")
    }
}
