package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.api.library.Library
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.engine.mock.toByteArray
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.ByteArrayContent
import io.ktor.http.headersOf
import io.ktor.utils.io.ByteChannel
import io.ktor.utils.io.close
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

class GatewayHttpTest {
    private val jsonHeaders = headersOf(HttpHeaders.ContentType, "application/json")

    private fun engine(status: HttpStatusCode, contentType: String, body: String) =
        MockEngine { respond(body, status, headersOf(HttpHeaders.ContentType, contentType)) }

    private suspend fun lookupFailure(engine: MockEngine): GatewayException =
        assertFailsWith<GatewayException> { GatewayClient("http://gateway", engine).books.lookup("9780306406157") }

    @Test
    fun readsEditionOfNewerGateway() = runTest {
        val engine = engine(
            HttpStatusCode.OK,
            "application/json",
            """{"edition":{"id":"1","title":"T","authors":["A","B"],"source":"NEW_SOURCE","sourceKey":"K","pages":96}}""",
        )

        assertEquals(
            BookEdition(id = "1", title = "T", authors = listOf("A", "B"), source = BookSource.UNKNOWN, sourceKey = "K"),
            GatewayClient("http://gateway", engine).books.lookup("0-14-032872-6"),
        )
        assertEquals(
            "http://gateway/api/v1/books/lookup?isbn=0-14-032872-6",
            engine.requestHistory.single().url.toString(),
        )
    }

    @Test
    fun readsLibraryOfOlderAndNewerGateway() = runTest {
        val library = Library(emptyList(), emptyList(), emptyList(), emptyList(), emptyList(), revision = 3)
        val fields = """"shelves":[],"cart":[],"items":[],"customStatuses":[],"editions":[],"revision":3"""
        val answers = mapOf(
            "{$fields}" to library,
            """{$fields,"accountId":"a"}""" to library.copy(accountId = "a"),
            """{$fields,"accountId":"a","newField":{"b":1}}""" to library.copy(accountId = "a"),
        )
        for ((json, expected) in answers) {
            val engine = engine(HttpStatusCode.OK, "application/json", json)
            assertEquals(expected, GatewayClient("http://gateway", engine).library.getLibrary())
        }
    }

    @Test
    fun readsApiError() = runTest {
        val exception = lookupFailure(
            engine(
                HttpStatusCode.NotFound,
                "application/json",
                """{"code":"EDITION_NOT_FOUND","message":"No edition."}""",
            ),
        )
        assertEquals(404, exception.status)
        assertEquals(ApiErrorCode.EDITION_NOT_FOUND, exception.error?.code)
        assertEquals("No edition.", exception.message)
    }

    @Test
    fun acceptsUnknownErrorCode() = runTest {
        val exception = lookupFailure(
            engine(HttpStatusCode.Gone, "application/json", """{"code":"FROM_THE_FUTURE","message":"Gone."}"""),
        )
        assertEquals(ApiErrorCode.UNKNOWN, exception.error?.code)
        assertEquals("Gone.", exception.message)
    }

    @Test
    fun reportsStatusWhenErrorIsNotJson() = runTest {
        val exception = lookupFailure(engine(HttpStatusCode.BadGateway, "text/html", "<html>"))
        assertEquals(502, exception.status)
        assertNull(exception.error)
    }

    @Test
    fun reportsUnreadableSuccess() = runTest {
        assertEquals(200, lookupFailure(engine(HttpStatusCode.OK, "text/html", "<html>")).status)
    }

    @Test
    fun wrapsNetworkFailure() = runTest {
        // The JavaScript engine throws an Error, not an Exception.
        val exception = lookupFailure(MockEngine { throw Error("Fail to fetch") })
        assertNull(exception.status)
        assertEquals("The server doesn't answer. Check the connection.", exception.message)
    }

    @Test
    fun limitsTime() = runTest {
        val http = GatewayHttp("http://gateway", MockEngine { awaitCancellation() }, timeout = 20.milliseconds)
        assertNull(assertFailsWith<GatewayException> { http.get<BookEdition>("books/lookup") }.status)
    }

    @Test
    fun givesUploadMoreTime() = runTest {
        val engine = MockEngine { request ->
            if (request.body.contentLength != 1L) awaitCancellation()
            delay(100.milliseconds)
            respond("", HttpStatusCode.NoContent)
        }
        val http = GatewayHttp("http://gateway", engine, timeout = 20.milliseconds, uploadTimeout = 60.seconds)
        http.upload<Unit>("covers", ByteArrayContent(byteArrayOf(1)))
        assertFailsWith<GatewayException> { http.post<Unit>("covers") }
    }

    @Test
    fun knowsWhenResultIsUnknown() = runTest {
        val results = listOf(200, 302, 400, 404, 409, 499, 500, 503).associateWith { status ->
            lookupFailure(engine(HttpStatusCode.fromValue(status), "text/html", "<html>")).isResultUnknown
        }
        assertEquals(listOf(400, 404, 409, 499), results.filterValues { !it }.keys.toList())
        assertEquals(true, lookupFailure(MockEngine { throw Error("Fail to fetch") }).isResultUnknown)
    }

    @Test
    fun hasNoStatusWhenConnectionBreaksInBody() = runTest {
        val engine = MockEngine {
            val body = ByteChannel().apply { close(IOException("reset")) }
            respond(body, HttpStatusCode.OK, jsonHeaders)
        }
        // The result of a change is unknown for the caller, as without a response.
        assertNull(lookupFailure(engine).status)
    }

    @Test
    fun passesCancellationOfCaller() = runTest {
        val http = GatewayHttp("http://gateway", MockEngine { awaitCancellation() })
        assertNull(withTimeoutOrNull(10.milliseconds) { http.get<BookEdition>("books/lookup") })
    }

    @Test
    fun encodesIdsAndLeavesOutAbsentParameters() = runTest {
        val engine = engine(HttpStatusCode.OK, "application/json", """{"revision":1}""")
        GatewayClient("http://gateway", engine).library.run {
            deleteShelf("a/b?c", "d&e")
            deleteShelf("s")
        }
        assertEquals(
            listOf(
                "http://gateway/api/v1/library/shelves/a%2Fb%3Fc?moveItemsTo=d%26e",
                "http://gateway/api/v1/library/shelves/s",
            ),
            engine.requestHistory.map { it.url.toString() },
        )
    }

    @Test
    fun sendsJsonBody() = runTest {
        val engine = engine(HttpStatusCode.OK, "application/json", """{"revision":1}""")
        GatewayClient("http://gateway", engine).library.setFormat("i", null)

        val request = engine.requestHistory.single()
        assertEquals(HttpMethod.Put, request.method)
        assertEquals(ContentType.Application.Json, request.body.contentType?.withoutParameters())
        assertEquals("""{"format":null}""", request.body.toByteArray().decodeToString())
    }

    @Test
    fun acceptsEmptyResponse() = runTest {
        val engine = MockEngine { respond("", HttpStatusCode.NoContent) }
        GatewayClient("http://gateway", engine).auth.logout()
        assertEquals("http://gateway/api/v1/auth/logout", engine.requestHistory.single().url.toString())
    }

    @Test
    fun sendsFileWithoutTypeAsUnknownBytes() = runTest {
        val engine = engine(HttpStatusCode.UnsupportedMediaType, "text/plain", "")
        val books = GatewayClient("http://gateway", engine).books
        assertFailsWith<GatewayException> { books.uploadCover(byteArrayOf(1), contentType = "") }
        assertEquals(ContentType.Application.OctetStream, engine.requestHistory.single().body.contentType)
    }
}
