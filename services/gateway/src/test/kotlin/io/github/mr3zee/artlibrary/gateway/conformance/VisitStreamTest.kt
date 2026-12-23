package io.github.mr3zee.artlibrary.gateway.conformance

import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendCoverResponse
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryResponse
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.gateway.FakeSessions
import io.github.mr3zee.artlibrary.gateway.TOKEN
import io.github.mr3zee.artlibrary.gateway.unused
import io.ktor.http.encodeURLParameter
import java.net.Socket
import kotlin.test.Test
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout

/** A visit on a real connection. */
class VisitStreamTest {
    /** Never answers. */
    private class SlowVisits : VisitService {
        val started = CompletableDeferred<Unit>()
        val stopped = CompletableDeferred<Unit>()

        private suspend fun waitForever(): Nothing {
            started.complete(Unit)
            try {
                awaitCancellation()
            } finally {
                stopped.complete(Unit)
            }
        }

        override suspend fun readFriendLibrary(message: ReadFriendLibraryRequest): ReadFriendLibraryResponse = waitForever()
        override fun readFriendCover(message: ReadFriendCoverRequest): Flow<ReadFriendCoverResponse> = flow { waitForever() }
    }

    /** The federation service has only a few places for the visits of one account. */
    @Test
    fun stopsWhenBrowserLeaves() {
        for (path in listOf("library", "items/i/cover")) {
            val visits = SlowVisits()
            RunningGateway(unused(), unused(), FakeSessions(), visits = visits).use { gateway ->
                Socket("127.0.0.1", gateway.port).use { socket ->
                    val request = "GET /api/v1/friends/f/$path HTTP/1.1\r\nHost: localhost\r\n" +
                        "Cookie: art_library_session=${TOKEN.encodeURLParameter()}\r\n\r\n"
                    socket.getOutputStream().write(request.encodeToByteArray())
                    // Shorter than the time limit of the gateway for a visit and for a cover.
                    runBlocking { withTimeout(10.seconds) { visits.started.await() } }
                }
                runBlocking { withTimeout(10.seconds) { visits.stopped.await() } }
            }
        }
    }
}
