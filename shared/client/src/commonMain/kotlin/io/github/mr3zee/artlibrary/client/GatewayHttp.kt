package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiError
import io.ktor.client.HttpClient
import io.ktor.client.HttpClientConfig
import io.ktor.client.call.NoTransformationFoundException
import io.ktor.client.call.body
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.plugins.timeout
import io.ktor.client.request.HttpRequestBuilder
import io.ktor.client.request.header
import io.ktor.client.request.preparePost
import io.ktor.client.request.request
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsChannel
import io.ktor.http.ContentDisposition
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.OutgoingContent
import io.ktor.http.contentType
import io.ktor.http.encodeURLPathPart
import io.ktor.http.isSuccess
import io.ktor.serialization.ContentConvertException
import io.ktor.serialization.kotlinx.json.json
import io.ktor.utils.io.readBuffer
import kotlin.time.Duration.Companion.minutes
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.io.readByteArray
import kotlinx.serialization.json.Json
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

/** The JSON format of the client. It accepts responses from a newer gateway. */
private val gatewayJson = Json {
    ignoreUnknownKeys = true
    // An unknown value of an enum becomes the default value of the property.
    coerceInputValues = true
}

/** The largest part of a download. */
private const val PART_BYTES = 64L * 1024

/** Sends requests to the gateway and turns every failure into a [GatewayException]. */
internal class GatewayHttp(
    private val baseUrl: String,
    engine: HttpClientEngine?,
    // The limits are longer than the limits of the gateway for a request, so that the user sees the error of the gateway.
    private val timeout: Duration = 15.seconds,
    private val uploadTimeout: Duration = 60.seconds,
    private val visitTimeout: Duration = 35.seconds,
    private val selfTestTimeout: Duration = 35.seconds,
    private val exportTimeout: Duration = 31.minutes,
) : AutoCloseable {
    private val client = if (engine == null) HttpClient { configure() } else HttpClient(engine) { configure() }

    private fun HttpClientConfig<*>.configure() {
        install(ContentNegotiation) { json(gatewayJson) }
        install(HttpTimeout) { requestTimeoutMillis = timeout.inWholeMilliseconds }
        storeCookies()
    }

    /** @param path the path after `/api/v1/`. An ID in it needs [pathPart]. */
    suspend inline fun <reified T> get(path: String, noinline configure: HttpRequestBuilder.() -> Unit = {}): T =
        send(HttpMethod.Get, path, configure) { it.body<T>() }

    /**
     * Gets the content, unless it still has the tag [known]. Then the gateway sends no body, and the result is `null`.
     *
     * @param result gets the body and its tag
     */
    suspend inline fun <reified T, R : Any> getUnlessKnown(path: String, known: String?, crossinline result: (T, String?) -> R): R? = send(
        HttpMethod.Get,
        path,
        configure = { known?.let { header(HttpHeaders.IfNoneMatch, it) } },
        isAnswer = { it.isSuccess() || known != null && it == HttpStatusCode.NotModified },
    ) { if (it.status == HttpStatusCode.NotModified) null else result(it.body<T>(), it.headers[HttpHeaders.ETag]) }

    suspend inline fun <reified T> post(path: String, noinline configure: HttpRequestBuilder.() -> Unit = {}): T =
        send(HttpMethod.Post, path, configure) { it.body<T>() }

    suspend inline fun <reified T> put(path: String, noinline configure: HttpRequestBuilder.() -> Unit = {}): T =
        send(HttpMethod.Put, path, configure) { it.body<T>() }

    suspend inline fun <reified T> delete(path: String, noinline configure: HttpRequestBuilder.() -> Unit = {}): T =
        send(HttpMethod.Delete, path, configure) { it.body<T>() }

    /** Gets the library of a friend. It can come from another instance, which takes longer than the other requests. */
    suspend inline fun <reified T> visit(path: String, noinline configure: HttpRequestBuilder.() -> Unit): T = get(path) {
        timeout { requestTimeoutMillis = visitTimeout.inWholeMilliseconds }
        configure()
    }

    /** Starts the self-test of the instance, which takes longer than the other requests. */
    suspend inline fun <reified T> selfTest(path: String): T = post(path) {
        timeout { requestTimeoutMillis = selfTestTimeout.inWholeMilliseconds }
    }

    /** Copies the cover of a friend. The gateway reads it from the other instance and converts it, so it takes as long as an upload. */
    suspend inline fun <reified T> copyCover(path: String): T = post(path) {
        timeout { requestTimeoutMillis = uploadTimeout.inWholeMilliseconds }
    }

    /** Sends a file, which can take longer than the other requests. */
    suspend inline fun <reified T> upload(path: String, content: OutgoingContent): T = post(path) {
        timeout { requestTimeoutMillis = uploadTimeout.inWholeMilliseconds }
        setBody(content)
    }

    /**
     * Gets a file while it arrives.
     *
     * @param receive gets each part, in the order of the file
     * @return the name of the file, or `null` without a name
     */
    suspend inline fun <reified T> download(path: String, body: T, noinline receive: (ByteArray) -> Unit): String? = failures { hasStatus ->
        client.preparePost("$baseUrl/api/v1/$path") {
            timeout { requestTimeoutMillis = exportTimeout.inWholeMilliseconds }
            jsonBody(body)
        }.execute { response ->
            hasStatus(response.status.value)
            if (!response.status.isSuccess()) throw response.toException()
            val content = response.bodyAsChannel()
            while (true) {
                val part = content.readBuffer(PART_BYTES).readByteArray()
                if (part.isEmpty()) break
                receive(part)
            }
            response.headers[HttpHeaders.ContentDisposition]?.let { ContentDisposition.parse(it).parameter(ContentDisposition.Parameters.FileName) }
        }
    }

    suspend fun <T> send(
        method: HttpMethod,
        path: String,
        configure: HttpRequestBuilder.() -> Unit,
        isAnswer: (HttpStatusCode) -> Boolean = { it.isSuccess() },
        read: suspend (HttpResponse) -> T,
    ): T = failures { hasStatus ->
        val response = client.request("$baseUrl/api/v1/$path") {
            this.method = method
            configure()
        }
        hasStatus(response.status.value)
        if (!isAnswer(response.status)) throw response.toException()
        read(response)
    }

    /** Turns each failure of [call] into a [GatewayException]. [call] tells the status when it is there. */
    private suspend fun <T> failures(call: suspend (hasStatus: (Int) -> Unit) -> T): T {
        var status: Int? = null
        try {
            return call { status = it }
        } catch (e: Throwable) {
            // On JavaScript, a network failure is an Error and not an Exception.
            if (e is GatewayException) throw e
            // A timeout while the client reads the body is a CancellationException too, but the caller is active.
            currentCoroutineContext().ensureActive()
            if (e is ContentConvertException || e is NoTransformationFoundException) {
                throw GatewayException("The client can't read the answer.", status, cause = e)
            }
            // Without the complete body, the client has no response, so there is no status.
            throw GatewayException("The client got no answer.", cause = e)
        }
    }

    override fun close() {
        client.close()
    }
}

/** Keeps the session cookie between the requests. A browser does it itself, and hides the cookie from the client. */
internal expect fun HttpClientConfig<*>.storeCookies()

internal inline fun <reified T> HttpRequestBuilder.jsonBody(body: T) {
    contentType(ContentType.Application.Json)
    setBody(body)
}

/** Encodes an ID for a path. */
internal fun pathPart(id: String): String = id.encodeURLPathPart()

private suspend fun HttpResponse.toException(): GatewayException {
    val error = try {
        body<ApiError>()
    } catch (_: Throwable) {
        currentCoroutineContext().ensureActive()
        // A proxy in front of the gateway can return a body that isn't JSON.
        null
    }
    return GatewayException(error?.message ?: "no readable error", status.value, error)
}
