package io.github.mr3zee.artlibrary.gateway.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.RecordCover
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.Cover
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.domain.BookLimits
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverSize
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverResponse
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.gateway.ACCOUNT_ID
import io.github.mr3zee.artlibrary.gateway.FakeSessions
import io.github.mr3zee.artlibrary.gateway.TOKEN
import io.github.mr3zee.artlibrary.gateway.TimeLimits
import io.github.mr3zee.artlibrary.gateway.assertError
import io.github.mr3zee.artlibrary.gateway.assertErrors
import io.github.mr3zee.artlibrary.gateway.conformance.RunningGateway
import io.github.mr3zee.artlibrary.gateway.read
import io.github.mr3zee.artlibrary.gateway.signedIn
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.github.mr3zee.artlibrary.gateway.unused
import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.statement.bodyAsBytes
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentLength
import io.ktor.http.contentType
import io.ktor.http.encodeURLParameter
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.flow
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import java.io.IOException
import java.net.URI
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.milliseconds

private fun header(size: Long, isFallback: Boolean = false) = ReadFriendCoverResponse {
    part = ReadFriendCoverResponse.Part.Header(
        SharedCoverHeader {
            totalBytes = size
            fallback = isFallback
        },
    )
}

private fun chunk(bytes: ByteArray) = ReadFriendCoverResponse { part = ReadFriendCoverResponse.Part.Chunk(ByteString(bytes)) }

class FriendCoverRouteTest {
    private class FakeVisits(private val cover: suspend FlowCollector<ReadFriendCoverResponse>.() -> Unit) : VisitService by unused() {
        val requests = mutableListOf<ReadFriendCoverRequest>()

        override fun readFriendCover(message: ReadFriendCoverRequest): Flow<ReadFriendCoverResponse> {
            requests += message
            return flow(cover)
        }
    }

    private suspend fun HttpClient.cover(query: String = "") = get("/api/v1/friends/f1/items/i1/cover$query") {
        signedIn()
        // The gateway has no tag for this cover.
        header(HttpHeaders.IfNoneMatch, "*")
    }

    @Test
    fun returnsTheImageForAShortTime() {
        val content = ByteArray(100_000) { it.toByte() }
        val visits = FakeVisits {
            emit(header(content.size.toLong()))
            content.asList().chunked(65_536).forEach { emit(chunk(it.toByteArray())) }
        }
        testGateway(visits = visits) {
            val response = client.cover()
            assertEquals(HttpStatusCode.OK, response.status)
            assertContentEquals(content, response.bodyAsBytes())
            assertEquals(ContentType.Image.JPEG, response.contentType())
            assertEquals(content.size.toLong(), response.contentLength())
            assertEquals(listOf("private, max-age=900"), response.headers.getAll(HttpHeaders.CacheControl))
            assertEquals(listOf("nosniff"), response.headers.getAll("X-Content-Type-Options"))
            assertNull(response.headers[HttpHeaders.ETag])
            assertNull(response.headers[HttpHeaders.LastModified])

            for (size in listOf("small", "medium", "large")) client.cover("?size=$size")
            val sizes = listOf(SharedCoverSize.LARGE, SharedCoverSize.SMALL, SharedCoverSize.MEDIUM, SharedCoverSize.LARGE)
            assertEquals(sizes, visits.requests.map { it.size })
            assertEquals(setOf(Triple(ACCOUNT_ID, "f1", "i1")), visits.requests.map { Triple(it.accountId, it.friendId, it.itemId) }.toSet())
        }
    }

    @Test
    fun keepsFallbackForOneMinute() = testGateway(visits = FakeVisits { emit(header(0, isFallback = true)) }) {
        assertEquals("private, max-age=60", client.cover("?size=small").headers[HttpHeaders.CacheControl])
    }

    @Test
    fun rejectsUnknownSize() = testGateway {
        client.cover("?size=huge").assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
    }

    @Test
    fun reportsErrorsBeforeTheFirstByte() {
        var failure: GrpcStatusCode? = null
        testGateway(visits = FakeVisits { throw checkNotNull(failure).asException("text") }) {
            val errors = mapOf(
                GrpcStatusCode.NOT_FOUND to (404 to ApiErrorCode.NOT_FOUND),
                GrpcStatusCode.FAILED_PRECONDITION to (409 to ApiErrorCode.FRIEND_PAUSED),
                GrpcStatusCode.UNAVAILABLE to (503 to ApiErrorCode.FRIEND_OFFLINE),
            )
            assertErrors(errors, { failure = it }) {
                client.cover().also { assertEquals(listOf("no-store"), it.headers.getAll(HttpHeaders.CacheControl)) }
            }
        }
    }

    @Test
    fun limitsTheTimeToTheFirstMessage() =
        testGateway(visits = FakeVisits { awaitCancellation() }, limits = TimeLimits(friendCover = 200.milliseconds)) {
            client.cover().assertError(HttpStatusCode.GatewayTimeout, ApiErrorCode.SERVICE_UNAVAILABLE)
        }

    /** The largest image that is complete before its answer, and the first one that isn't. */
    @Test
    fun sendsAllBytesOnBothSidesOfTheLimit() {
        for (size in listOf(1, 65_536, 65_537)) {
            val content = ByteArray(size) { it.toByte() }
            val visits = FakeVisits {
                emit(header(size.toLong()))
                content.asList().chunked(30_000).forEach { emit(chunk(it.toByteArray())) }
            }
            testGateway(visits = visits) {
                val response = client.cover("?size=small")
                assertContentEquals(content, response.bodyAsBytes())
                assertEquals(size.toLong(), response.contentLength())
                assertEquals(ContentType.Image.JPEG, response.contentType())
                assertEquals(listOf("private, max-age=900"), response.headers.getAll(HttpHeaders.CacheControl))
                assertNull(response.headers[HttpHeaders.ETag])
            }
        }
    }

    // The copy of a cover (P-060).

    private val copy = Cover {
        key = "k"
        width = 2
        height = 3
        dominantColors = listOf("#112233")
    }

    private inner class FakeCatalog : CatalogService by unused() {
        val uploads = mutableListOf<UploadCoverRequest>()
        var failure: GrpcStatusCode? = null

        override suspend fun uploadCover(message: UploadCoverRequest): UploadCoverResponse {
            uploads += message
            failure?.let { throw it.asException("text") }
            return UploadCoverResponse {
                cover = copy
            }
        }
    }

    private suspend fun HttpClient.copy() = post("/api/v1/friends/f1/items/i1/cover/copy") { signedIn() }

    @Test
    fun copiesTheCoverToTheOwnCatalog() {
        val content = ByteArray(100_000) { it.toByte() }
        val visits = FakeVisits {
            emit(header(content.size.toLong()))
            content.asList().chunked(65_536).forEach { emit(chunk(it.toByteArray())) }
        }
        val catalog = FakeCatalog()
        testGateway(visits = visits, catalog = catalog) {
            val response = client.copy()
            assertEquals(HttpStatusCode.Created, response.status)
            val cover = response.read<RecordCover>()
            assertEquals(listOf("k", "/api/v1/covers/k", 2, 3), listOf(cover.key, cover.coverUrl, cover.width, cover.height))
            val upload = catalog.uploads.single()
            assertContentEquals(content, upload.content.toByteArray())
            assertEquals("image/jpeg", upload.contentType)
            assertEquals(ACCOUNT_ID, upload.accountId)
            val request = visits.requests.single()
            assertEquals(listOf(ACCOUNT_ID, "f1", "i1"), listOf(request.accountId, request.friendId, request.itemId))
            assertEquals(SharedCoverSize.LARGE, request.size)
        }
    }

    /** The catalog accepts at most 2 MiB, and the contract between instances allows 8 MiB. */
    @Test
    fun copiesTheMediumSizeOfALargeCover() {
        lateinit var visits: FakeVisits
        var mediumBytes = 3L
        visits = FakeVisits {
            val isLarge = visits.requests.last().size == SharedCoverSize.LARGE
            emit(header(if (isLarge) BookLimits.COVER_MAX_BYTES + 1L else mediumBytes))
            if (!isLarge) emit(chunk(ByteArray(3)))
        }
        val catalog = FakeCatalog()
        testGateway(visits = visits, catalog = catalog) {
            assertEquals(HttpStatusCode.Created, client.copy().status)
            assertEquals(listOf(SharedCoverSize.LARGE, SharedCoverSize.MEDIUM), visits.requests.map { it.size })
            assertEquals(3, catalog.uploads.single().content.size)
            mediumBytes = BookLimits.COVER_MAX_BYTES + 1L
            client.copy().assertError(HttpStatusCode.BadRequest, ApiErrorCode.INVALID_COVER)
            assertEquals(1, catalog.uploads.size)
        }
    }

    /** The catalog gets nothing when the image isn't complete. */
    @Test
    fun copiesOnlyACompleteCover() {
        val catalog = FakeCatalog()
        for (size in listOf(1, 3)) {
            testGateway(visits = FakeVisits { emit(header(2)); emit(chunk(ByteArray(size))) }, catalog = catalog) {
                client.copy().assertError(HttpStatusCode.InternalServerError, ApiErrorCode.INTERNAL)
            }
        }
        val aborted = FakeVisits { emit(header(2)); emit(chunk(ByteArray(1))); throw GrpcStatusCode.ABORTED.asException() }
        testGateway(visits = aborted, catalog = catalog) {
            client.copy().assertError(HttpStatusCode.Conflict, ApiErrorCode.CONFLICT)
        }
        assertEquals(0, catalog.uploads.size)
    }

    @Test
    fun reportsErrorsOfTheCopy() {
        var failure: GrpcStatusCode? = null
        testGateway(visits = FakeVisits { throw checkNotNull(failure).asException("text") }, catalog = FakeCatalog()) {
            val errors = mapOf(
                GrpcStatusCode.NOT_FOUND to (404 to ApiErrorCode.NOT_FOUND),
                GrpcStatusCode.FAILED_PRECONDITION to (409 to ApiErrorCode.FRIEND_PAUSED),
                GrpcStatusCode.UNAVAILABLE to (503 to ApiErrorCode.FRIEND_OFFLINE),
            )
            assertErrors(errors, { failure = it }) { client.copy() }
        }
        val catalog = FakeCatalog()
        testGateway(visits = FakeVisits { emit(header(1)); emit(chunk(ByteArray(1))) }, catalog = catalog) {
            val errors = mapOf(
                GrpcStatusCode.INVALID_ARGUMENT to (400 to ApiErrorCode.INVALID_COVER),
                GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.TOO_MANY_REQUESTS),
            )
            assertErrors(errors, { catalog.failure = it }) { client.copy() }
        }
    }

    /** The browser must not keep a part of an image. */
    @Test
    fun breaksTheAnswerOfALargeCoverWhenTheAccessEnds() {
        val visits = FakeVisits {
            // More than 64 KiB, so the answer starts before the end of the image. `FriendPrivacyTest` has the smaller ones.
            emit(header(200_000))
            emit(chunk(ByteArray(65_536)))
            throw GrpcStatusCode.ABORTED.asException()
        }
        RunningGateway(unused(), unused(), FakeSessions(), visits = visits).use { gateway ->
            java.net.http.HttpClient.newHttpClient().use { client ->
                val request = HttpRequest.newBuilder(URI("${gateway.url}/api/v1/friends/f1/items/i1/cover"))
                    .header("Cookie", "art_library_session=${TOKEN.encodeURLParameter()}")
                    .build()
                // Without the first bytes of the answer, `send` fails already.
                assertFailsWith<IOException> { client.send(request, HttpResponse.BodyHandlers.ofByteArray()) }
            }
        }
    }
}
