package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.HealthResponse
import kotlinx.coroutines.runBlocking
import java.net.InetAddress
import java.net.ServerSocket
import kotlin.concurrent.thread
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.milliseconds

/** The failures that need a real connection. */
class GatewayHttpSocketTest {
    /** Sends [response] and then closes the connection, or keeps it open. */
    private fun failure(response: String, keepOpen: Boolean): GatewayException =
        ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { server ->
            thread(isDaemon = true) {
                val socket = server.accept()
                socket.getOutputStream().run {
                    write(response.toByteArray())
                    flush()
                }
                if (!keepOpen) socket.close()
            }
            GatewayHttp("http://127.0.0.1:${server.localPort}", engine = null, timeout = 500.milliseconds).use { http ->
                assertFailsWith<GatewayException> { runBlocking { http.get<HealthResponse>("health") } }
            }
        }

    private fun incomplete(status: String) =
        "HTTP/1.1 $status\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{\"status\":"

    @Test
    fun hasNoStatusWithoutCompleteBody() {
        for (keepOpen in listOf(true, false)) {
            val exception = failure(incomplete("200 OK"), keepOpen)
            assertNull(exception.status)
            assertEquals("The library doesn't answer. Check the connection.", exception.message)
        }
    }

    @Test
    fun hasNoStatusWithoutServer() {
        val port = ServerSocket(0).use { it.localPort }
        GatewayHttp("http://127.0.0.1:$port", engine = null).use { http ->
            assertNull(assertFailsWith<GatewayException> { runBlocking { http.get<HealthResponse>("health") } }.status)
        }
    }
}
