package io.github.mr3zee.artlibrary.catalog.source

import io.github.mr3zee.artlibrary.catalog.FOX_COVER
import io.github.mr3zee.artlibrary.catalog.FOX_ISBN
import io.github.mr3zee.artlibrary.catalog.FakeWeb
import io.github.mr3zee.artlibrary.catalog.OPEN_LIBRARY
import io.github.mr3zee.artlibrary.catalog.OPEN_LIBRARY_BATCH
import io.github.mr3zee.artlibrary.catalog.addFox
import io.github.mr3zee.artlibrary.catalog.batchAnswer
import io.github.mr3zee.artlibrary.catalog.core.Answer
import io.github.mr3zee.artlibrary.catalog.core.Candidate
import io.github.mr3zee.artlibrary.catalog.core.EditionData
import io.github.mr3zee.artlibrary.catalog.core.EditionSource
import io.github.mr3zee.artlibrary.catalog.core.SourceEdition
import io.github.mr3zee.artlibrary.catalog.core.withinLimits
import io.github.mr3zee.artlibrary.catalog.noLimit
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.runBlocking
import java.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

internal fun isbn(text: String): Isbn13 = (Isbn13.parse(text) as IsbnParseResult.Valid).isbn

class OpenLibraryTest {
    private val web = FakeWeb()
    private val source = OpenLibrary(SourceHttp(web.engine, "TestAgent", OpenTelemetry.noop(), noLimit))

    @Test
    fun findsEditionByIsbn() = runBlocking {
        web.addFox()
        val expected = SourceEdition(
            source = EditionSource.OPEN_LIBRARY,
            key = "OL7353617M",
            workKey = "OL45804W",
            workTitle = "Fantastic Mr Fox",
            data = EditionData(
                title = "Fantastic Mr. Fox",
                authors = listOf("Roald Dahl"),
                publisher = "Puffin",
                publishDate = "1988-10-01",
                pageCount = 96,
                language = "en",
                isbn13 = FOX_ISBN,
            ),
            isbns = setOf(FOX_ISBN),
            coverUrl = FOX_COVER,
        )
        assertEquals(expected, source.findByIsbn(isbn(FOX_ISBN)))
        assertEquals(expected, source.findByKey("OL7353617M"))
        assertEquals(setOf("TestAgent"), web.requests.map { it.headers[HttpHeaders.UserAgent] }.toSet())
    }

    @Test
    fun returnsNullForUnknownEdition() = runBlocking {
        web.json("$OPEN_LIBRARY/books/*", "openlibrary/edition-missing.json", HttpStatusCode.NotFound)
        assertNull(source.findByIsbn(isbn("9799999999990")))
        assertNull(source.findByKey("OL99999999999M"))
    }

    @Test
    fun readsEditionWithoutCoverPublisherAndDate() = runBlocking {
        web.addFox()
        web.json("$OPEN_LIBRARY/books/OL47678729M.json", "openlibrary/edition-OL47678729M-no-cover.json")
        val edition = checkNotNull(source.findByKey("OL47678729M"))
        assertNull(edition.coverUrl)
        assertEquals(
            EditionData("Fantastic Mr. Fox", authors = listOf("Roald Dahl"), isbn13 = "9780758755995"),
            edition.data,
        )
        assertEquals("OL45804W", edition.workKey)
    }

    @Test
    fun readsOddFields() = runBlocking {
        // The edition has no author, a date with an unknown order, and a size in centimeters.
        web.json("$OPEN_LIBRARY/books/OL62085090M.json", "openlibrary/edition-OL62085090M-odd-fields.json")
        web.json("$OPEN_LIBRARY/search.json?q=key*", "openlibrary/work-OL893414W.json")
        val expected = EditionData(
            title = "Duna",
            authors = listOf("Frank Herbert"),
            publisher = "Aleph",
            publishDate = "2021",
            pageCount = 680,
            language = "pt",
            heightMm = 230,
            widthMm = 160,
            thicknessMm = 40,
            isbn13 = "9788576574941",
        )
        assertEquals(expected, source.findByKey("OL62085090M")?.data)
    }

    @Test
    fun ignoresFieldsWithWrongTypes() = runBlocking {
        web.text(
            "$OPEN_LIBRARY/books/OL1M.json",
            """{"key": "/books/OL1M", "type": {"key": "/type/edition"}, "title": " Two\r\nlines ", "publishers": "One",
              "number_of_pages": "0", "covers": [null, -1], "languages": {}, "publish_date": 5, "works": null,
              "isbn_13": [7], "authors": [{"key": "/authors/OL34184A"}, "x"]}""",
        )
        web.json("$OPEN_LIBRARY/authors/OL34184A.json", "openlibrary/author-OL34184A.json")
        val edition = checkNotNull(source.findByKey("OL1M"))
        assertEquals(EditionData("Two lines", authors = listOf("Roald Dahl"), publisher = "One"), edition.data)
        assertNull(edition.coverUrl)
        // Without a work, the edition is its own work.
        assertEquals("OL1M" to "Two lines", edition.workKey to edition.workTitle)
    }

    @Test
    fun followsMergedEdition() = runBlocking {
        web.addFox()
        web.text(
            "$OPEN_LIBRARY/books/OL5M.json",
            """{"key": "/books/OL5M", "type": {"key": "/type/redirect"}, "location": "/books/OL7353617M"}""",
        )
        assertEquals("OL7353617M", source.findByKey("OL5M")?.key)
        web.text("$OPEN_LIBRARY/books/OL6M.json", """{"key": "/books/OL6M", "type": {"key": "/type/delete"}}""")
        assertNull(source.findByKey("OL6M"))
    }

    @Test
    fun ignoresKeysThatAreNotKeys() = runBlocking {
        val locations =
            listOf("@127.0.0.1:9000/x", ".evil.example/x", "/books/../x", "/books/OL1M/../../x", "/authors/OL1A")
        for (location in locations) {
            web.text(
                "$OPEN_LIBRARY/books/OL5M.json",
                """{"type": {"key": "/type/redirect"}, "location": "$location"}""",
            )
            assertFailsWith<IOException>(location) { source.findByKey("OL5M") }
        }
        assertEquals(setOf("$OPEN_LIBRARY/books/OL5M.json"), web.requests.map { it.url.toString() }.toSet())

        web.requests.clear()
        web.text(
            "$OPEN_LIBRARY/books/OL1M.json",
            """{"key": "/books/OL1M", "type": {"key": "/type/edition"}, "title": "T",
              "works": [{"key": "/works/../x"}], "authors": [{"key": "/authors/../../x"}, {"key": "@evil.example"}]}""",
        )
        assertEquals("OL1M", source.findByKey("OL1M")?.workKey)
        assertEquals(1, web.requests.size)
    }

    @Test
    fun usesTheRecordsWhenTheSearchFails() = runBlocking {
        web.addFox()
        web.json("$OPEN_LIBRARY/authors/OL34184A.json", "openlibrary/author-OL34184A.json")
        web.down("$OPEN_LIBRARY/search.json*")
        assertEquals(listOf("Roald Dahl"), source.findByIsbn(isbn(FOX_ISBN))?.data?.authors)
        assertEquals(0, web.requestsTo("$OPEN_LIBRARY/works/"))
    }

    @Test
    fun readsTheWorkWhenTheSearchDoesNotHaveIt() = runBlocking {
        // The edition has no author.
        web.json("$OPEN_LIBRARY/books/OL62085090M.json", "openlibrary/edition-OL62085090M-odd-fields.json")
        web.json("$OPEN_LIBRARY/search.json*", "openlibrary/search-none.json")
        web.text(
            "$OPEN_LIBRARY/works/OL893414W.json",
            """{"title": "Dune", "authors": [{"author": {"key": "/authors/OL34184A"}}]}""",
        )
        web.json("$OPEN_LIBRARY/authors/OL34184A.json", "openlibrary/author-OL34184A.json")
        val edition = checkNotNull(source.findByKey("OL62085090M"))
        assertEquals("Dune" to listOf("Roald Dahl"), edition.workTitle to edition.data.authors)
    }

    @Test
    fun searches() = runBlocking {
        web.json("$OPEN_LIBRARY/search.json*", "openlibrary/search-matilda.json")
        val candidates = source.search("roald dahl matilda", limit = 5)
        assertEquals(5, candidates.size)
        assertEquals(
            Candidate(
                EditionSource.OPEN_LIBRARY, "OL53287015M", "Matilda", listOf("Roald Dahl"), 1996, "9780606027458",
                "Turtleback",
            ),
            candidates.first(),
        )
        val parameters = web.requests.single().url.parameters
        assertEquals("roald dahl matilda" to "5", parameters["q"] to parameters["limit"])

        web.json("$OPEN_LIBRARY/search.json*", "openlibrary/search-none.json")
        assertEquals(emptyList(), source.search("zzqqxxyyzz", limit = 5))
    }

    @Test
    fun failsWhenTheAnswerIsNotUsable() = runBlocking<Unit> {
        web.text("$OPEN_LIBRARY/books/*", "<html>", HttpStatusCode.OK)
        assertFailsWith<IOException> { source.findByKey("OL1M") }
        web.text("$OPEN_LIBRARY/books/*", "[]", HttpStatusCode.OK)
        assertFailsWith<IOException> { source.findByKey("OL1M") }
        web.text("$OPEN_LIBRARY/*", "{}", HttpStatusCode.TooManyRequests)
        assertFailsWith<IOException> { source.findByKey("OL1M") }
        web.text("$OPEN_LIBRARY/search.json*", """{"error": "x"}""")
        assertFailsWith<IOException> { source.search("a", limit = 5) }
    }

    @Test
    fun findsManyEditionsWithTwoRequests() = runBlocking {
        web.json(OPEN_LIBRARY_BATCH, "openlibrary/batch-details.json")
        web.json("$OPEN_LIBRARY/search.json*", "openlibrary/works-search.json")
        web.addFox()
        val isbns = listOf(FOX_ISBN, "9780261103573", "9780980200447", "9780000000002", "9780306406157").map(::isbn)
        val answers = source.findAllByIsbn(isbns)
        assertEquals(isbns, answers.keys.toList())
        val editions = answers.values.map { (it as Answer.Value).value }
        assertEquals(listOf("OL7353617M", "OL32559371M", "OL22853304M", "OL43684247M", null), editions.map { it?.key })
        assertEquals(source.findByIsbn(isbn(FOX_ISBN)), editions[0])
        assertEquals(listOf("J.R.R. Tolkien"), editions[1]?.data?.authors)
        // The search doesn't have this work, but the edition has the name of its author.
        val slowReading = checkNotNull(editions[2])
        assertEquals(listOf("John Miedema"), slowReading.data.authors)
        assertEquals(setOf("9780980200447", "9781936117369"), slowReading.isbns)
        assertEquals(198, slowReading.data.heightMm)
    }

    @Test
    fun checksEmptyBatchAnswer() = runBlocking {
        val isbns = listOf(isbn(FOX_ISBN), isbn("9780306406157"))
        web.text(OPEN_LIBRARY_BATCH, "{}")
        web.json("$OPEN_LIBRARY/search.json*", "openlibrary/search-none.json")
        assertEquals(isbns.associateWith { Answer.Value(null) }, source.findAllByIsbn(isbns))
        web.json("$OPEN_LIBRARY/search.json*", "openlibrary/works-search.json")
        assertFailsWith<SourceException> { source.findAllByIsbn(isbns) }
        assertEquals("isbn:($FOX_ISBN OR 9780306406157)", web.requests.last().url.parameters["q"])
    }

    @Test
    fun batchFollowsMergeAndSkipsWrongRecord() = runBlocking {
        val (merged, wrong, deleted) = listOf(FOX_ISBN, "9780261103573", "9780306406157")
        val records = mapOf(
            merged to """{"key": "/books/OL1M", "type": {"key": "/type/redirect"}, "location": "/books/OL7353617M"}""",
            wrong to """{"key": "x", "type": {"key": "/type/edition"}, "title": "T"}""",
            deleted to """{"key": "/books/OL2M", "type": {"key": "/type/delete"}}""",
        )
        web.addFox()
        web.text(OPEN_LIBRARY_BATCH, batchAnswer(records))
        web.json("$OPEN_LIBRARY/search.json*", "openlibrary/work-OL45804W.json")
        val answers = source.findAllByIsbn(records.keys.map(::isbn)).values.toList()
        assertEquals("OL7353617M", (answers[0] as Answer.Value).value?.key)
        assertEquals(listOf(Answer.Unavailable, Answer.Value(null)), answers.drop(1))
    }

    @Test
    fun lookupIgnoresRecordWithoutTheIsbn() = runBlocking {
        fun record(isbns: String) = """{"key": "/books/OL1M", "type": {"key": "/type/edition"}, "title": "T", $isbns}"""
        for (isbns in listOf(""""isbn_13": ["9780980200447"]""", """"isbn_13": [], "isbn_10": ["x"]""")) {
            web.text("$OPEN_LIBRARY/isbn/$FOX_ISBN.json", record(isbns))
            assertNull(source.findByIsbn(isbn(FOX_ISBN)), isbns)
        }
        // The fields have free text.
        for (isbns in listOf(""""isbn_10": ["0-14-032872-6 (paperback)"]""", """"isbn_13": ["ISBN 978 0 14 032872 1"]""")) {
            web.text("$OPEN_LIBRARY/isbn/$FOX_ISBN.json", record(isbns))
            assertEquals(setOf(FOX_ISBN), source.findByIsbn(isbn(FOX_ISBN))?.isbns, isbns)
        }
        // The import of a search result has no requested ISBN.
        web.text("$OPEN_LIBRARY/books/OL1M.json", record(""""isbn_13": ["9780980200447"]"""))
        assertEquals("OL1M", source.findByKey("OL1M")?.key)
    }

    @Test
    fun batchIgnoresRecordWithoutTheIsbn() = runBlocking {
        val (other, isbn10, broken) = listOf("9780261103573", FOX_ISBN, "9780306406157")
        val edition = """"type": {"key": "/type/edition"}, "title": "T""""
        val records = mapOf(
            other to """{"key": "/books/OL1M", $edition, "isbn_13": ["9780980200447"]}""",
            isbn10 to """{"key": "/books/OL2M", $edition, "isbn_10": ["0-14-032872-6 (paperback)"]}""",
            broken to """{"key": "/books/OL3M", "type": {"key": "/type/redirect"}, "location": "x"}""",
        )
        web.text(OPEN_LIBRARY_BATCH, batchAnswer(records))
        val answers = source.findAllByIsbn(records.keys.map(::isbn)).values.toList()
        assertEquals(Answer.Value(null), answers[0])
        assertEquals("OL2M", (answers[1] as Answer.Value).value?.key)
        assertEquals(Answer.Unavailable, answers[2])
    }

    @Test
    fun limitsTheIsbnsOfOneEdition() {
        val edition = SourceEdition(
            EditionSource.OPEN_LIBRARY, "OL1M", "OL1W", "T", EditionData("T"), (1..100).map { "$it" }.toSet(), coverUrl = null,
        )
        assertEquals((1..20).map { "$it" }.toSet(), edition.withinLimits().isbns)
    }
}
