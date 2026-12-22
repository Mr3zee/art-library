package io.github.mr3zee.artlibrary.catalog.source

import io.github.mr3zee.artlibrary.catalog.FakeWeb
import io.github.mr3zee.artlibrary.catalog.GOOGLE_BOOKS
import io.github.mr3zee.artlibrary.catalog.STORY_ISBN
import io.github.mr3zee.artlibrary.catalog.addGoogleStory
import io.github.mr3zee.artlibrary.catalog.core.Candidate
import io.github.mr3zee.artlibrary.catalog.core.EditionData
import io.github.mr3zee.artlibrary.catalog.core.EditionSource
import io.github.mr3zee.artlibrary.catalog.core.SourceEdition
import io.github.mr3zee.artlibrary.catalog.noLimit
import io.ktor.http.HttpStatusCode
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.runBlocking
import java.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull

class GoogleBooksTest {
    private val web = FakeWeb()
    private val source = GoogleBooks(SourceHttp(web.engine, "TestAgent", OpenTelemetry.noop(), noLimit), "secret")

    @Test
    fun findsVolumeByIsbn() = runBlocking {
        web.addGoogleStory()
        val expected = SourceEdition(
            source = EditionSource.GOOGLE_BOOKS,
            key = "zyTCAlFPjgYC",
            workKey = "zyTCAlFPjgYC",
            workTitle = "The Google story",
            data = EditionData(
                title = "The Google story",
                authors = listOf("David A. Vise", "Mark Malseed"),
                publisher = "Random House Digital, Inc.",
                publishDate = "2005-11-15",
                pageCount = 207,
                language = "en",
                heightMm = 240,
                widthMm = 160,
                thicknessMm = 27,
                isbn13 = STORY_ISBN,
            ),
            isbns = setOf(STORY_ISBN),
            coverUrl = "https://books.google.com/books?id=zyTCAlFPjgYC&printsec=frontcover&img=1&zoom=4&source=gbs_api",
        )
        assertEquals(expected, source.findByIsbn(isbn(STORY_ISBN)))
        assertEquals(expected, source.findByKey("zyTCAlFPjgYC"))
    }

    @Test
    fun sendsKeyOnlyInHeader() = runBlocking {
        web.addGoogleStory()
        source.findByIsbn(isbn(STORY_ISBN))
        assertEquals(setOf("secret"), web.requests.map { it.headers["X-Goog-Api-Key"] }.toSet())
        assertFalse(web.requests.any { "secret" in it.url.toString() })
    }

    @Test
    fun returnsNullForUnknownVolume() = runBlocking {
        web.json("$GOOGLE_BOOKS?q*", "googlebooks/search-none.json")
        assertNull(source.findByIsbn(isbn("9799999999990")))
        assertNull(source.findByKey("zzz"))
        // The search returned a volume with another ISBN.
        web.json("$GOOGLE_BOOKS?q*", "googlebooks/search-google-story.json")
        assertNull(source.findByIsbn(isbn("9780140328721")))
    }

    @Test
    fun searches() = runBlocking {
        web.json("$GOOGLE_BOOKS?q*", "googlebooks/search-google-story.json")
        val expected = Candidate(
            EditionSource.GOOGLE_BOOKS, "zyTCAlFPjgYC", "The Google story",
            listOf("David A. Vise", "Mark Malseed"), 2005, STORY_ISBN, "Random House Digital, Inc.",
        )
        assertEquals(listOf(expected), source.search("google story", limit = 50))
        // Google rejects a larger number.
        assertEquals("40", web.requests.single().url.parameters["maxResults"])
    }

    @Test
    fun failsWhenTheQuotaIsUsed() = runBlocking<Unit> {
        web.json("$GOOGLE_BOOKS*", "googlebooks/quota-exceeded.json", HttpStatusCode.TooManyRequests)
        assertFailsWith<IOException> { source.findByIsbn(isbn(STORY_ISBN)) }
        assertFailsWith<IOException> { source.findByKey("zyTCAlFPjgYC") }
        assertFailsWith<IOException> { source.search("x", limit = 1) }
    }
}
