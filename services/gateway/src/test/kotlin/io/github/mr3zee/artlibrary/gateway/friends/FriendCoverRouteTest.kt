package io.github.mr3zee.artlibrary.gateway.friends

import io.github.mr3zee.artlibrary.api.ApiErrorCode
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
import io.github.mr3zee.artlibrary.gateway.signedIn
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.github.mr3zee.artlibrary.gateway.unused
import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.request.header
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

    /** The browser must not keep a part of an image. */
    @Test
    fun breaksTheAnswerWhenTheAccessEnds() {
        val visits = FakeVisits {
            emit(header(1_000))
            emit(chunk(byteArrayOf(1, 2)))
            throw GrpcStatusCode.ABORTED.asException()
        }
        RunningGateway(unused(), unused(), FakeSessions(), visits = visits).use { gateway ->
            java.net.http.HttpClient.newHttpClient().use { client ->
                val request = HttpRequest.newBuilder(URI("${gateway.url}/api/v1/friends/f1/items/i1/cover"))
                    .header("Cookie", "art_library_session=${TOKEN.encodeURLParameter()}")
                    .build()
                val response = client.send(request, HttpResponse.BodyHandlers.ofInputStream())
                assertEquals(200, response.statusCode())
                assertFailsWith<IOException> { response.body().readAllBytes() }
            }
        }
    }
}
