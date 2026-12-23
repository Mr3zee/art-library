package io.github.mr3zee.artlibrary.allinone

import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpRequest.BodyPublishers
import java.net.http.HttpResponse
import java.net.http.HttpResponse.BodyHandlers

/** Sends requests without `GatewayClient`, for the parts of HTTP that the client hides: cookies, headers, and bytes. */
class RawBrowser(private val stack: RealStack) : AutoCloseable {
    private val http = HttpClient.newHttpClient()

    /** `name=value` of the last session cookie, or `null` after the gateway deleted it. */
    var cookie: String? = null
        private set

    fun get(path: String, vararg headers: Pair<String, String>) = send("GET", path, null, *headers)

    fun post(path: String, json: String, vararg headers: Pair<String, String>) =
        send("POST", path, json, "Content-Type" to "application/json", *headers)

    fun put(path: String, json: String) = send("PUT", path, json, "Content-Type" to "application/json")

    fun delete(path: String) = send("DELETE", path, null)

    private fun send(
        method: String,
        path: String,
        body: String?,
        vararg headers: Pair<String, String>,
    ): HttpResponse<ByteArray> {
        val request = HttpRequest.newBuilder(URI("${stack.url}$path"))
            .method(method, body?.let(BodyPublishers::ofString) ?: BodyPublishers.noBody())
        cookie?.let { request.header("Cookie", it) }
        for ((name, value) in headers) request.header(name, value)
        val response = http.send(request.build(), BodyHandlers.ofByteArray())
        response.header("Set-Cookie")?.let { text ->
            cookie = text.substringBefore(';').takeUnless { it.endsWith('=') }
        }
        return response
    }

    fun signIn(userName: String) {
        val response = post("/api/v1/auth/login", """{"userName":"$userName","password":"$PASSWORD"}""")
        check(response.statusCode() == 200) { "${response.statusCode()}: ${response.text}" }
    }

    override fun close() = http.close()
}

fun HttpResponse<*>.header(name: String): String? = headers().firstValue(name).orElse(null)

val HttpResponse<ByteArray>.text: String get() = body().decodeToString()
