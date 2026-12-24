package io.github.mr3zee.artlibrary.gateway

import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.install
import io.ktor.server.plugins.compression.Compression
import io.ktor.server.plugins.compression.CompressionConfig
import io.ktor.server.plugins.compression.condition
import io.ktor.server.plugins.compression.gzip
import io.ktor.server.plugins.compression.matchContentType
import io.ktor.server.plugins.compression.minimumSize
import io.ktor.server.request.httpVersion
import io.ktor.util.AttributeKey

/** A smaller answer fits into one packet of the network with its headers, so the compression saves no time. */
private const val MIN_COMPRESSED_BYTES = 1_024L

private val mayCompressKey = AttributeKey<Unit>("MayCompress")

/**
 * Compresses the answers of the calls with [allowCompression], and no others.
 *
 * The size of a compressed answer tells which texts in it are equal (the attack BREACH). So a route must ask for the compression, and a
 * new route with a secret stays without it.
 */
internal fun Application.installCompression() = install(Compression) {
    // The default also decodes the bodies of requests. Then a small body can become larger than the limit of the route.
    mode = CompressionConfig.Mode.CompressResponse
    gzip()
    condition { mayCompressKey in attributes }
    // A range of a compressed answer isn't the range that the client asks for.
    condition { HttpHeaders.Range !in request.headers }
    // A compressed answer has no length, and HTTP/1.0 has no chunks. Some proxies use it by default.
    condition { request.httpVersion != "HTTP/1.0" }
    minimumSize(MIN_COMPRESSED_BYTES)
    // Images and fonts are compressed already.
    matchContentType(
        ContentType.Application.Json,
        ContentType.Application.JavaScript,
        ContentType.Text.Any,
        ContentType.Image.SVG,
    )
}

/**
 * Compresses the answer when the client accepts it. Only for an answer without a secret, such as a code, a link, or a token. The answer also
 * must not repeat a text of the request.
 */
internal fun ApplicationCall.allowCompression() = attributes.put(mayCompressKey, Unit)
