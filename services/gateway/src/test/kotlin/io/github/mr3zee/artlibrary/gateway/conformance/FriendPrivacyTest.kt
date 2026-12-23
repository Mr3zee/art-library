package io.github.mr3zee.artlibrary.gateway.conformance

import ch.qos.logback.classic.Level
import ch.qos.logback.classic.spi.ILoggingEvent
import ch.qos.logback.classic.spi.ThrowableProxyUtil
import io.github.mr3zee.artlibrary.federation.v1.SharedCoverHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.invoke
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
import io.github.mr3zee.artlibrary.gateway.loggedPath
import io.github.mr3zee.artlibrary.gateway.unused
import io.ktor.http.encodeURLParameter
import io.opentelemetry.sdk.OpenTelemetrySdk
import io.opentelemetry.sdk.metrics.SdkMeterProvider
import io.opentelemetry.sdk.testing.exporter.InMemoryMetricReader
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter
import io.opentelemetry.sdk.trace.SdkTracerProvider
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.flow
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpRequest.BodyPublishers
import java.net.http.HttpResponse.BodyHandlers
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource

/** The ID of the friend and of the item in each request. */
private const val ID = "3b1c1e5e-0000-4000-8000-00000000f41e"

/** The query of each request has it. */
private const val VERSION = "AAECAwQFBgcICQoLDA0ODw"

private typealias CoverStream = suspend FlowCollector<ReadFriendCoverResponse>.() -> Unit

/** P-049: a log line or a span with the ID of a friend and the time shows a visit. The tests use the real server. */
class FriendPrivacyTest {
    private val client = HttpClient.newHttpClient()

    @AfterTest
    fun close() = client.close()

    private class Telemetry(val events: List<ILoggingEvent>, val spans: List<String>, val metrics: List<String>)

    /**
     * Runs [test] and returns everything that the gateway logged and exported.
     *
     * @param requests the number of requests. A request whose connection breaks can lose its span, so it doesn't count.
     */
    private fun record(
        requests: Int,
        visits: VisitService = unused(),
        friends: FriendsService = unused(),
        limits: TimeLimits = TimeLimits(),
        test: (RunningGateway) -> Unit,
    ): Telemetry {
        val spans = InMemorySpanExporter.create()
        val metrics = InMemoryMetricReader.create()
        val telemetry = OpenTelemetrySdk.builder()
            .setTracerProvider(SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(spans)).build())
            .setMeterProvider(SdkMeterProvider.builder().registerMetricReader(metrics).build())
            .build()
        lateinit var metricTexts: List<String>
        val events = loggedEvents {
            RunningGateway(unused(), unused(), FakeSessions(), limits, visits, friends, telemetry).use { gateway ->
                test(gateway)
                // The server ends a span after the response.
                val deadline = TimeSource.Monotonic.markNow() + 60.seconds
                while (spans.finishedSpanItems.count { "/api/v1" in it.name } < requests && deadline.hasNotPassedNow()) Thread.sleep(10)
                metricTexts = metrics.collectAllMetrics().map { "$it" }
            }
        }
        val spanTexts = spans.finishedSpanItems.map { "$it" }
        assertTrue(spans.finishedSpanItems.count { "/api/v1" in it.name } >= requests, "$spanTexts")
        assertTrue(metricTexts.any { "http.server.request.duration" in it }, "$metricTexts")
        return Telemetry(events.filter { it.level.isGreaterOrEqual(Level.INFO) }, spanTexts, metricTexts)
    }

    private fun Telemetry.assertPrivate() {
        val lines = events.map { "${it.formattedMessage} ${it.mdcPropertyMap} ${it.throwableProxy?.let(ThrowableProxyUtil::asString)}" }
        for (text in lines + spans + metrics) assertFalse(ID in text || VERSION in text || "size=small" in text, text)
    }

    /** Returns the status and the bytes until the end of the answer. */
    private fun RunningGateway.send(method: String, path: String, body: String = ""): Pair<Int, ByteArray> {
        val request = HttpRequest.newBuilder(URI("$url$path"))
            .method(method, BodyPublishers.ofString(body))
            .header("Cookie", "art_library_session=${TOKEN.encodeURLParameter()}")
            .header("Content-Type", "application/json")
            .build()
        val response = client.send(request, BodyHandlers.ofInputStream())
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
        override fun readFriendLibrary(message: ReadFriendLibraryRequest): Flow<ReadFriendLibraryResponse> = flow {
            emit(
                ReadFriendLibraryResponse {
                    part = ReadFriendLibraryResponse.Part.Closed(RoomClosed { reason = RoomClosedReason.NOT_FRIENDS })
                },
            )
        }
    }

    private val coverHeader = ReadFriendCoverResponse {
        part = ReadFriendCoverResponse.Part.Header(SharedCoverHeader { totalBytes = 1_000 })
    }

    private fun chunk(size: Int) =
        ReadFriendCoverResponse { part = ReadFriendCoverResponse.Part.Chunk(ByteString(ByteArray(size))) }

    @Test
    fun brokenCoverHasNoIdInTheLog() {
        val ends = mapOf<String, CoverStream>(
            "access ends" to { throw GrpcStatusCode.ABORTED.asException("gone") },
            "service stops" to { throw GrpcStatusCode.UNAVAILABLE.asException("gone") },
            "message is late" to { awaitCancellation() },
            "too few bytes" to {},
            "too many bytes" to { emit(chunk(2_000)) },
        )
        for ((name, end) in ends) for (chunks in 0..1) {
            val visits = covers {
                emit(coverHeader)
                repeat(chunks) { emit(chunk(10)) }
                end()
            }
            val telemetry = record(requests = 1, visits, limits = TimeLimits(friendCover = 500.milliseconds)) { gateway ->
                val (status, bytes) = gateway.send("GET", "/api/v1/friends/$ID/items/$ID/cover?size=small")
                assertEquals(200, status, name)
                assertTrue(bytes.size < 1_000, name)
                // One more request with a span, after the log line of the first one.
                assertEquals(404, gateway.send("GET", "/api/v1/friends/$ID/library").first)
            }
            telemetry.assertPrivate()
            val problems = telemetry.events.filter { it.level.isGreaterOrEqual(Level.WARN) }.map { it.formattedMessage }
            assertEquals(listOf("GET /api/v1/friends/... stopped in the middle of the answer"), problems, name)
        }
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
                        method, "${path.replace("/api/v1/friends/", spelling)}?version=$VERSION&size=small", body = bodyOf(path),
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
            override fun readFriendLibrary(message: ReadFriendLibraryRequest): Flow<ReadFriendLibraryResponse> = flow {
                emit(
                    ReadFriendLibraryResponse {
                        part = ReadFriendLibraryResponse.Part.Header(SharedLibraryHeader { version = ByteString(ByteArray(16)) })
                    },
                )
            }

            override fun readFriendCover(message: ReadFriendCoverRequest): Flow<ReadFriendCoverResponse> = flow {
                emit(coverHeader)
                emit(chunk(1_000))
            }
        }
        val telemetry = record(requests = 2, visits) { gateway ->
            for (path in listOf("library?version=$VERSION", "items/$ID/cover?size=small")) {
                assertEquals(200, gateway.send("GET", "/api/v1/friends/$ID/$path").first, path)
            }
        }
        telemetry.assertPrivate()
        assertEquals(emptyList(), telemetry.events.filter { it.level.isGreaterOrEqual(Level.WARN) })
    }

    @Test
    fun otherPathsStayComplete() {
        for (path in listOf("/api/v1/friends", "/api/v1/library/items/i1", "/friends/x/y/z", "/")) assertEquals(path, loggedPath(path))
        for (path in listOf("/api/v1/friends/x", "/api/v1/%66riends/%zz", "//api/v1/friends/x/library")) {
            assertEquals("/api/v1/friends/...", loggedPath(path))
        }
    }

    private fun bodyOf(path: String): String = when {
        path.endsWith("/requests") -> """{"address":"kim"}"""
        path.endsWith("/accept") || path.endsWith("/lock") -> """{"confirmedKeyId":"x"}"""
        path.endsWith("/blocks") -> """{"target":{"type":"ADDRESS","address":"kim"}}"""
        else -> ""
    }

    private fun failingVisits(code: GrpcStatusCode) = object : VisitService {
        override fun readFriendLibrary(message: ReadFriendLibraryRequest): Flow<ReadFriendLibraryResponse> = flow { throw code.asException("text") }
        override fun readFriendCover(message: ReadFriendCoverRequest): Flow<ReadFriendCoverResponse> = flow { throw code.asException("text") }
    }
}
