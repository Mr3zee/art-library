package io.github.mr3zee.artlibrary.client.export

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.export.ExportRequest
import io.github.mr3zee.artlibrary.client.GatewayClient
import io.github.mr3zee.artlibrary.client.GatewayException
import io.github.mr3zee.artlibrary.client.memory.StoredZip
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.TextContent
import io.ktor.http.headersOf
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlinx.coroutines.test.runTest

class HttpExportApiTest {
    private val zip = StoredZip().run { entry("a.txt", ByteArray(200_000) { it.toByte() }) + end() }
    private val headers = headersOf(HttpHeaders.ContentDisposition, "attachment; filename=art-library-2026-12-22.zip")

    private suspend fun download(engine: MockEngine): Pair<String, List<ByteArray>> {
        val parts = mutableListOf<ByteArray>()
        val name = GatewayClient("http://gateway", engine).export.export(ExportRequest(privateNotes = false)) { parts += it }
        return name to parts
    }

    @Test
    fun getsTheFileInParts() = runTest {
        val engine = MockEngine { respond(zip, headers = headers) }
        val (name, parts) = download(engine)
        assertEquals("art-library-2026-12-22.zip", name)
        assertContentEquals(zip, parts.fold(ByteArray(0), ByteArray::plus))
        assertEquals(true, parts.size > 1 && parts.all { it.size <= 65_536 }, "${parts.map { it.size }}")
        val request = engine.requestHistory.single()
        assertEquals("POST http://gateway/api/v1/library/export", "${request.method.value} ${request.url}")
        assertEquals("""{"privateNotes":false}""", (request.body as TextContent).text)
    }

    /** A proxy can end the answer as if it was complete. */
    @Test
    fun anIncompleteFileIsAFailure() = runTest {
        for (length in listOf(0, 10, zip.size / 2, zip.size - 1)) {
            val exception = assertFailsWith<GatewayException> { download(MockEngine { respond(zip.copyOf(length), headers = headers) }) }
            assertNull(exception.status, "$length")
        }
    }

    @Test
    fun readsTheErrorOfTheGateway() = runTest {
        val engine = MockEngine {
            respond(
                """{"code":"TOO_MANY_REQUESTS","message":"Wait."}""", HttpStatusCode.TooManyRequests, headersOf(HttpHeaders.ContentType, "application/json"),
            )
        }
        val exception = assertFailsWith<GatewayException> { download(engine) }
        assertEquals(429 to ApiErrorCode.TOO_MANY_REQUESTS, exception.status to exception.error?.code)
    }

    @Test
    fun findsTheEndInPartsOfEachSize() {
        for (size in 1..30) {
            val end = ZipEnd()
            for (part in zip.toList().chunked(size)) end.add(part.toByteArray())
            assertEquals(true, end.isThere, "$size")
        }
    }
}
