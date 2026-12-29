package io.github.mr3zee.artlibrary.gateway.conformance

import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.gateway.FakeSessions
import io.github.mr3zee.artlibrary.gateway.TOKEN
import io.github.mr3zee.artlibrary.gateway.TimeLimits
import io.github.mr3zee.artlibrary.gateway.covers.coverChunk
import io.github.mr3zee.artlibrary.gateway.export.CANARY
import io.github.mr3zee.artlibrary.gateway.export.ExportFakes
import io.github.mr3zee.artlibrary.gateway.export.ExportLimits
import io.github.mr3zee.artlibrary.gateway.export.pictureKey
import io.github.mr3zee.artlibrary.gateway.export.pictureOf
import io.github.mr3zee.artlibrary.gateway.loggedEvents
import io.ktor.http.encodeURLParameter
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.Socket
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.util.concurrent.atomic.AtomicInteger
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout

/** The export on a real connection. */
class ExportStreamTest {
    /** @param picture what the catalog sends after the first part of the picture */
    private fun withExport(
        picture: suspend FlowCollector<ReadCoverResponse>.() -> Unit, limit: Duration = 1.minutes, test: (send: () -> HttpResponse<InputStream>) -> Unit,
    ) {
        val fakes = ExportFakes()
        val stream = flow {
            pictureOf(CANARY).collect(::emit)
            picture()
        }
        // Only one place and no pause, so that a second export shows that the first one left.
        val exports = ExportLimits(pause = Duration.ZERO, maxRunning = 1)
        RunningGateway(
            fakes.Catalog(picture = stream), fakes.Library(), FakeSessions(), TimeLimits(export = limit), sharing = fakes.Sharing(), exports = exports,
            imports = fakes.Imports(),
        ).use { gateway ->
            HttpClient.newHttpClient().use { client ->
                val request = HttpRequest.newBuilder(URI("${gateway.url}/api/v1/library/export"))
                    .header("Cookie", "art_library_session=${TOKEN.encodeURLParameter()}")
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString("""{"privateNotes":true}"""))
                    .build()
                test { client.send(request, HttpResponse.BodyHandlers.ofInputStream()) }
            }
        }
    }

    /** The browser gets an error in place of a file that looks complete. The log has the reason, and nothing of the file. */
    @Test
    fun aFailureBreaksTheConnection() {
        val log = loggedEvents {
            withExport({ error("The disk broke.") }) { send ->
                repeat(TIMES) {
                    val response = send()
                    assertEquals(200, response.statusCode())
                    assertFailsWith<IOException> { response.body().readAllBytes() }
                }
            }
        }
        val texts = log.flatMap { event -> listOf(event.formattedMessage) + generateSequence(event.throwableProxy) { it.cause }.map { it.message.orEmpty() } }
        assertEquals(TIMES, texts.count { "stopped in the middle of the answer" in it }, "$texts")
        assertTrue(texts.none { CANARY in it || pictureKey in it }, "$texts")
    }

    @Test
    fun anExportThatTakesTooLongBreaksTheConnection() = withExport({ awaitCancellation() }, limit = 100.milliseconds) { send ->
        repeat(30) { assertFailsWith<IOException> { send().body().readAllBytes() } }
    }

    /** Each part arrives in time, but there are too many of them. */
    @Test
    fun aSlowExportLosesTheConnection() {
        var isComplete = false
        withExport({
            repeat(600) {
                emit(coverChunk(Random.nextBytes(1_024)))
                delay(50.milliseconds)
            }
            isComplete = true
        }, limit = 2.seconds) { send ->
            assertFailsWith<IOException> { send().body().readAllBytes() }
        }
        assertFalse(isComplete, "The gateway read the picture for 30 seconds.")
    }

    /** The gateway waits for the catalog then, so no write tells it that the browser left. */
    @Test
    fun aBrowserThatLeavesStopsTheWork() {
        val waits = CompletableDeferred<Unit>()
        val stopped = CompletableDeferred<Unit>()
        withExport({
            try {
                waits.complete(Unit)
                awaitCancellation()
            } finally {
                stopped.complete(Unit)
            }
        }, limit = 10.minutes) { send ->
            val body = send().body()
            runBlocking { withTimeout(60.seconds) { waits.await() } }
            body.close()
            // Shorter than the 10 seconds after which the gateway stops to wait for a message of the catalog.
            runBlocking { withTimeout(8.seconds) { stopped.await() } }
        }
    }

    /** The picture would never end. The browser reads slowly, so the gateway asks the catalog for no more of it. */
    @Test
    fun theMemoryHasOnlyWhatTheBrowserCanTake() {
        val sent = AtomicInteger()
        val stopped = CompletableDeferred<Unit>()
        withExport({
            try {
                while (true) {
                    emit(coverChunk(Random.nextBytes(65_536)))
                    sent.incrementAndGet()
                }
            } finally {
                stopped.complete(Unit)
            }
        }) { send ->
            send().body().use { body ->
                body.readNBytes(1_000_000)
                val before = runBlocking { sent.untilItStands() }
                assertTrue(before < 200, "The catalog sent $before parts of 64 KiB.")
            }
            // A browser that leaves stops the work.
            runBlocking { withTimeout(60.seconds) { stopped.await() } }
        }
    }

    private suspend fun AtomicInteger.untilItStands(): Int = withTimeout(60.seconds) {
        var last = -1
        while (get() != last) {
            last = get()
            delay(1.seconds)
        }
        last
    }

    /** There is only one place. A browser that saw the end of a file can start the next export at once, also when the gateway still ends the call before. */
    @Test
    fun thePlaceIsFreeBeforeTheBrowserSeesTheEnd() = withExport({ emit(coverChunk(ByteArray(10))) }) { send ->
        repeat(TIMES) {
            val response = send()
            assertEquals(200, response.statusCode())
            assertTrue(response.body().readAllBytes().isNotEmpty())
        }
    }

    /** Ktor ends the answer for such a client in another way. Some proxies send this header with each request. */
    @Test
    fun aFailureNeverSendsTheEndToAClientThatClosesToo() {
        val fakes = ExportFakes()
        val picture = flow {
            pictureOf(CANARY).collect(::emit)
            error("The disk broke.")
        }
        RunningGateway(
            fakes.Catalog(picture = picture), fakes.Library(), FakeSessions(), sharing = fakes.Sharing(), exports = ExportLimits(pause = Duration.ZERO),
            imports = fakes.Imports(),
        ).use { gateway ->
            val body = """{"privateNotes":true}"""
            val request = "POST /api/v1/library/export HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\nContent-Type: application/json\r\n" +
                "Cookie: art_library_session=${TOKEN.encodeURLParameter()}\r\nContent-Length: ${body.length}\r\n\r\n$body"
            repeat(TIMES) {
                val answer = Socket(LOOPBACK, gateway.port).use { socket ->
                    socket.soTimeout = 60_000
                    socket.getOutputStream().run {
                        write(request.encodeToByteArray())
                        flush()
                    }
                    val bytes = ByteArrayOutputStream()
                    try {
                        socket.getInputStream().copyTo(bytes)
                    } catch (_: IOException) {
                        // The gateway broke the connection.
                    }
                    bytes.toString(Charsets.ISO_8859_1)
                }
                assertTrue(answer.isEmpty() || answer.startsWith("HTTP/1.1 200"), answer.take(200))
                assertFalse(answer.endsWith("\r\n0\r\n\r\n"), "The answer looks complete.")
            }
        }
    }

    private companion object {
        /** The end of a failed answer is a race between two threads, so one answer proves nothing. */
        const val TIMES = 200
    }
}
