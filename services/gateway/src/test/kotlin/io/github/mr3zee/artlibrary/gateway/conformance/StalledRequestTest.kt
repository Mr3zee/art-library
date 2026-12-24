package io.github.mr3zee.artlibrary.gateway.conformance

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverResponse
import io.github.mr3zee.artlibrary.gateway.FakeSessions
import io.github.mr3zee.artlibrary.gateway.TOKEN
import io.github.mr3zee.artlibrary.gateway.TimeLimits
import io.github.mr3zee.artlibrary.gateway.unused
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionRequest
import io.ktor.http.encodeURLParameter
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.Tag
import java.io.IOException
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit.SECONDS
import kotlin.concurrent.thread
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.fail
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

/**
 * A client that stops in the middle of a request must not hold its connection.
 *
 * The tests wait for the end of the connection, so a slow computer makes them slower and doesn't break them. The
 * only race is between an answer and [TimeLimits.silence]. The first request loads the classes and connects to the
 * services, so [start] sends it before the tests.
 */
@Tag("timing")
class StalledRequestTest {
    companion object {
        private val sessionChecks = LinkedBlockingQueue<String>()
        private val uploads = LinkedBlockingQueue<Int>()
        private lateinit var gateway: RunningGateway

        @BeforeAll
        @JvmStatic
        fun start() {
            val sessions = object : FakeSessions() {
                override suspend fun resolveSession(message: ResolveSessionRequest) =
                    super.resolveSession(message).also { sessionChecks += message.sessionToken }
            }
            val catalog = object : CatalogService by unused() {
                override suspend fun uploadCover(message: UploadCoverRequest): UploadCoverResponse {
                    uploads += message.content.size
                    throw GrpcStatusCode.INVALID_ARGUMENT.asException()
                }
            }
            val limits = TimeLimits(
                body = 500.milliseconds,
                uploadBody = 500.milliseconds,
                rest = 500.milliseconds,
                silence = 5.seconds,
            )
            gateway = RunningGateway(catalog, unused(), sessions, limits)
            repeat(20) { if (runCatching { upload(size = 1) }.getOrNull()?.contains(" 400 ") == true) return }
            fail("The gateway doesn't answer.")
        }

        @AfterAll
        @JvmStatic
        fun stop() = gateway.close()

        /** Sends a complete upload. Returns the first line of the answer. */
        private fun upload(size: Int): String = send(post("covers", "image/png", length = size) + ByteArray(size))

        private fun send(request: ByteArray): String = connect().use { socket ->
            socket.getOutputStream().write(request)
            socket.getInputStream().bufferedReader().readLine()
        }

        /** The timeout only ends a test that hangs. */
        private fun connect() = Socket("127.0.0.1", gateway.port).apply { soTimeout = 60_000 }

        /** @param length `null` for a body in chunks */
        private fun post(path: String, contentType: String, length: Int? = 1_000_000, cookie: Boolean = true) =
            buildString {
                append("POST /api/v1/$path HTTP/1.1\r\nHost: localhost\r\nContent-Type: $contentType\r\n")
                if (cookie) append("Cookie: art_library_session=${TOKEN.encodeURLParameter()}\r\n")
                append(if (length == null) "Transfer-Encoding: chunked" else "Content-Length: $length")
                append("\r\n\r\n")
            }.toByteArray()
    }

    /**
     * Sends [start], and then one more byte each 100 ms when [trickle] is true. Returns all that the gateway sends
     * until it closes the connection.
     */
    private fun answer(start: ByteArray, trickle: Boolean = false): String = connect().use { socket ->
        socket.getOutputStream().write(start)
        if (trickle) {
            thread(isDaemon = true) {
                try {
                    while (true) {
                        Thread.sleep(100)
                        socket.getOutputStream().write('a'.code)
                    }
                } catch (_: IOException) {
                    // The connection is closed.
                }
            }
        }
        val answer = StringBuilder()
        try {
            while (true) answer.append(socket.getInputStream().read().takeIf { it >= 0 }?.toChar() ?: break)
        } catch (_: SocketTimeoutException) {
            fail("The connection is still open. Answer: $answer")
        } catch (_: IOException) {
            // The gateway can also reset the connection.
        }
        answer.toString()
    }

    /** Runs [calls] at the same time, because each one waits until the gateway closes the connection. */
    private fun together(vararg calls: () -> Unit) =
        Executors.newCachedThreadPool().use { pool -> pool.invokeAll(calls.map { Callable(it) }).forEach { it.get() } }

    @Test
    fun closesSilentConnections() = together(
        { assertEquals("", answer(ByteArray(0))) },
        { assertEquals("", answer("GET /api/v1/health HTTP/1.1\r\nHost: loc".toByteArray())) },
        {
            val answer = answer("GET /api/v1/health HTTP/1.1\r\nHost: localhost\r\n\r\n".toByteArray())
            assertContains(answer, """{"status":"ok"}""")
        },
    )

    @Test
    fun limitsTimeOfBody() {
        fun assertTimeout(request: ByteArray, trickle: Boolean) {
            val answer = answer(request + '{'.code.toByte(), trickle)
            assertContains(answer, "HTTP/1.1 408 ")
            assertContains(answer, """{"code":"BAD_REQUEST","message":"The request took too long."}""")
        }

        val json = post("library/shelves?wing=BOOKS", "application/json")
        val cover = post("covers", "image/png")
        together(
            { assertTimeout(json, trickle = false) },
            { assertTimeout(json, trickle = true) },
            { assertTimeout(cover, trickle = false) },
            { assertTimeout(cover, trickle = true) },
            {
                // The gateway answers before it reads the body.
                val answer = answer(post("library/shelves?wing=BOOKS", "application/json", cookie = false), trickle = true)
                assertContains(answer, "HTTP/1.1 401 ")
            },
        )
    }

    @Test
    fun storesNoCoverOfBrokenUpload() {
        val inChunks = post("covers", "image/png", length = null)
        val broken = listOf(
            post("covers", "image/png", length = 300_000) + ByteArray(3),
            // In the middle of a chunk, and before the last chunk.
            inChunks + chunk(300_000).copyOf(1_000),
            inChunks + chunk(300_000),
        )
        sessionChecks.clear()
        uploads.clear()
        for (request in broken) connect().use { socket ->
            socket.getOutputStream().write(request)
            // The gateway reads the body after it has the session.
            assertEquals(TOKEN, sessionChecks.poll(60, SECONDS))
        }
        // Without the check, the gateway sends the incomplete images at once.
        assertEquals(null, uploads.poll(1, SECONDS))
        assertContains(upload(size = 300_000), " 400 ")
        assertContains(send(inChunks + chunk(200_000) + chunk(100_000) + chunk(0)), " 400 ")
        assertEquals(listOf(300_000, 300_000), uploads.toList())
    }

    private fun chunk(size: Int) = "${size.toString(16)}\r\n".toByteArray() + ByteArray(size) + "\r\n".toByteArray()
}
