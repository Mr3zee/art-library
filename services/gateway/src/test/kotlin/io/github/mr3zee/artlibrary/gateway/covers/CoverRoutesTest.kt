package io.github.mr3zee.artlibrary.gateway.covers

import io.github.mr3zee.artlibrary.api.ApiError
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.ApiErrorReason
import io.github.mr3zee.artlibrary.api.ApiErrorValues
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.Cover
import io.github.mr3zee.artlibrary.catalog.v1.CoverHeader
import io.github.mr3zee.artlibrary.catalog.v1.CoverSize
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.gateway.ACCOUNT_ID
import io.github.mr3zee.artlibrary.gateway.AccountRequestLimits
import io.github.mr3zee.artlibrary.gateway.assertError
import io.github.mr3zee.artlibrary.gateway.assertErrors
import io.github.mr3zee.artlibrary.gateway.read
import io.github.mr3zee.artlibrary.gateway.signedIn
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.github.mr3zee.artlibrary.gateway.unused
import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsBytes
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.OutgoingContent
import io.ktor.http.contentLength
import io.ktor.http.contentType
import io.ktor.utils.io.ByteWriteChannel
import io.ktor.utils.io.writeFully
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TestTimeSource

private const val LIMIT = 2 * 1024 * 1024

internal fun coverHeader(
    size: Long,
    type: String = "image/png",
    isFallback: Boolean = false,
    imageWidth: Int = 2,
) = ReadCoverResponse {
    part = ReadCoverResponse.Part.Header(
        CoverHeader {
            contentType = type
            totalBytes = size
            fallback = isFallback
            width = imageWidth
        },
    )
}

/** The cover with the key `k` in the API. */
internal val apiCover = RecordCover(
    key = "k",
    coverUrl = "/api/v1/covers/k",
    width = 2,
    height = 3,
    dominantColors = listOf("#112233"),
    smallUrl = "/api/v1/covers/k?size=small",
    mediumUrl = "/api/v1/covers/k?size=medium",
)

internal fun coverChunk(bytes: ByteArray) = ReadCoverResponse { part = ReadCoverResponse.Part.Chunk(ByteString(bytes)) }

class CoverRoutesTest {
    private class FakeCatalog(private val cover: Flow<ReadCoverResponse> = flow {}) : CatalogService by unused() {
        val keys = mutableListOf<String>()
        val sizes = mutableListOf<CoverSize>()
        val uploads = mutableListOf<UploadCoverRequest>()
        var failure: GrpcStatusCode? = null

        override fun readCover(message: ReadCoverRequest): Flow<ReadCoverResponse> {
            keys += message.coverKey
            sizes += message.size
            return cover
        }

        override suspend fun uploadCover(message: UploadCoverRequest): UploadCoverResponse {
            uploads += message
            failure?.let { throw it.asException("text") }
            return UploadCoverResponse {
                cover = Cover {
                    key = "k"
                    width = 2
                    height = 3
                    dominantColors = listOf("#112233")
                }
            }
        }
    }

    private suspend fun HttpClient.cover(key: String, tag: String? = null) = get("/api/v1/covers/$key") {
        signedIn()
        tag?.let { header(HttpHeaders.IfNoneMatch, it) }
    }

    private suspend fun HttpClient.upload(content: Any, type: ContentType? = ContentType.Image.PNG): HttpResponse =
        post("/api/v1/covers") {
            signedIn()
            type?.let { contentType(it) }
            setBody(content)
        }

    @Test
    fun streamsCover() {
        val content = ByteArray(150_000) { it.toByte() }
        val catalog = FakeCatalog(
            flow {
                emit(coverHeader(content.size.toLong()))
                content.asList().chunked(65_536).forEach { emit(coverChunk(it.toByteArray())) }
            },
        )
        testGateway(catalog) {
            val response = client.cover("Ab_-1")
            assertEquals(HttpStatusCode.OK, response.status)
            assertContentEquals(content, response.bodyAsBytes())
            assertEquals(ContentType.Image.PNG, response.contentType())
            assertEquals(content.size.toLong(), response.contentLength())
            assertEquals(
                listOf("private, max-age=31536000, immutable"),
                response.headers.getAll(HttpHeaders.CacheControl),
            )
            assertEquals("\"Ab_-1-large\"", response.headers[HttpHeaders.ETag])
            assertEquals(listOf("nosniff"), response.headers.getAll("X-Content-Type-Options"))
            assertEquals(listOf("Ab_-1"), catalog.keys)
        }
    }

    @Test
    fun hasNoBodyWhenClientHasTheCover() = testGateway {
        for (tag in listOf("\"k-large\"", "W/\"k-large\"", "\"other\", \"k-large\"")) {
            val response = client.cover("k", tag)
            assertEquals(HttpStatusCode.NotModified, response.status)
            assertEquals("\"k-large\"", response.headers[HttpHeaders.ETag])
            assertEquals("private, max-age=31536000, immutable", response.headers[HttpHeaders.CacheControl])
            assertEquals(0, response.bodyAsBytes().size)
        }
    }

    @Test
    fun sendsCoverForOtherTags() = testGateway(FakeCatalog(flow { emit(coverHeader(0)) })) {
        for (tag in listOf("\"other\"", "*", "k-large", "\"k\"", "\"k-small\"")) assertEquals(HttpStatusCode.OK, client.cover("k", tag).status, tag)
    }

    @Test
    fun hasTagForEachSize() {
        val catalog = FakeCatalog(flow { emit(coverHeader(0)) })
        testGateway(catalog) {
            val sizes = mapOf(
                "?size=small" to CoverSize.SMALL,
                "?size=medium" to CoverSize.MEDIUM,
                "?size=large" to CoverSize.LARGE,
                "" to CoverSize.LARGE,
            )
            val tags = sizes.keys.map { query ->
                val response = client.cover("k$query")
                assertEquals("private, max-age=31536000, immutable", response.headers[HttpHeaders.CacheControl])
                checkNotNull(response.headers[HttpHeaders.ETag])
            }
            assertEquals(sizes.values.toList(), catalog.sizes)
            assertEquals(listOf("\"k-small\"", "\"k-medium\"", "\"k-large\"", "\"k-large\""), tags)

            for ((query, tag) in sizes.keys zip tags) for (other in tags.distinct()) {
                val expected = if (other == tag) HttpStatusCode.NotModified else HttpStatusCode.OK
                val response = client.cover("k$query", other)
                assertEquals(expected, response.status, "$query $other")
                assertEquals(tag, response.headers[HttpHeaders.ETag])
            }
        }
    }

    @Test
    fun rejectsUnknownSize() = testGateway {
        for (size in listOf("", "SMALL", "256")) {
            client.cover("k?size=$size").assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        }
    }

    @Test
    fun browserKeepsFallbackOnlyForAShortTime() = testGateway(FakeCatalog(flow { emit(coverHeader(0, isFallback = true)) })) {
        val response = client.cover("k?size=small")
        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(listOf("private, max-age=60"), response.headers.getAll(HttpHeaders.CacheControl))
        assertNull(response.headers[HttpHeaders.ETag])
    }

    @Test
    fun imageOfOlderCatalogIsFallbackForSmallerSizes() =
        testGateway(FakeCatalog(flow { emit(coverHeader(0, imageWidth = 0)) })) {
            for (size in listOf("small", "medium")) {
                val response = client.cover("k?size=$size")
                assertEquals("private, max-age=60", response.headers[HttpHeaders.CacheControl])
                assertNull(response.headers[HttpHeaders.ETag])
            }
            val large = client.cover("k")
            assertEquals("private, max-age=31536000, immutable", large.headers[HttpHeaders.CacheControl])
            assertEquals("\"k-large\"", large.headers[HttpHeaders.ETag])
        }

    @Test
    fun reportsErrorsBeforeTheFirstByte() {
        var failure: GrpcStatusCode? = null
        testGateway(FakeCatalog(flow { throw checkNotNull(failure).asException("text") })) {
            val errors = mapOf(GrpcStatusCode.NOT_FOUND to (404 to ApiErrorCode.NOT_FOUND))
            assertErrors(errors, { failure = it }) {
                client.cover("k").also {
                    assertEquals("no-store", it.headers[HttpHeaders.CacheControl])
                    assertNull(it.headers[HttpHeaders.ETag])
                }
            }
        }
    }

    @Test
    fun reportsWrongStreams() {
        val streams = listOf<Flow<ReadCoverResponse>>(
            flow {},
            flow { emit(coverChunk(byteArrayOf(1))) },
            flow { emit(coverHeader(1, type = "wrong")) },
        )
        for (stream in streams) testGateway(FakeCatalog(stream)) {
            val response = client.cover("k")
            response.assertError(HttpStatusCode.InternalServerError, ApiErrorCode.INTERNAL)
            assertEquals("no-store", response.headers[HttpHeaders.CacheControl])
        }
    }

    @Test
    fun rejectsMalformedKey() = testGateway {
        for (key in listOf("a.b", "a%22b", "a%0Ab", "%2e%2e%2fa")) {
            client.cover(key).assertError(HttpStatusCode.NotFound, ApiErrorCode.NOT_FOUND)
        }
    }

    @Test
    fun accountHasALimitOfUploadsAndNotOfDownloads() {
        val catalog = FakeCatalog(flow { emit(coverHeader(0)) })
        val time = TestTimeSource()
        testGateway(catalog, coverUploads = AccountRequestLimits(burst = 2, perSecond = 1, time = time)) {
            repeat(2) { assertEquals(HttpStatusCode.Created, client.upload(byteArrayOf(1)).status) }
            val refused = client.upload(byteArrayOf(1))
            refused.assertError(HttpStatusCode.TooManyRequests, ApiErrorCode.TOO_MANY_REQUESTS)
            assertEquals(ApiErrorReason.COVERS_TOO_FAST, refused.read<ApiError>().reason)
            assertEquals(2, catalog.uploads.size)
            assertEquals(HttpStatusCode.OK, client.cover("k").status)
            time += 1.seconds
            assertEquals(HttpStatusCode.Created, client.upload(byteArrayOf(1)).status)
        }
    }

    @Test
    fun uploads() {
        val catalog = FakeCatalog()
        testGateway(catalog) {
            val content = ByteArray(LIMIT) { it.toByte() }
            val response = client.upload(content)
            assertEquals(HttpStatusCode.Created, response.status)
            assertEquals(apiCover, response.read())
            assertEquals("image/png", catalog.uploads.single().contentType)
            assertEquals(ACCOUNT_ID, catalog.uploads.single().accountId)
            assertContentEquals(content, catalog.uploads.single().content.toByteArray())

            client.upload(byteArrayOf(1), ContentType.Image.JPEG.withParameter("a", "b"))
            assertEquals("image/jpeg", catalog.uploads.last().contentType)
        }
    }

    @Test
    fun reportsErrorsOfUpload() {
        val catalog = FakeCatalog()
        testGateway(catalog) {
            val errors = mapOf(GrpcStatusCode.INVALID_ARGUMENT to (400 to ApiErrorCode.INVALID_COVER))
            assertErrors(errors, { catalog.failure = it }) { client.upload(byteArrayOf(1)) }
        }
    }

    @Test
    fun rejectsOtherContentTypes() = testGateway {
        for (type in listOf(ContentType.Image.GIF, ContentType.Image.SVG, ContentType.Application.Json, null)) {
            val refused = client.upload(byteArrayOf(1), type)
            refused.assertError(HttpStatusCode.UnsupportedMediaType, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE)
            assertEquals(ApiErrorReason.COVER_WRONG_TYPE, refused.read<ApiError>().reason)
        }
    }

    @Test
    fun rejectsLargeUploads() = testGateway {
        val withoutLength = object : OutgoingContent.WriteChannelContent() {
            override val contentType = ContentType.Image.PNG
            override suspend fun writeTo(channel: ByteWriteChannel) = channel.writeFully(ByteArray(LIMIT + 1))
        }
        for (refused in listOf(client.upload(ByteArray(LIMIT + 1)), client.upload(withoutLength, type = null))) {
            refused.assertError(HttpStatusCode.PayloadTooLarge, ApiErrorCode.PAYLOAD_TOO_LARGE)
            val error = refused.read<ApiError>()
            assertEquals(ApiErrorReason.COVER_TOO_LARGE to ApiErrorValues(max = 2), error.reason to error.values)
        }
    }
}
