package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.milliseconds

class GatewayHttpTest {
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
}
