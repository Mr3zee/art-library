package io.github.mr3zee.artlibrary.client

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.BookEdition
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

class GatewayClientTest {
    private fun client(status: HttpStatusCode, contentType: String, body: String): Pair<MockEngine, GatewayClient> {
        val engine = MockEngine { respond(body, status, headersOf(HttpHeaders.ContentType, contentType)) }
        return engine to GatewayClient("http://gateway", engine)
    }

    @Test
    fun readsEdition() = runTest {
        val (engine, client) = client(
            HttpStatusCode.OK,
            "application/json",
            """{"edition":{"title":"T","authors":["A","B"],"isbn13":"9780140328721"}}""",
        )

        assertEquals(BookEdition("T", listOf("A", "B"), "9780140328721"), client.lookupBook("0-14-032872-6"))
        assertEquals(
            "http://gateway/api/v1/books/lookup?isbn=0-14-032872-6",
            engine.requestHistory.single().url.toString(),
        )
    }

    @Test
    fun readsApiError() = runTest {
        val (_, client) = client(
            HttpStatusCode.NotFound,
            "application/json",
            """{"code":"EDITION_NOT_FOUND","message":"No edition."}""",
        )

        val exception = assertFailsWith<GatewayException> { client.lookupBook("9780306406157") }
        assertEquals(ApiErrorCode.EDITION_NOT_FOUND, exception.error?.code)
        assertEquals("No edition.", exception.message)
    }

    @Test
    fun reportsStatusWhenBodyIsNotJson() = runTest {
        val (_, client) = client(HttpStatusCode.BadGateway, "text/html", "<html>")

        val exception = assertFailsWith<GatewayException> { client.lookupBook("9780306406157") }
        assertEquals(502, exception.status)
        assertNull(exception.error)
    }
}
