package io.github.mr3zee.artlibrary.gateway.conformance

import io.github.mr3zee.artlibrary.federation.v1.SharedEdition
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryBatch
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.SharedRead
import io.github.mr3zee.artlibrary.federation.v1.invoke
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
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import java.io.IOException
import java.net.Socket
import org.junit.jupiter.api.Tag
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds

/** A browser that doesn't read a complete library must not hold the memory of the gateway. */
@Tag("timing")
class SlowReaderTest {
    /** Four answers of 14 MB fit into the memory of one account: half of 128 MiB with the heap of the tests. */
    private val text = "r".repeat(7_000)

    private val visits = object : VisitService by unused() {
        override fun readFriendLibrary(message: ReadFriendLibraryRequest): Flow<ReadFriendLibraryResponse> = flow {
            emit(ReadFriendLibraryResponse { part = ReadFriendLibraryResponse.Part.Header(SharedLibraryHeader { itemCount = 2_000 }) })
            repeat(40) {
                val batch = SharedLibraryBatch {
                    items = List(50) {
                        SharedItem {
                            id = "i"
                            edition = SharedEdition { title = "T" }
                            reads = listOf(SharedRead { review = text })
                        }
                    }
                }
                emit(ReadFriendLibraryResponse { part = ReadFriendLibraryResponse.Part.Batch(batch) })
            }
        }
    }

    private val library = object : LibraryService by unused() {
        override suspend fun getLibrary(message: GetLibraryRequest) = GetLibraryResponse {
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

    @Test
    fun slowReaderLosesTheAnswerAndFreesThePlace() {
        val limits = TimeLimits(answer = 1_000.milliseconds)
        for (path in listOf("friends/f/library", "library")) {
            RunningGateway(unused(), library, FakeSessions(), limits, visits).use { gateway ->
                val memory = PlatformDependent.usedDirectMemory()
                val slow = List(4) { gateway.open(path) }
                // The first byte arrives, so all places of the account are in use.
                for (socket in slow) assertEquals('H'.code, socket.getInputStream().read())
                // The four answers have 56 MB. They wait on the heap, where the limits count them, and not in the buffers of Netty.
                assertTrue(PlatformDependent.usedDirectMemory() - memory < 20_000_000, path)
                gateway.open(path).use { assertTrue(it.readAll() > 14_000_000, path) }
                for (socket in slow) socket.use { assertTrue(it.readAll() < 14_000_000, path) }
            }
        }
    }
}
