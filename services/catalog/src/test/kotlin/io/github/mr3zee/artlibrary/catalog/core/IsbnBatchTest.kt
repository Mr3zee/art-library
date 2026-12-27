package io.github.mr3zee.artlibrary.catalog.core

import io.github.mr3zee.artlibrary.catalog.FakeWeb
import io.github.mr3zee.artlibrary.catalog.GOOGLE_BOOKS
import io.github.mr3zee.artlibrary.catalog.OPEN_LIBRARY
import io.github.mr3zee.artlibrary.catalog.OPEN_LIBRARY_BATCH
import io.github.mr3zee.artlibrary.catalog.STORY_ISBN
import io.github.mr3zee.artlibrary.catalog.addGoogleStory
import io.github.mr3zee.artlibrary.catalog.batchAnswer
import io.github.mr3zee.artlibrary.catalog.batchIsbns
import io.github.mr3zee.artlibrary.catalog.core.BatchResultState.CANCELED
import io.github.mr3zee.artlibrary.catalog.core.BatchResultState.FOUND
import io.github.mr3zee.artlibrary.catalog.core.BatchResultState.NOT_FOUND
import io.github.mr3zee.artlibrary.catalog.core.BatchResultState.PENDING
import io.github.mr3zee.artlibrary.catalog.core.BatchResultState.UNAVAILABLE
import io.github.mr3zee.artlibrary.catalog.cover.CoverConverter
import io.github.mr3zee.artlibrary.catalog.cover.CoverService
import io.github.mr3zee.artlibrary.catalog.cover.CoverVariants
import io.github.mr3zee.artlibrary.catalog.source.GoogleBooks
import io.github.mr3zee.artlibrary.catalog.source.OpenLibrary
import io.github.mr3zee.artlibrary.catalog.source.RateLimit
import io.github.mr3zee.artlibrary.catalog.source.SourceHttp
import io.github.mr3zee.artlibrary.catalog.source.SourceStatusException
import io.github.mr3zee.artlibrary.catalog.storage.BatchLimits
import io.github.mr3zee.artlibrary.catalog.storage.CoverDownloadRepository
import io.github.mr3zee.artlibrary.catalog.storage.CoverFiles
import io.github.mr3zee.artlibrary.catalog.storage.CoverRepository
import io.github.mr3zee.artlibrary.catalog.storage.EditionRepository
import io.github.mr3zee.artlibrary.catalog.storage.IsbnBatchRepository
import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.ktor.client.engine.mock.MockRequestHandleScope
import io.ktor.client.engine.mock.respond
import io.ktor.client.engine.mock.respondError
import io.ktor.client.request.HttpRequestData
import io.ktor.client.request.HttpResponseData
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.testTimeSource
import org.junit.jupiter.api.io.TempDir
import java.io.IOException
import java.nio.file.Path
import java.sql.DriverManager
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant

/** The jobs in virtual time, with a real database, the real rate limit, and fake sources. */
@OptIn(ExperimentalCoroutinesApi::class)
class IsbnBatchTest {
    @TempDir
    lateinit var coverDir: Path

    private val config: DatabaseConfig by lazy { TestPostgres.createDatabase("catalog") }

    /** The virtual time of each request to Open Library in milliseconds. */
    private val requestTimes = mutableListOf<Long>()
    private val requestedIsbns = mutableListOf<List<String>>()

    private val startTime = Instant.parse("2026-12-22T10:00:00Z")

    /** The catalog from its start to [stop]. */
    private inner class Catalog(
        private val test: TestScope,
        web: FakeWeb,
        googleKey: String?,
        limits: BatchLimits,
        download: suspend (String, String) -> Unit,
    ) {
        private val dispatcher = StandardTestDispatcher(test.testScheduler)
        private val database = ServiceDatabase.open("catalog", config, dispatcher)
        private val http = SourceHttp(
            web.engine, "TestAgent", OpenTelemetry.noop(), RateLimit(burst = 3, interval = 1.seconds, test.testTimeSource),
        )
        private val sources = listOfNotNull(OpenLibrary(http, test.testTimeSource), googleKey?.let { GoogleBooks(http, it) })
        private val clock = object : Clock {
            override fun now() = startTime + test.currentTime.milliseconds
        }
        val repository = EditionRepository(database)
        private val covers = CoverQueue(CoverDownloadRepository(database), download)
        val batches =
            IsbnBatchService(repository, IsbnBatchRepository(database, limits), covers, sources, clock, test.testTimeSource)
        private val editions = CoverFiles.open(coverDir).let { files ->
            val converter = CoverConverter(test.backgroundScope)
            val service = CoverService(CoverRepository(database, maxNewPerDay = 500), files, converter, CoverVariants(files, converter, test.backgroundScope))
            EditionService(repository, service, http, SourceQueries(sources), test.backgroundScope, 8.seconds, test.testTimeSource)
        }
        private val background = test.backgroundScope.launch(dispatcher) {
            launch { covers.run() }
            launch { batches.run() }
        }

        /** Returns the time that a lookup of a user takes. */
        suspend fun timeOfLookup(isbn: String): Duration {
            val start = test.currentTime
            assertEquals(isbn, editions.lookupByIsbn(isbn).data.isbn13)
            return (test.currentTime - start).milliseconds
        }

        suspend fun start(isbns: List<String>, account: String = "ann", key: String? = null) = batches.start(account, isbns, key)

        suspend fun await(batch: IsbnBatch, account: String = "ann", interval: Duration = 100.milliseconds): IsbnBatch {
            while (true) {
                val current = batches.get(batch.id, account)
                if (current.state != BatchState.RUNNING) return current
                delay(interval)
            }
        }

        suspend fun execute(sql: String) = database.write { exec(sql) }

        suspend fun stop() {
            background.cancelAndJoin()
            database.close()
        }
    }

    private fun test(
        googleKey: String? = null,
        limits: BatchLimits = BatchLimits(),
        block: suspend TestScope.(FakeWeb, start: () -> Catalog) -> Unit,
    ) = runTest {
        val web = web()
        var last: Catalog? = null
        try {
            block(web) {
                Catalog(this, web, googleKey, limits) { _, _ -> throw SourceStatusException(404, null) }.also { last = it }
            }
        } finally {
            last?.stop()
        }
        assertRateLimit()
    }

    private fun TestScope.web() = FakeWeb(StandardTestDispatcher(testScheduler)) { request ->
        if (request.url.host == "openlibrary.org") requestTimes += currentTime
    }

    /** Needs 600 ms for each answer. */
    private fun slow(
        web: FakeWeb,
        address: String,
        answer: suspend MockRequestHandleScope.(HttpRequestData) -> HttpResponseData,
    ) = web.on(address) {
        delay(600.milliseconds)
        answer(it)
    }

    /** Open Library has all books except for [missing], and needs 600 ms for each answer. */
    private fun addBooks(web: FakeWeb, missing: Set<String> = emptySet()) {
        slow(web, OPEN_LIBRARY_BATCH) { request ->
            val isbns = request.batchIsbns()
            requestedIsbns += isbns
            respond(batchAnswer((isbns - missing).associateWith(::bookRecord)))
        }
        slow(web, "$OPEN_LIBRARY/isbn/*") { request ->
            val isbn = request.url.encodedPath.substringAfterLast('/').removeSuffix(".json")
            if (isbn in missing) respondError(HttpStatusCode.NotFound)
            else respond("", HttpStatusCode.Found, headersOf(HttpHeaders.Location, "/books/OL${number(isbn)}M.json"))
        }
        slow(web, "$OPEN_LIBRARY/books/*") { request ->
            val number = request.url.encodedPath.substringAfterLast('/').removePrefix("OL").removeSuffix("M.json").toInt()
            respond(bookRecord(isbns(number - 1..number - 1).single()))
        }
        slow(web, "$OPEN_LIBRARY/search.json*") { request ->
            val query = checkNotNull(request.url.parameters["q"])
            val works = if (query.startsWith("isbn:")) {
                Regex("\\d{13}").findAll(query).map { it.value }.filter { it !in missing }.map { "OL${number(it)}W" }
            } else Regex("OL\\d+W").findAll(query).map { it.value }
            respond(works.joinToString(",", """{"docs": [""", "]}") { """{"key": "/works/$it", "title": "Work", "author_name": ["A"]}""" })
        }
    }

    private fun number(isbn: String) = isbn.substring(3, 12).toInt() + 1

    private fun bookRecord(isbn: String): String {
        val number = number(isbn)
        return """{"key": "/books/OL${number}M", "type": {"key": "/type/edition"}, "title": "Book $isbn",
            "isbn_13": ["$isbn"], "works": [{"key": "/works/OL${number}W"}]}"""
    }

    private fun isbns(numbers: IntRange): List<String> = numbers.map { number ->
        val body = "978" + number.toString().padStart(9, '0')
        val sum = body.mapIndexed { index, digit -> digit.digitToInt() * if (index % 2 == 0) 1 else 3 }.sum()
        body + (10 - sum % 10) % 10
    }

    private inline fun assertFails(kind: CatalogException.Kind, call: () -> Unit) =
        assertEquals(kind, assertFailsWith<CatalogException> { call() }.kind)

    private fun IsbnBatch.states() = results.groupingBy { it.state }.eachCount()

    private fun count(table: String): Int =
        DriverManager.getConnection(config.jdbcUrl, config.user, config.password).use { connection ->
            connection.createStatement().executeQuery("SELECT count(*) FROM $table").use { it.next(); it.getInt(1) }
        }

    /** The limit is 3 requests at once and then 1 each second. */
    private fun assertRateLimit() {
        for (first in requestTimes.indices) for (last in first..<requestTimes.size) {
            val seconds = (requestTimes[last] - requestTimes[first]) / 1_000
            assertTrue(last - first + 1 <= 3 + seconds, "Too many requests from ${requestTimes[first]} to ${requestTimes[last]}")
        }
    }

    @Test
    fun findsManyBooksWithFewRequests() = test { web, start ->
        addBooks(web)
        val catalog = start()
        val isbns = isbns(1..300)
        val batch = catalog.start(isbns)
        assertEquals(mapOf(PENDING to 300), batch.states())
        val result = catalog.await(batch)
        assertEquals(isbns, result.results.map { it.isbn13 })
        for (found in result.results) {
            assertEquals("Book ${found.isbn13}" to listOf("A"), found.edition?.data?.let { it.title to it.authors })
        }
        // One request for the editions and one for the works, for each 50 books.
        assertEquals(12, requestTimes.size)
        assertTrue(requestTimes.zipWithNext().all { (first, second) -> second - first >= 1_000 }, "$requestTimes")
        assertTrue(currentTime < 15_000)
        assertEquals(300, count("edition"))
    }

    @Test
    fun lookupsOfUsersGoFirst() = test { web, start ->
        addBooks(web)
        val catalog = start()
        val batch = catalog.start(isbns(1..500))
        val times = isbns(1_001..1_004).map { isbn ->
            delay(700)
            catalog.timeOfLookup(isbn)
        }
        assertTrue(catalog.batches.get(batch.id, "ann").state == BatchState.RUNNING)
        // Without a job, one lookup needs three requests of 600 ms: the ISBN, the edition, and the work.
        assertEquals(4 to 4, web.requestsTo("$OPEN_LIBRARY/isbn/") to web.requestsTo("$OPEN_LIBRARY/books/"))
        assertTrue(times.first() <= 2.8.seconds, "$times")
        assertTrue(times.all { it < 5.seconds }, "$times")
        assertEquals(mapOf(FOUND to 500), catalog.await(batch).states())
    }

    @Test
    fun storedEditionsNeedNoRequest() = test { web, start ->
        addBooks(web)
        val catalog = start()
        catalog.await(catalog.start(isbns(1..60)))
        val before = requestTimes.size

        val batch = catalog.start(isbns(1..60))
        assertEquals(mapOf(FOUND to 60), batch.states())
        assertEquals(before, requestTimes.size)

        val mixed = catalog.await(catalog.start(isbns(59..61)))
        assertEquals(mapOf(FOUND to 3), mixed.states())
        assertEquals(isbns(61..61), requestedIsbns.last())
    }

    @Test
    fun collapsesDuplicatesAndRejectsWrongLists() = test { web, start ->
        addBooks(web)
        val catalog = start()
        val batch = catalog.start(listOf("978-0-14-032872-1", "0140328726", "9780140328721"))
        assertEquals(listOf("9780140328721"), batch.results.map { it.isbn13 })
        for (list in listOf(emptyList(), isbns(1..501), listOf("9780140328721", "123"))) {
            assertFails(CatalogException.Kind.INVALID) { catalog.start(list) }
        }
        assertFailsWith<CatalogException> { catalog.start(isbns(1..1), account = " ") }
        assertEquals(1, count("isbn_batch"))
    }

    @Test
    fun continuesAfterRestart() = test { web, start ->
        addBooks(web)
        val first = start()
        val batch = first.start(isbns(1..300))
        delay(4.seconds)
        val before = first.batches.get(batch.id, "ann")
        assertTrue(before.states().getValue(FOUND) in 1..299)
        first.stop()

        val second = start()
        val result = second.await(batch)
        assertEquals(mapOf(FOUND to 300), result.states())
        val foundBefore = before.results.filter { it.state == FOUND }
        assertEquals(foundBefore, result.results.filter { new -> foundBefore.any { it.isbn13 == new.isbn13 } })
        assertEquals(300, count("edition"))
        // Only the request that the restart stopped can run again.
        assertTrue(requestedIsbns.size <= 7, "${requestedIsbns.size}")
    }

    @Test
    fun cancelKeepsResults() = test { web, start ->
        addBooks(web)
        val catalog = start()
        val batch = catalog.start(isbns(1..300))
        delay(4.seconds)
        val canceled = catalog.batches.cancel(batch.id, "ann")
        assertEquals(BatchState.CANCELED, canceled.state)
        assertEquals(setOf(FOUND, CANCELED), canceled.states().keys)
        delay(2.seconds)
        val requests = requestTimes.size
        delay(1.minutes)
        assertEquals(requests, requestTimes.size)
        assertEquals(canceled, catalog.batches.get(batch.id, "ann"))
        assertEquals(canceled, catalog.batches.cancel(batch.id, "ann"))

        val finished = catalog.await(catalog.start(isbns(1..1)))
        assertEquals(finished, catalog.batches.cancel(finished.id, "ann"))
    }

    @Test
    fun jobExpires() = test { web, start ->
        addBooks(web)
        val catalog = start()
        val batch = catalog.start(isbns(1..3))
        delay(23.hours)
        assertEquals(mapOf(FOUND to 3), catalog.batches.get(batch.id, "ann").states())
        delay(1.hours)
        assertFails(CatalogException.Kind.NOT_FOUND) { catalog.batches.get(batch.id, "ann") }
        delay(1.hours)
        assertEquals(0, count("isbn_batch") + count("isbn_batch_item"))
        assertEquals(3, count("edition"))
    }

    @Test
    fun limitsJobs() = test(limits = BatchLimits(runningPerAccount = 2, pendingIsbns = 100, keptPerAccount = 3)) { web, start ->
        addBooks(web)
        val catalog = start()
        val first = catalog.start(isbns(1..40))
        catalog.start(isbns(41..80))
        suspend fun assertBusy(isbns: List<String>, account: String) =
            assertFails(CatalogException.Kind.BUSY) { catalog.start(isbns, account) }
        assertBusy(isbns(81..81), "ann")
        assertBusy(isbns(81..101), "bob")
        catalog.start(isbns(81..100), "bob")

        catalog.await(first)
        val later = List(3) { catalog.await(catalog.start(isbns(1..1))) }
        assertFailsWith<CatalogException> { catalog.batches.get(first.id, "ann") }
        for (batch in later) assertEquals(batch, catalog.batches.get(batch.id, "ann"))
    }

    @Test
    fun accountsAreSeparateAndTakeTurns() = test { web, start ->
        addBooks(web)
        val catalog = start()
        val large = catalog.start(isbns(1..500), "ann")
        val small = catalog.start(isbns(501..505), "bob")
        for (id in listOf(large.id, "x")) {
            assertFails(CatalogException.Kind.NOT_FOUND) { catalog.batches.get(id, "bob") }
            assertFailsWith<CatalogException> { catalog.batches.cancel(id, "bob") }
        }
        assertEquals(mapOf(FOUND to 5), catalog.await(small, "bob").states())
        assertTrue(currentTime < 6_000, "$currentTime")
        assertTrue(catalog.batches.get(large.id, "ann").state == BatchState.RUNNING)
    }

    @Test
    fun waitsAfterTooManyRequests() = test { web, start ->
        slow(web, OPEN_LIBRARY_BATCH) {
            if (requestTimes.size == 1) respond("", HttpStatusCode.TooManyRequests, headersOf(HttpHeaders.RetryAfter, "120"))
            else respond("", HttpStatusCode.ServiceUnavailable)
        }
        val catalog = start()
        val batch = catalog.start(isbns(1..2))
        delay(2.5.minutes)
        assertEquals(listOf(120L, 20L), requestTimes.zipWithNext { first, second -> (second - first) / 1_000 })
        assertEquals(mapOf(PENDING to 2), catalog.batches.get(batch.id, "ann").states())
        addBooks(web)
        assertEquals(mapOf(FOUND to 2), catalog.await(batch).states())
    }

    @Test
    fun keepsPartialResultsWhenSourceFails() = test { web, start ->
        val missing = isbns(3..3).toSet()
        addBooks(web, missing)
        val catalog = start()
        val batch = catalog.start(isbns(1..60))
        while (requestTimes.size < 2) delay(10)
        web.on("$OPEN_LIBRARY*") {
            throw IOException("Connection refused")
        }
        // The work search of the first group fails too, so nothing is stored before the source is back.
        delay(20.seconds)
        addBooks(web, missing)
        while (catalog.batches.get(batch.id, "ann").states()[FOUND] == null) delay(100)
        web.on("$OPEN_LIBRARY*") { throw IOException("Connection refused") }
        val result = catalog.await(batch)
        assertEquals(mapOf(FOUND to 49, NOT_FOUND to 1, UNAVAILABLE to 10), result.states())
        assertEquals(NOT_FOUND, result.results[2].state)

        addBooks(web)
        assertEquals(mapOf(FOUND to 10), catalog.await(catalog.start(isbns(51..60))).states())
    }

    @Test
    fun longOutageEndsAllJobs() = test { web, start ->
        web.on("$OPEN_LIBRARY*") { throw IOException("Connection refused") }
        val catalog = start()
        val batches = List(4) { catalog.start(isbns(it * 500 + 1..it * 500 + 500)) }
        for (batch in batches) assertEquals(mapOf(UNAVAILABLE to 500), catalog.await(batch, interval = 1.minutes).states())
        assertTrue(currentTime.milliseconds < 67.minutes, "$currentTime")
    }

    @Test
    fun asksGoogleBooksOnlyWithoutResultOfOpenLibrary() = test(googleKey = "key") { web, start ->
        web.addGoogleStory()
        val unknown = isbns(9..9).single()
        addBooks(web, missing = setOf(STORY_ISBN, unknown))
        val catalog = start()
        val result = catalog.await(catalog.start(isbns(1..2) + STORY_ISBN + unknown)).results
        assertEquals(listOf(FOUND, FOUND, FOUND, NOT_FOUND), result.map { it.state })
        assertEquals(EditionSource.GOOGLE_BOOKS, result[2].edition?.source)
        assertEquals(3, web.requestsTo(GOOGLE_BOOKS))
    }

    @Test
    fun missingAtGoogleBooksIsUnavailableWhenOpenLibraryFailed() = test(googleKey = "key") { web, start ->
        web.addGoogleStory()
        web.on("$OPEN_LIBRARY*") { throw IOException("Connection refused") }
        val catalog = start()
        val result = catalog.await(catalog.start(isbns(1..1) + STORY_ISBN)).results
        assertEquals(listOf(UNAVAILABLE, FOUND), result.map { it.state })
    }

    @Test
    fun endsItemsOfRemovedSource() = runTest {
        val web = web()
        addBooks(web, missing = isbns(1..1).toSet())
        web.on("$GOOGLE_BOOKS*") { throw IOException("Connection refused") }
        val noCovers: suspend (String, String) -> Unit = { _, _ -> }
        val first = Catalog(this, web, "key", BatchLimits(), noCovers)
        val batch = first.start(isbns(1..1))
        delay(5.seconds)
        first.stop()
        val second = Catalog(this, web, null, BatchLimits(), noCovers)
        assertEquals(mapOf(NOT_FOUND to 1), second.await(batch).states())
        second.stop()
        assertRateLimit()
    }

    @Test
    fun oneBadRecordDoesNotAffectOthers() = test { web, start ->
        addBooks(web)
        val bad = isbns(20..20).single()
        slow(web, OPEN_LIBRARY_BATCH) { request ->
            val isbns = request.batchIsbns()
            requestedIsbns += isbns
            // One broken record makes the answer empty.
            respond(batchAnswer(if (bad in isbns) emptyMap() else isbns.associateWith(::bookRecord)))
        }
        val catalog = start()
        val batch = catalog.start(isbns(1..50))
        while (requestedIsbns.isEmpty()) delay(100)
        val other = catalog.start(isbns(101..150), "bob")
        assertEquals(mapOf(FOUND to 50), catalog.await(other, "bob").states())
        assertTrue(currentTime < 20_000, "$currentTime")

        val result = catalog.await(batch)
        assertEquals(mapOf(FOUND to 49, UNAVAILABLE to 1), result.states())
        assertEquals(bad, result.results.single { it.state == UNAVAILABLE }.isbn13)
        assertEquals(setOf(50, 10, 1), requestedIsbns.map { it.size }.toSet())
        assertEquals(5, requestedIsbns.count { it == listOf(bad) })
        assertTrue(currentTime.milliseconds < 4.minutes, "$currentTime")
    }

    @Test
    fun oneFailureDoesNotEndOldJobs() = test(googleKey = "key") { web, start ->
        web.addGoogleStory()
        var googleRequests = 0
        web.on("$GOOGLE_BOOKS*") {
            // Google Books needs more than one hour for this job, and fails one time after that.
            delay(10.seconds)
            if (++googleRequests == 350) respond("", HttpStatusCode.ServiceUnavailable) else respond("""{"items": []}""")
        }
        val isbns = isbns(1..500)
        addBooks(web, missing = isbns.toSet())
        val catalog = start()
        assertEquals(mapOf(NOT_FOUND to 500), catalog.await(catalog.start(isbns), interval = 1.minutes).states())
        assertTrue(currentTime.milliseconds > 1.hours)
        assertEquals(501, googleRequests)
    }

    @Test
    fun usesSingleRequestsWithoutBooksApi() = test { web, start ->
        val missing = isbns(3..3).toSet()
        addBooks(web, missing)
        web.on(OPEN_LIBRARY_BATCH) { respondError(HttpStatusCode.Gone) }
        val catalog = start()
        assertEquals(mapOf(FOUND to 19, NOT_FOUND to 1), catalog.await(catalog.start(isbns(1..20))).states())
        assertEquals(1, web.requestsTo("$OPEN_LIBRARY/api/books"))
        assertTrue(currentTime < 65_000, "$currentTime")

        addBooks(web)
        delay(6.hours)
        assertEquals(mapOf(FOUND to 50), catalog.await(catalog.start(isbns(21..70))).states())
        assertEquals(2, web.requestsTo("$OPEN_LIBRARY/api/books"))
    }

    @Test
    fun steadyLookupsDoNotStopJobs() = test { web, start ->
        addBooks(web)
        val catalog = start()
        val lookups = backgroundScope.launch(StandardTestDispatcher(testScheduler)) {
            for (isbn in isbns(1_001..1_500)) catalog.timeOfLookup(isbn)
        }
        delay(5.seconds)
        assertEquals(mapOf(FOUND to 50), catalog.await(catalog.start(isbns(1..50))).states())
        assertTrue(lookups.isActive)
        assertTrue(currentTime in 30_000..75_000, "$currentTime")
        lookups.cancelAndJoin()
    }

    @Test
    fun errorDoesNotStopTheWork() = test { web, start ->
        web.on(OPEN_LIBRARY_BATCH) { throw OutOfMemoryError("test") }
        val catalog = start()
        val batch = catalog.start(isbns(1..2))
        delay(5.seconds)
        addBooks(web)
        assertEquals(mapOf(FOUND to 2), catalog.await(batch).states())
    }

    @Test
    fun sameKeyReturnsTheSameJob() = test(limits = BatchLimits(runningPerAccount = 1)) { web, start ->
        addBooks(web)
        val catalog = start()
        val batch = catalog.start(isbns(1..100), key = "k")
        // The limit for running jobs doesn't matter, because no job starts.
        assertEquals(List(5) { batch.id }, List(5) { async { catalog.start(isbns(1..100), key = "k").id } }.awaitAll())
        catalog.start(isbns(1..1), account = "bob", key = "k")
        assertEquals(2, count("isbn_batch"))
        assertFails(CatalogException.Kind.INVALID) { catalog.start(isbns(1..1), key = "k".repeat(65)) }

        catalog.await(batch)
        assertEquals(batch.id, catalog.start(isbns(1..100), key = "k").id)
        // The job is over, but the cleanup didn't delete it yet.
        delay(24.hours - currentTime.milliseconds)
        assertEquals(2, count("isbn_batch"))
        assertNotEquals(batch.id, catalog.start(isbns(1..100), key = "k").id)
    }

    @Test
    fun cursorGivesEachChangeAndTheEndOfTheCovers() = runTest {
        val web = web()
        val missing = isbns(51..51).toSet()
        addBooks(web, missing)
        slow(web, OPEN_LIBRARY_BATCH) { request ->
            val records = (request.batchIsbns() - missing).associateWith { isbn ->
                // Three books have a cover.
                if (number(isbn) % 40 == 2) bookRecord(isbn).replaceFirst("{", """{"covers": [${number(isbn)}], """) else bookRecord(isbn)
            }
            respond(batchAnswer(records))
        }
        lateinit var editions: EditionRepository
        // The second cover doesn't exist.
        val catalog = Catalog(this, web, googleKey = null, BatchLimits()) { edition, url ->
            delay(1.seconds)
            if ("/id/42-" in url) throw SourceStatusException(404, null)
            editions.setCover(edition, "cover")
        }
        editions = catalog.repository
        catalog.execute("INSERT INTO cover (key, content_type, width, height, dominant_colors) VALUES ('cover', 'image/jpeg', 1, 1, '{}')")

        val start = catalog.start(isbns(1..90))
        var batch = start
        val results = start.results.associateBy { it.isbn13 }.toMutableMap()
        var changes = 0
        while (!batch.areCoversSettled) {
            delay(100)
            batch = catalog.batches.get(start.id, "ann", batch.cursor)
            changes += batch.results.size
            for (result in batch.results) results[result.isbn13] = result
            assertEquals(batch.areCoversSettled, catalog.batches.list("ann").single().areCoversSettled)
        }
        val complete = catalog.batches.get(start.id, "ann")
        assertEquals(complete.results, results.values.toList())
        assertEquals(isbns(1..1) + isbns(81..81), complete.results.filter { it.edition?.cover != null }.map { it.isbn13 })
        assertEquals(mapOf(FOUND to 89, NOT_FOUND to 1), complete.states())
        // One change for each book, and one for each cover.
        assertEquals(92, changes)
        assertEquals(BatchSummary(start.id, BatchState.FINISHED, startTime, 90, 0, areCoversSettled = true), catalog.batches.list("ann").single())
        assertEquals(emptyList(), catalog.batches.list("bob"))
        catalog.stop()
    }
}
