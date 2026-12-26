package io.github.mr3zee.artlibrary.gateway.conformance

import ch.qos.logback.classic.Level
import ch.qos.logback.classic.spi.ILoggingEvent
import io.github.mr3zee.artlibrary.common.TelemetryRecorder
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.FriendLibraryPage
import io.github.mr3zee.artlibrary.friends.v1.FriendsService
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverResponse
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryResponse
import io.github.mr3zee.artlibrary.friends.v1.RoomClosed
import io.github.mr3zee.artlibrary.friends.v1.RoomClosedReason
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.gateway.FakeSessions
import io.github.mr3zee.artlibrary.gateway.TOKEN
import io.github.mr3zee.artlibrary.gateway.TimeLimits
import io.github.mr3zee.artlibrary.gateway.friends.FakeFriends
import io.github.mr3zee.artlibrary.gateway.gatewayRoutes
import io.github.mr3zee.artlibrary.gateway.loggedEvents
import io.github.mr3zee.artlibrary.gateway.unused
import io.ktor.http.encodeURLParameter
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpRequest.BodyPublishers
import java.net.http.HttpResponse.BodyHandlers
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.flow
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException

/** The ID of the friend and of the item in each request. */
private const val ID = "3b1c1e5e-0000-4000-8000-00000000f41e"

/** The query of each request has it. */
private const val VERSION = "AAECAwQFBgcICQoLDA0ODw"

/** A browser can send any method. */
private const val METHOD = "CANARY"

/** The name of an attribute in the span of each request with a route. */
private const val ROUTE = "http.route"

private const val COVER = "/api/v1/friends/$ID/items/$ID/cover?size=small"

/** More than 64 KiB, so the answer starts before the image is complete. */
private const val LARGE = 100_000

/** The complete body of the answer when a friend's instance is offline. */
private const val OFFLINE = """{"code":"FRIEND_OFFLINE","message":"Nobody answers the door. Try again later."}"""

private val shortWait = TimeLimits(friendCover = 500.milliseconds)

private typealias CoverStream = suspend FlowCollector<ReadFriendCoverResponse>.() -> Unit

/** P-049: a log line or a span with the ID of a friend and the time shows a visit. The tests use the real server. */
class FriendPrivacyTest {
    private val client = HttpClient.newHttpClient()

    @AfterTest
    fun close() = client.close()

    private class Telemetry(val events: List<ILoggingEvent>, val leaks: List<String>)

    /**
     * Runs [test] and returns everything that the gateway logged, and each place with a marked value in the export and on the
     * console.
     *
     * @param requests the number of requests. A request whose connection breaks can lose its span, so it doesn't count.
     */
    private fun record(
        requests: Int,
        visits: VisitService = unused(),
        friends: FriendsService = unused(),
        limits: TimeLimits = TimeLimits(),
        test: (RunningGateway) -> Unit,
    ): Telemetry = TelemetryRecorder("gateway").use { recorder ->
        lateinit var leaks: List<String>
        val events = loggedEvents {
            RunningGateway(unused(), unused(), FakeSessions(), limits, visits, friends, recorder.telemetry).use { gateway ->
                test(gateway)
                // The server ends a span after the response.
                fun count() = recorder.exported("traces").windowed(ROUTE.length).count { it == ROUTE }
                val deadline = TimeSource.Monotonic.markNow() + 60.seconds
                while (count() < requests && deadline.hasNotPassedNow()) Thread.sleep(100)
                assertTrue(count() >= requests, "${count()} spans have a route")
                assertContains(recorder.exported("metrics"), "http.server.request.duration")
                leaks = recorder.leaks(mapOf("ID" to ID, "version" to VERSION, "query" to "size=small", "method" to METHOD))
            }
        }
        Telemetry(events.filter { it.level.isGreaterOrEqual(Level.INFO) }, leaks)
    }

    private fun Telemetry.assertPrivate() = assertEquals("", leaks.joinToString("\n"))

    private fun RunningGateway.request(method: String, path: String, body: String = ""): HttpRequest = HttpRequest.newBuilder(URI("$url$path"))
        .method(method, BodyPublishers.ofString(body))
        .header("Cookie", "art_library_session=${TOKEN.encodeURLParameter()}")
        .header("Content-Type", "application/json")
        .build()

    /** Returns the status and the bytes until the end of the answer. */
    private fun RunningGateway.send(method: String, path: String, body: String = ""): Pair<Int, ByteArray> {
        val response = client.send(request(method, path, body), BodyHandlers.ofInputStream())
        val bytes = ByteArrayOutputStream()
        try {
            response.body().use { it.copyTo(bytes) }
        } catch (_: IOException) {
            // The gateway broke the connection.
        }
        return response.statusCode() to bytes.toByteArray()
    }

    private fun covers(stream: CoverStream) = object : VisitService by unused() {
        override fun readFriendCover(message: ReadFriendCoverRequest): Flow<ReadFriendCoverResponse> = flow(stream)
        override suspend fun readFriendLibrary(message: ReadFriendLibraryRequest) = ReadFriendLibraryResponse {
            result = ReadFriendLibraryResponse.Result.Closed(RoomClosed { reason = RoomClosedReason.NOT_FRIENDS })
        }
    }

    private fun coverHeader(size: Long) = ReadFriendCoverResponse {
        part = ReadFriendCoverResponse.Part.Header(SharedCoverHeader { totalBytes = size })
    }

    private fun chunk(size: Int) =
        ReadFriendCoverResponse { part = ReadFriendCoverResponse.Part.Chunk(ByteString(ByteArray(size))) }

    /** Each way in which a cover can stop between the friend and the browser. The header promises [size] bytes. */
    private fun brokenEnds(size: Int) = mapOf<String, CoverStream>(
        "access ends" to { throw GrpcStatusCode.ABORTED.asException("gone") },
        "service stops" to { throw GrpcStatusCode.UNAVAILABLE.asException("gone") },
        "message is late" to { awaitCancellation() },
        "too few bytes" to {},
        "too many bytes" to { emit(chunk(2 * size)) },
    )

    private fun brokenCover(size: Int, chunks: Int, end: CoverStream) = covers {
        emit(coverHeader(size.toLong()))
        repeat(chunks) { emit(chunk(10)) }
        end()
    }

    /** P-197: the gateway knows of the failure before the answer starts, so the reader gets a normal error and not the start of an image. */
    @Test
    fun brokenCoverHasNoIdInTheLog() {
        for ((name, end) in brokenEnds(1_000)) for (chunks in 0..1) {
            val telemetry = record(requests = 1, brokenCover(1_000, chunks, end), limits = shortWait) { gateway ->
                val (status, bytes) = gateway.send("GET", COVER)
                assertEquals(503, status, name)
                assertEquals(OFFLINE, bytes.decodeToString(), name)
                // One more request with a span, after the log line of the first one.
                assertEquals(404, gateway.send("GET", "/api/v1/friends/$ID/library").first)
            }
            telemetry.assertPrivate()
            val problems = telemetry.events.filter { it.level.isGreaterOrEqual(Level.WARN) }.map { it.formattedMessage }
            assertEquals(listOf("GET /api/v1/(session)/friends/{friendId}/items/{itemId}/cover failed: 503 Service Unavailable"), problems, name)
        }
    }

    /** P-197: the status, the headers, and the body are the same for each cause, so the reader can't learn the cause. */
    @Test
    fun aBrokenCoverLooksLikeAFriendWhoIsOffline() {
        val offline = coverAnswer(covers { throw GrpcStatusCode.UNAVAILABLE.asException("The other instance gave no valid answer.") })
        assertEquals(503 to OFFLINE, offline.status to offline.body)
        assertEquals(listOf("no-store"), offline.headers["cache-control"])
        for ((name, end) in brokenEnds(1_000)) for (chunks in 0..1) assertEquals(offline, coverAnswer(brokenCover(1_000, chunks, end)), name)
    }

    /** An image of more than 64 KiB goes to the browser while it arrives. The answer has started then, so a failure can only end the connection. */
    @Test
    fun brokenLargeCoverEndsTheConnectionAndHasNoIdInTheLog() {
        for ((name, end) in brokenEnds(LARGE)) for (chunks in 0..1) {
            val telemetry = record(requests = 1, brokenCover(LARGE, chunks, end), limits = shortWait) { gateway ->
                try {
                    val (status, bytes) = gateway.send("GET", COVER)
                    assertEquals(200, status, name)
                    assertTrue(bytes.size < LARGE, name)
                } catch (_: IOException) {
                    // The connection ended before the head of the answer was on its way.
                }
                assertEquals(404, gateway.send("GET", "/api/v1/friends/$ID/library").first)
            }
            telemetry.assertPrivate()
            // The client of the JDK asks a second time when no byte of the answer arrived, so the line can be there twice.
            val problems = telemetry.events.filter { it.level.isGreaterOrEqual(Level.WARN) }.map { it.formattedMessage }.toSet()
            assertEquals(setOf("GET /api/v1/(session)/friends/{friendId}/items/{itemId}/cover stopped in the middle of the answer"), problems, name)
        }
    }

    private data class Answer(val status: Int, val headers: Map<String, List<String>>, val body: String)

    /** Everything that a browser gets for a cover, without the time. */
    private fun coverAnswer(visits: VisitService): Answer =
        RunningGateway(unused(), unused(), FakeSessions(), shortWait, visits).use { gateway ->
            val response = client.send(gateway.request("GET", COVER), BodyHandlers.ofString())
            Answer(response.statusCode(), response.headers().map().mapKeys { it.key.lowercase() } - "date", response.body())
        }

    /** All routes, so that a new route has the same rule. */
    @Test
    fun noRequestAboutFriendsHasAnIdInLogsAndTelemetry() {
        val routes = gatewayRoutes(ID).filter { "/friends/" in it }
        assertTrue(routes.size >= 11, "$routes")
        // The routing decodes the path and ignores empty segments.
        val spellings = listOf("/api/v1/friends/", "/api/v1/%66riends/", "//api//v1/%66%72iends//")
        for (code in listOf(GrpcStatusCode.UNAVAILABLE, GrpcStatusCode.INTERNAL, GrpcStatusCode.NOT_FOUND)) {
            val requests = routes.size * spellings.size
            val telemetry = record(requests, failingVisits(code), FakeFriends().apply { failure = code }) { gateway ->
                for (route in routes) for (spelling in spellings) {
                    val (method, path) = route.split(' ')
                    val (status, answer) = gateway.send(
                        method, "${path.replace("/api/v1/friends/", spelling)}?wing=GAMES&version=$VERSION&size=small", body = bodyOf(path),
                    )
                    assertTrue(status in listOf(404, 500, 503), "$route: $status ${answer.decodeToString()}")
                }
            }
            telemetry.assertPrivate()
        }
    }

    @Test
    fun visitWithSuccessHasNoIdInLogsAndTelemetry() {
        val visits = object : VisitService by unused() {
            override suspend fun readFriendLibrary(message: ReadFriendLibraryRequest) = ReadFriendLibraryResponse {
                result = ReadFriendLibraryResponse.Result.Page(FriendLibraryPage {
                    version = ByteString(ByteArray(16))
                    library = SharedLibraryHeader {}
                })
            }

            override fun readFriendCover(message: ReadFriendCoverRequest): Flow<ReadFriendCoverResponse> = flow {
                emit(coverHeader(1_000))
                emit(chunk(1_000))
            }
        }
        val telemetry = record(requests = 3, visits) { gateway ->
            for (path in listOf("library?wing=BOOKS&version=$VERSION", "library?wing=VIDEO&page=$VERSION", "items/$ID/cover?size=small")) {
                assertEquals(200, gateway.send("GET", "/api/v1/friends/$ID/$path").first, path)
            }
        }
        telemetry.assertPrivate()
        assertEquals(emptyList(), telemetry.events.filter { it.level.isGreaterOrEqual(Level.WARN) })
    }

    /** The own library has the same rule. */
    @Test
    fun noRequestHasAnIdInLogsAndTelemetry() {
        val routes = gatewayRoutes(ID).filter { it.substringAfter(' ').startsWith("/api/v1/") && "/friends/" !in it }
        assertTrue(routes.size >= 25, "$routes")
        val telemetry = record(routes.size) { gateway ->
            for (route in routes) {
                val (method, path) = route.split(' ')
                gateway.send(method, "$path?wing=BOOKS&version=$VERSION&size=small", body = "{}")
            }
            gateway.send(METHOD, "/api/v1/library/items/$ID")
            gateway.send("GET", "/api/v1/unknown/$ID")
        }
        telemetry.assertPrivate()
        assertTrue(telemetry.events.any { it.formattedMessage == "GET /api/v1/(session)/library failed" }, "${telemetry.events}")
    }

    private fun bodyOf(path: String): String = when {
        path.endsWith("/requests") -> """{"address":"kim"}"""
        path.endsWith("/accept") || path.endsWith("/lock") -> """{"confirmedKeyId":"x"}"""
        path.endsWith("/blocks") -> """{"target":{"type":"ADDRESS","address":"kim"}}"""
        else -> ""
    }

    private fun failingVisits(code: GrpcStatusCode) = object : VisitService {
        override suspend fun readFriendLibrary(message: ReadFriendLibraryRequest): ReadFriendLibraryResponse = throw code.asException("text")
        override fun readFriendCover(message: ReadFriendCoverRequest): Flow<ReadFriendCoverResponse> = flow { throw code.asException("text") }
    }
}
