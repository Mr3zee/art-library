package io.github.mr3zee.artlibrary.gateway.conformance

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverResponse
import io.github.mr3zee.artlibrary.gateway.FakeSessions
import io.github.mr3zee.artlibrary.gateway.TOKEN
import io.github.mr3zee.artlibrary.gateway.TimeLimits
import io.github.mr3zee.artlibrary.gateway.unused
import io.ktor.http.encodeURLParameter
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import java.io.IOException
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.fail
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

/** A client that stops in the middle of a request must not hold its connection. */
class StalledRequestTest {
    private val limits = TimeLimits(
        body = 500.milliseconds,
        uploadBody = 500.milliseconds,
        rest = 500.milliseconds,
        silence = 2.seconds,
    )

    /**
     * Sends [start], and then one more byte each 100 ms when [trickle] is true. Returns all that the gateway sends
     * until it closes the connection.
     */
    private fun answer(start: String, trickle: Boolean = false): String =
        RunningGateway(unused(), unused(), FakeSessions(), limits).use { gateway ->
            Socket("127.0.0.1", gateway.port).use { socket ->
                socket.soTimeout = 10_000
                socket.getOutputStream().run {
                    write(start.toByteArray())
                    flush()
                }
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
                    fail("The connection is still open after 10 seconds. Answer: $answer")
                } catch (_: IOException) {
                    // The gateway can also reset the connection.
                }
                answer.toString()
            }
        }

    private fun post(path: String, contentType: String, cookie: Boolean = true) = buildString {
        append("POST /api/v1/$path HTTP/1.1\r\nHost: localhost\r\nContent-Type: $contentType\r\n")
        if (cookie) append("Cookie: art_library_session=${TOKEN.encodeURLParameter()}\r\n")
        append("Content-Length: 1000000\r\n\r\n{")
    }

    @Test
    fun closesIdleConnection() {
        assertEquals("", answer(""))
    }

    @Test
    fun closesConnectionWithIncompleteHeaders() {
        assertEquals("", answer("GET /api/v1/health HTTP/1.1\r\nHost: loc"))
    }

    @Test
    fun closesIdleConnectionAfterResponse() {
        assertContains(answer("GET /api/v1/health HTTP/1.1\r\nHost: localhost\r\n\r\n"), """{"status":"ok"}""")
    }

    @Test
    fun limitsTimeOfBody() {
        for (trickle in listOf(false, true)) {
            for (request in listOf(post("library/shelves", "application/json"), post("covers", "image/png"))) {
                val answer = answer(request, trickle)
                assertContains(answer, "HTTP/1.1 408 ")
                assertContains(answer, """{"code":"BAD_REQUEST","message":"The request took too long."}""")
            }
        }
    }

    // The gateway answers before it reads the body.
    @Test
    fun limitsTimeOfUnusedBody() {
        val answer = answer(post("library/shelves", "application/json", cookie = false), trickle = true)
        assertContains(answer, "HTTP/1.1 401 ")
    }

    @Test
    fun storesNoCoverOfBrokenUpload() {
        val uploads = CopyOnWriteArrayList<Int>()
        val catalog = object : CatalogService by unused() {
            override suspend fun uploadCover(message: UploadCoverRequest): UploadCoverResponse {
                uploads += message.content.size
                throw GrpcStatusCode.INVALID_ARGUMENT.asException()
            }
        }
        RunningGateway(catalog, unused(), FakeSessions()).use { gateway ->
            fun upload(sent: Int) = Socket("127.0.0.1", gateway.port).use { socket ->
                val request = post("covers", "image/png").removeSuffix("{").replace("1000000", "300000")
                socket.getOutputStream().run {
                    write(request.toByteArray() + ByteArray(sent))
                    flush()
                }
                // The gateway must start to read the body before the connection breaks.
                Thread.sleep(500)
            }
            upload(sent = 3)
            Thread.sleep(500)
            upload(sent = 300_000)
        }
        assertEquals(listOf(300_000), uploads)
    }
}
