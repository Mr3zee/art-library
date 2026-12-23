package io.github.mr3zee.artlibrary.gateway.conformance

import io.github.mr3zee.artlibrary.federation.v1.SharedEdition
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedRead
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.FriendLibraryPage
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryResponse
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.gateway.FakeSessions
import io.github.mr3zee.artlibrary.gateway.TOKEN
import io.github.mr3zee.artlibrary.gateway.TimeLimits
import io.github.mr3zee.artlibrary.gateway.unused
import io.github.mr3zee.artlibrary.library.v1.Cart
import io.github.mr3zee.artlibrary.library.v1.CustomStatuses
import io.github.mr3zee.artlibrary.library.v1.GetLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.GetLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.Shelf
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.http.encodeURLParameter
import io.netty.util.internal.PlatformDependent
import java.io.IOException
import java.net.Socket
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit.SECONDS
import kotlin.concurrent.thread
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource
import kotlinx.coroutines.sync.Semaphore
import org.junit.jupiter.api.Tag

/** A browser that doesn't read a complete library must not hold the memory of the gateway. */
@Tag("timing")
class SlowReaderTest {
    /** Four answers of 14 MB fit into the memory of one account: half of 128 MiB with the heap of the tests. */
    private val text = "r".repeat(7_000)

    /** The calls to the services wait here while it is closed. Each one already has a place of the account. */
    private class Gate {
        @Volatile
        var isClosed = false
        val waiting = java.util.concurrent.Semaphore(0)
        val turns = Semaphore(PLACES, acquiredPermits = PLACES)

        suspend fun pass() {
            if (!isClosed) return
            waiting.release()
            turns.acquire()
        }
    }

    private val gate = Gate()

    private val visits = object : VisitService by unused() {
        override suspend fun readFriendLibrary(message: ReadFriendLibraryRequest): ReadFriendLibraryResponse {
            gate.pass()
            return ReadFriendLibraryResponse {
                result = ReadFriendLibraryResponse.Result.Page(FriendLibraryPage {
                    library = SharedLibraryHeader { itemCount = 2_000 }
                    items = List(2_000) {
                        SharedItem {
                            id = "i"
                            edition = SharedEdition { title = "T" }
                            reads = listOf(SharedRead { review = text })
                        }
                    }
                })
            }
        }
    }

    private val library = object : LibraryService by unused() {
        override suspend fun getLibrary(message: GetLibraryRequest): GetLibraryResponse {
            gate.pass()
            return GetLibraryResponse {
                shelves = List(2_000) {
                    Shelf {
                        id = "s"
                        name = text
                    }
                }
                cart = Cart {}
                customStatuses = CustomStatuses {}
            }
        }
    }

    private fun RunningGateway.open(path: String) = Socket("127.0.0.1", port).also { socket ->
        // Only for a test that hangs.
        socket.soTimeout = 60_000
        val request = "GET /api/v1/$path HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n" +
            "Cookie: art_library_session=${TOKEN.encodeURLParameter()}\r\n\r\n"
        socket.getOutputStream().write(request.encodeToByteArray())
    }

    /** Returns the number of bytes until the end of the connection. */
    private fun Socket.readAll(): Long {
        val buffer = ByteArray(65_536)
        var size = 0L
        try {
            while (true) size += getInputStream().read(buffer).takeIf { it >= 0 } ?: break
        } catch (_: IOException) {
            // The gateway broke the connection.
        }
        return size
    }

    /**
     * Works without a read, so it finds a gateway that closes the connection only after the browser reads. The end of the
     * connection waits behind the answer, but a closed connection refuses new bytes.
     *
     * The time is shorter than the 10 seconds after which Ktor itself closes a connection whose browser reads nothing.
     */
    private fun Socket.isClosedByGateway(): Boolean {
        val end = TimeSource.Monotonic.markNow() + 5.seconds
        while (end.hasNotPassedNow()) {
            try {
                getOutputStream().write('\n'.code)
            } catch (_: IOException) {
                return true
            }
            Thread.sleep(10)
        }
        return false
    }

    /**
     * The four answers start at different times, so they also end at different times. One free place doesn't show that all of
     * them ended. The test reads from the slow readers only after four other requests have all the places.
     */
    @Test
    fun slowReaderLosesTheAnswerAndFreesThePlace() {
        val limits = TimeLimits(answer = 1_000.milliseconds)
        for (path in listOf("friends/f/library", "library")) {
            gate.isClosed = false
            RunningGateway(unused(), library, FakeSessions(), limits, visits).use { gateway ->
                val memory = PlatformDependent.usedDirectMemory()
                val slow = List(PLACES) { gateway.open(path) }
                // The first byte arrives, so each reader had a place of the account.
                for (socket in slow) assertEquals('H'.code, socket.getInputStream().read())
                // The four answers have 56 MB. They wait on the heap, where the limits count them, and not in the buffers of Netty.
                assertTrue(PlatformDependent.usedDirectMemory() - memory < 20_000_000, path)

                gate.isClosed = true
                val next = List(PLACES) { gateway.open(path) }
                // The time only ends a test that fails. The gateway refuses a request that waits 5 seconds for a place.
                assertTrue(gate.waiting.tryAcquire(PLACES, 20, SECONDS), "$path: ${gate.waiting.availablePermits()} free places")
                slow.first().use { assertTrue(it.isClosedByGateway(), path) }
                for (socket in slow.drop(1)) socket.use { assertTrue(it.readAll() < ANSWER_BYTES, path) }

                // Any of the four requests can get the turn.
                val sizes = LinkedBlockingQueue<Long>()
                for (socket in next) thread(isDaemon = true) { sizes += socket.use { it.readAll() } }
                gate.turns.release()
                assertTrue(checkNotNull(sizes.poll(60, SECONDS)) > ANSWER_BYTES, path)
            }
        }
    }

    private companion object {
        /** The answers of one account at the same time. */
        const val PLACES = 4
        const val ANSWER_BYTES = 14_000_000
    }
}
