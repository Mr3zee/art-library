package io.github.mr3zee.artlibrary.gateway.conformance

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.gateway.FakeSessions
import io.github.mr3zee.artlibrary.gateway.TOKEN
import io.github.mr3zee.artlibrary.gateway.TimeLimits
import io.github.mr3zee.artlibrary.gateway.covers.coverChunk
import io.github.mr3zee.artlibrary.gateway.covers.coverHeader
import io.github.mr3zee.artlibrary.gateway.unused
import io.ktor.http.encodeURLParameter
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import java.io.IOException
import java.io.InputStream
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

/** The behavior of a cover response on a real connection. */
class CoverStreamTest {
    private fun withCover(
        cover: suspend FlowCollector<ReadCoverResponse>.() -> Unit,
        limits: TimeLimits = TimeLimits(),
        test: (HttpResponse<InputStream>) -> Unit,
    ) {
        val catalog = object : CatalogService by unused() {
            override fun readCover(message: ReadCoverRequest): Flow<ReadCoverResponse> = flow(cover)
        }
        RunningGateway(catalog, unused(), FakeSessions(), limits).use { gateway ->
            HttpClient.newHttpClient().use { client ->
                val request = HttpRequest.newBuilder(URI("${gateway.url}/api/v1/covers/k"))
                    .header("Cookie", "art_library_session=${TOKEN.encodeURLParameter()}")
                    .build()
                test(client.send(request, HttpResponse.BodyHandlers.ofInputStream()))
            }
        }
    }

    @Test
    fun sendsFirstChunkBeforeTheLastOneExists() {
        val received = CompletableDeferred<Unit>()
        withCover({
            // Ktor sends the bytes to the network in blocks of 64 KiB.
            emit(coverHeader(65_538))
            emit(coverChunk(ByteArray(65_536)))
            received.await()
            emit(coverChunk(byteArrayOf(3, 4)))
        }) { response ->
            assertContentEquals(ByteArray(65_536), response.body().readNBytes(65_536))
            received.complete(Unit)
            assertContentEquals(byteArrayOf(3, 4), response.body().readAllBytes())
        }
    }

    // The client sends nothing during a download, and the connection isn't silent.
    @Test
    fun keepsSlowDownload() = withCover(
        cover = {
            emit(coverHeader(20 * 65_536))
            repeat(20) {
                delay(100.milliseconds)
                emit(coverChunk(ByteArray(65_536)))
            }
        },
        limits = TimeLimits(request = 500.milliseconds, silence = 1.seconds),
    ) { response -> assertEquals(20 * 65_536, response.body().readAllBytes().size) }

    // The browser must not store an incomplete image as a complete one.
    @Test
    fun breaksConnectionWhenStreamFails() {
        val failures = listOf<suspend () -> Unit>(
            { throw GrpcStatusCode.INTERNAL.asException() },
            { throw GrpcStatusCode.UNAVAILABLE.asException() },
            // The stream ends too early.
            {},
        )
        for (failure in failures) withCover({
            emit(coverHeader(1_000))
            emit(coverChunk(byteArrayOf(1, 2)))
            failure()
        }) { response ->
            assertEquals(200, response.statusCode())
            assertFailsWith<IOException> { response.body().readAllBytes() }
        }
    }

    @Test
    fun stopsStreamWhenBrowserLeaves() {
        val stopped = CompletableDeferred<Unit>()
        withCover({
            try {
                emit(coverHeader(1_000_000_000))
                while (true) emit(coverChunk(ByteArray(65_536)))
            } finally {
                stopped.complete(Unit)
            }
        }) { response ->
            response.body().run {
                readNBytes(2)
                close()
            }
            runBlocking { withTimeout(20.seconds) { stopped.await() } }
        }
    }
}
