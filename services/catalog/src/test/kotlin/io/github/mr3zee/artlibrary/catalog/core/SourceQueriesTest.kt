package io.github.mr3zee.artlibrary.catalog.core

import io.github.mr3zee.artlibrary.catalog.FakeWeb
import io.github.mr3zee.artlibrary.catalog.GOOGLE_BOOKS
import io.github.mr3zee.artlibrary.catalog.OPEN_LIBRARY
import io.github.mr3zee.artlibrary.catalog.STORY_ISBN
import io.github.mr3zee.artlibrary.catalog.addGoogleStory
import io.github.mr3zee.artlibrary.catalog.source.GoogleBooks
import io.github.mr3zee.artlibrary.catalog.source.OpenLibrary
import io.github.mr3zee.artlibrary.catalog.source.RateLimit
import io.github.mr3zee.artlibrary.catalog.source.SourceHttp
import io.github.mr3zee.artlibrary.catalog.source.isbn
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.testTimeSource
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

/** Lookups in virtual time, with the real rate limit. */
@OptIn(ExperimentalCoroutinesApi::class)
class SourceQueriesTest {
    private val isbns =
        listOf("9780441172719", "9780441478125", "9780553293357", "9780553283686", "9780441569595").map(::isbn)

    private fun TestScope.web() = FakeWeb(StandardTestDispatcher(testScheduler))

    private fun TestScope.queries(web: FakeWeb): SourceQueries {
        val limit = RateLimit(burst = 3, interval = 1.seconds, testTimeSource)
        val http = SourceHttp(web.engine, "TestAgent", OpenTelemetry.noop(), limit)
        return SourceQueries(listOf(OpenLibrary(http), GoogleBooks(http, "key")))
    }

    /** Open Library has all books and needs 600 ms for each answer. */
    private fun FakeWeb.addBooks() {
        isbns.forEachIndexed { index, isbn ->
            val key = "OL${index + 1}"
            on("$OPEN_LIBRARY/isbn/$isbn.json") {
                delay(600.milliseconds)
                respond("", HttpStatusCode.Found, headersOf(HttpHeaders.Location, "/books/${key}M.json"))
            }
            on("$OPEN_LIBRARY/books/${key}M.json") {
                delay(600.milliseconds)
                respond(
                    """{"key": "/books/${key}M", "type": {"key": "/type/edition"}, "title": "T",
                      "isbn_13": ["$isbn"], "works": [{"key": "/works/${key}W"}]}""",
                )
            }
        }
        on("$OPEN_LIBRARY/search.json*") {
            delay(600.milliseconds)
            respond("""{"docs": [{"title": "T", "author_name": ["A"]}]}""")
        }
    }

    /** The source of each edition, or the kind of the error. */
    private suspend fun TestScope.lookups(queries: SourceQueries): List<Any> = isbns.map { isbn ->
        async {
            try {
                queries.findByIsbn(isbn, SourceBudget(8.seconds, testTimeSource)).source
            } catch (e: CatalogException) {
                e.kind
            }
        }
    }.awaitAll()

    @Test
    fun simultaneousLookupsFinishInOrder() = runTest {
        val web = web().apply { addBooks() }
        val results = lookups(queries(web))
        val finished = results.takeWhile { it == EditionSource.OPEN_LIBRARY }.size
        assertTrue(finished >= 3, "$results")
        assertEquals(List(5 - finished) { CatalogException.Kind.UNAVAILABLE }, results.drop(finished))
        // A lookup that waited too long doesn't ask Google Books.
        assertEquals(0, web.requestsTo(GOOGLE_BOOKS))
        assertEquals(8_000, currentTime)
    }

    @Test
    fun slowSearchForTheWorkKeepsTheEdition() = runTest {
        val web = web().apply { addBooks() }
        web.on("$OPEN_LIBRARY/search.json*") { awaitCancellation() }
        val edition = queries(web).findByIsbn(isbns.first(), SourceBudget(8.seconds, testTimeSource))
        assertEquals("OL1M", edition.key)
    }

    @Test
    fun realFailureFallsBackToGoogleBooks() = runTest {
        val web = web().apply { addGoogleStory() }
        web.on("$OPEN_LIBRARY*") { awaitCancellation() }
        val edition = queries(web).findByIsbn(isbn(STORY_ISBN), SourceBudget(8.seconds, testTimeSource))
        assertEquals(EditionSource.GOOGLE_BOOKS, edition.source)
        assertEquals(5_000, currentTime)
    }
}
