package io.github.mr3zee.artlibrary.gateway.covers

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.CoverSize
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.domain.BookLimits
import io.github.mr3zee.artlibrary.gateway.ApiException
import io.github.mr3zee.artlibrary.gateway.badRequest
import io.github.mr3zee.artlibrary.gateway.books.toApi
import io.github.mr3zee.artlibrary.gateway.checkContentType
import io.github.mr3zee.artlibrary.gateway.defaultMessage
import io.github.mr3zee.artlibrary.gateway.grpcCall
import io.github.mr3zee.artlibrary.gateway.grpcStream
import io.github.mr3zee.artlibrary.gateway.isBodyIncomplete
import io.github.mr3zee.artlibrary.gateway.receiveWithin
import io.github.mr3zee.artlibrary.gateway.setRequestLimit
import io.github.mr3zee.artlibrary.gateway.timeLimits
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.install
import io.ktor.server.plugins.bodylimit.RequestBodyLimit
import io.ktor.server.request.receive
import io.ktor.server.response.header
import io.ktor.server.response.respond
import io.ktor.server.response.respondBytesWriter
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.route
import io.ktor.server.util.getOrFail
import io.ktor.utils.io.writeFully
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode

private val uploadTypes = BookLimits.COVER_CONTENT_TYPES.map(ContentType::parse).toTypedArray()

private val SIZES = mapOf("small" to CoverSize.SMALL, "medium" to CoverSize.MEDIUM, "large" to CoverSize.LARGE)

/** The format of a key in `catalog.proto`. It is safe in a header. */
private val KEY = Regex("[A-Za-z0-9_-]+")

internal fun Route.coverRoutes(catalog: CatalogService) {
    route("/covers") {
        install(RequestBodyLimit) { bodyLimit { BookLimits.COVER_MAX_BYTES.toLong() } }

        post {
            val limits = call.application.timeLimits
            setRequestLimit(limits.upload)
            val type = call.checkContentType(*uploadTypes)
            val bytes = call.receiveWithin(limits.uploadBody) { call.receive<ByteArray>() }
            if (call.isBodyIncomplete) badRequest("The upload isn't complete.")
            val response = grpcCall(mapOf(GrpcStatusCode.INVALID_ARGUMENT to ApiErrorCode.INVALID_COVER)) {
                catalog.uploadCover(
                    UploadCoverRequest {
                        content = ByteString(bytes)
                        contentType = type.toString()
                    },
                )
            }
            call.respond(HttpStatusCode.Created, response.cover.toApi())
        }
        get("/{key}") {
            val sizeName = call.request.queryParameters["size"] ?: "large"
            val size = SIZES[sizeName] ?: badRequest("The size of a cover is small, medium, or large.")
            val key = call.parameters.getOrFail("key")
            if (!KEY.matches(key)) {
                throw ApiException(
                    HttpStatusCode.NotFound,
                    ApiErrorCode.NOT_FOUND,
                    defaultMessage(ApiErrorCode.NOT_FOUND),
                )
            }
            // A key and a size always give the same content, so a client that has the tag has the current content.
            val tag = "\"$key-$sizeName\""
            if (call.hasCopyOf(tag)) {
                call.addCacheHeaders(tag)
                call.respond(HttpStatusCode.NotModified)
            } else {
                call.respondCover(catalog, key, size, tag)
            }
        }
    }
}

private fun ApplicationCall.hasCopyOf(tag: String): Boolean =
    request.headers.getAll(HttpHeaders.IfNoneMatch).orEmpty()
        .flatMap { it.split(',') }
        .any { it.trim().removePrefix("W/") == tag }

private fun ApplicationCall.addCacheHeaders(tag: String) {
    response.header(HttpHeaders.CacheControl, "private, max-age=31536000, immutable")
    response.header(HttpHeaders.ETag, tag)
}

private suspend fun ApplicationCall.respondCover(catalog: CatalogService, key: String, coverSize: CoverSize, tag: String) {
    val request = ReadCoverRequest {
        coverKey = key
        size = coverSize
    }
    grpcStream(catalog.readCover(request)) { next ->
        val header = (next()?.part as? ReadCoverResponse.Part.Header)?.value
            ?: error("The first message of the cover $key isn't the header.")
        val type = ContentType.parse(header.contentType)
        // A catalog of an older version ignores the size and sends no width.
        val isFallback = header.fallback || (coverSize != CoverSize.LARGE && header.width == 0)
        if (isFallback) {
            // The next request can get the smaller image, so this one has no tag.
            response.header(HttpHeaders.CacheControl, "private, max-age=60")
        } else {
            addCacheHeaders(tag)
        }
        respondBytesWriter(type, contentLength = header.totalBytes) {
            var sent = 0L
            while (true) {
                val message = next() ?: break
                val chunk = (message.part as? ReadCoverResponse.Part.Chunk)?.value
                    ?: error("The cover $key has a message without a chunk.")
                sent += chunk.size
                check(sent <= header.totalBytes) { "The cover $key is larger than ${header.totalBytes} bytes." }
                writeFully(chunk.toByteArray())
                flush()
            }
            check(sent == header.totalBytes) { "The cover $key has $sent of ${header.totalBytes} bytes." }
        }
    }
}
