package io.github.mr3zee.artlibrary.catalog.source

import io.github.mr3zee.artlibrary.catalog.FakeWeb
import io.github.mr3zee.artlibrary.catalog.noLimit
import io.github.mr3zee.artlibrary.domain.BookLimits
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.runBlocking
import java.io.IOException
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull

class SourceHttpTest {
    private val web = FakeWeb()
    private val http = SourceHttp(web.engine, "TestAgent", OpenTelemetry.noop(), noLimit)
    private val image = byteArrayOf(1, 2, 3)

    @Test
    fun followsRedirectsBetweenCoverHosts() = runBlocking {
        web.redirect("https://covers.openlibrary.org/b/id/1-L.jpg?default=false", "https://archive.org/download/1")
        web.redirect("https://archive.org/download/1", "https://ia800603.us.archive.org/view?file=1")
        web.bytes("https://ia800603.us.archive.org/view?file=1", image)
        web.redirect("https://books.google.com/books?id=1", "/books/content?id=1")
        web.bytes("https://books.google.com/books/content?id=1", image)
        assertContentEquals(image, http.downloadCover("https://covers.openlibrary.org/b/id/1-L.jpg?default=false"))
        assertContentEquals(image, http.downloadCover("https://books.google.com/books?id=1"))
    }

    private val forbidden = listOf(
        "http://covers.openlibrary.org/x",
        "https://covers.openlibrary.org:8443/x",
        "https://user@covers.openlibrary.org/x",
        "https://covers.openlibrary.org@127.0.0.1/x",
        "https://covers.openlibrary.org.evil.example/x",
        "https://us.archive.org.evil.example/x",
        "https://evilus.archive.org/x",
        "https://127.0.0.1/x",
        "https://localhost/x",
        "file:///etc/passwd",
        "//evil.example/x",
    )

    @Test
    fun requestsOnlyAllowedCoverAddresses() = runBlocking {
        web.bytes("*", image)
        for (url in forbidden) assertFailsWith<IOException>(url) { http.downloadCover(url) }
        assertEquals(0, web.requests.size)

        for (url in forbidden) {
            web.redirect("https://archive.org/start", url)
            assertFailsWith<IOException>(url) { http.downloadCover("https://archive.org/start") }
        }
        assertEquals(setOf("https://archive.org/start"), web.requests.map { it.url.toString() }.toSet())
    }

    @Test
    fun redirectReplacesTheQuery() = runBlocking {
        val start = "https://archive.org/a?default=false&x=1"
        web.redirect(start, "/b?x=2")
        web.redirect("https://archive.org/b?x=2", "https://archive.org/c")
        web.bytes("https://archive.org/c", image)
        assertContentEquals(image, http.downloadCover(start))
        assertEquals(
            listOf(start, "https://archive.org/b?x=2", "https://archive.org/c"),
            web.requests.map { it.url.toString() },
        )
    }

    @Test
    fun jsonRedirectsStayOnTheHost() = runBlocking<Unit> {
        web.text("https://openlibrary.org/b", "{}")
        web.redirect("https://openlibrary.org/a", "/b")
        assertNotNull(http.getJson("https://openlibrary.org/a"))
        web.redirect("https://openlibrary.org/a", "https://archive.org/b")
        assertFailsWith<IOException> { http.getJson("https://openlibrary.org/a") }
    }

    @Test
    fun stopsAfterTooManyRedirects() = runBlocking {
        web.redirect("https://archive.org/loop", "https://archive.org/loop")
        assertFailsWith<IOException> { http.downloadCover("https://archive.org/loop") }
        assertEquals(6, web.requests.size)
    }

    @Test
    fun limitsTheSizeOfTheAnswer() = runBlocking<Unit> {
        web.bytes("https://archive.org/1", ByteArray(BookLimits.COVER_MAX_BYTES))
        assertEquals(BookLimits.COVER_MAX_BYTES, http.downloadCover("https://archive.org/1").size)
        web.bytes("https://archive.org/1", ByteArray(BookLimits.COVER_MAX_BYTES + 1))
        assertFailsWith<SourceException> { http.downloadCover("https://archive.org/1") }

        web.text("https://openlibrary.org/1", "{}".padEnd(SourceHttp.MAX_JSON_BYTES))
        assertNotNull(http.getJson("https://openlibrary.org/1"))
        web.text("https://openlibrary.org/1", "{}".padEnd(SourceHttp.MAX_JSON_BYTES + 1))
        assertFailsWith<SourceException> { http.getJson("https://openlibrary.org/1") }
    }
}
