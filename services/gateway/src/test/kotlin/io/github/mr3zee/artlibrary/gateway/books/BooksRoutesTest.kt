package io.github.mr3zee.artlibrary.gateway.books

import com.google.protobuf.kotlin.Timestamp
import com.google.protobuf.kotlin.invoke
import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookBatch
import io.github.mr3zee.artlibrary.api.books.BookBatchResult
import io.github.mr3zee.artlibrary.api.books.BookBatchResultState
import io.github.mr3zee.artlibrary.api.books.BookBatchState
import io.github.mr3zee.artlibrary.api.books.BookBatchSummary
import io.github.mr3zee.artlibrary.api.books.BookBatchesResponse
import io.github.mr3zee.artlibrary.api.books.BookCandidate
import io.github.mr3zee.artlibrary.api.books.BookEdition
import io.github.mr3zee.artlibrary.api.books.BookResponse
import io.github.mr3zee.artlibrary.api.books.BookSearchResponse
import io.github.mr3zee.artlibrary.api.books.BookSource
import io.github.mr3zee.artlibrary.catalog.v1.CancelIsbnBatchRequest
import io.github.mr3zee.artlibrary.catalog.v1.CancelIsbnBatchResponse
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.Cover
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualEditionResponse
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.EditionCandidate
import io.github.mr3zee.artlibrary.catalog.v1.EditionSource
import io.github.mr3zee.artlibrary.catalog.v1.GetIsbnBatchRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetIsbnBatchResponse
import io.github.mr3zee.artlibrary.catalog.v1.ImportEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.ImportEditionResponse
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatch
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatchResult
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatchResultState
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatchState
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatchSummary
import io.github.mr3zee.artlibrary.catalog.v1.ListIsbnBatchesRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListIsbnBatchesResponse
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnRequest
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnResponse
import io.github.mr3zee.artlibrary.catalog.v1.ManualEdition
import io.github.mr3zee.artlibrary.catalog.v1.SearchEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.SearchEditionsResponse
import io.github.mr3zee.artlibrary.catalog.v1.StartIsbnBatchRequest
import io.github.mr3zee.artlibrary.catalog.v1.StartIsbnBatchResponse
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualEditionResponse
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.gateway.ACCOUNT_ID
import io.github.mr3zee.artlibrary.gateway.AccountRequestLimits
import io.github.mr3zee.artlibrary.gateway.assertError
import io.github.mr3zee.artlibrary.gateway.assertErrors
import io.github.mr3zee.artlibrary.gateway.covers.apiCover
import io.github.mr3zee.artlibrary.gateway.json
import io.github.mr3zee.artlibrary.gateway.read
import io.github.mr3zee.artlibrary.gateway.signedIn
import io.github.mr3zee.artlibrary.gateway.testGateway
import io.github.mr3zee.artlibrary.gateway.unused
import io.ktor.client.HttpClient
import io.ktor.client.request.post
import io.ktor.client.request.request
import io.ktor.client.statement.HttpResponse
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.asException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant
import kotlin.time.TestTimeSource

private const val MANUAL = """{"title":" T ","authors":[" A ",""],"publishDate":"2015-03","pageCount":9,"language":"en",""" +
    """"subtitle":"S","publisher":"P","heightMm":1,"widthMm":2,"thicknessMm":3,"coverKey":" k ","isbn13":"0-14-032872-6"}"""

private val manualEdition = ManualEdition {
    title = "T"
    subtitle = "S"
    authors = listOf("A")
    publisher = "P"
    publishDate = "2015-03"
    pageCount = 9
    language = "en"
    heightMm = 1
    widthMm = 2
    thicknessMm = 3
    coverKey = "k"
    isbn13 = "9780140328721"
}

class BooksRoutesTest {
    private class FakeCatalog : CatalogService by unused() {
        val requests = mutableListOf<Any>()
        var failure: GrpcStatusCode? = null
        var result = protoEdition
        var found = emptyList<EditionCandidate>()

        private fun answer(request: Any): Edition {
            requests += request
            failure?.let { throw it.asException("text") }
            return result
        }

        override suspend fun lookupByIsbn(message: LookupByIsbnRequest) =
            answer(message).let { LookupByIsbnResponse { edition = it } }

        override suspend fun importEdition(message: ImportEditionRequest) =
            answer(message).let { ImportEditionResponse { edition = it } }

        override suspend fun createManualEdition(message: CreateManualEditionRequest) =
            answer(message).let { CreateManualEditionResponse { edition = it } }

        override suspend fun updateManualEdition(message: UpdateManualEditionRequest) =
            answer(message).let { UpdateManualEditionResponse { edition = it } }

        override suspend fun searchEditions(message: SearchEditionsRequest) =
            answer(message).let { SearchEditionsResponse { candidates = found } }

        override suspend fun startIsbnBatch(message: StartIsbnBatchRequest) =
            answer(message).let { StartIsbnBatchResponse { batch = protoBatch } }

        override suspend fun getIsbnBatch(message: GetIsbnBatchRequest) =
            answer(message).let { GetIsbnBatchResponse { batch = protoBatch } }

        override suspend fun cancelIsbnBatch(message: CancelIsbnBatchRequest) =
            answer(message).let { CancelIsbnBatchResponse { batch = protoBatch } }

        override suspend fun listIsbnBatches(message: ListIsbnBatchesRequest) =
            answer(message).let { ListIsbnBatchesResponse { batches = listOf(protoSummary) } }
    }

    private val catalog = FakeCatalog()

    private suspend fun HttpClient.send(method: String, path: String, body: String? = null): HttpResponse =
        request("/api/v1/books$path") {
            this.method = HttpMethod(method)
            signedIn()
            body?.let { json(it) }
        }

    @Test
    fun looksUpNormalizedIsbn() = testGateway(catalog) {
        val response = client.send("GET", "/lookup?isbn=0-14-032872-6")
        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(BookResponse(apiEdition), response.read())
        assertEquals("9780140328721", (catalog.requests.single() as LookupByIsbnRequest).isbn)

        for (query in listOf("?isbn=123", "")) {
            client.send("GET", "/lookup$query").assertError(HttpStatusCode.BadRequest, ApiErrorCode.INVALID_ISBN)
        }
        val errors = mapOf(GrpcStatusCode.NOT_FOUND to (404 to ApiErrorCode.EDITION_NOT_FOUND))
        assertErrors(errors, { catalog.failure = it }) { client.send("GET", "/lookup?isbn=9780140328721") }
    }

    @Test
    fun convertsEditionWithoutOptionalValues() = testGateway(catalog) {
        catalog.result = Edition {
            id = "1"
            title = "T"
            source = EditionSource.GOOGLE_BOOKS
            sourceKey = "g"
        }
        assertEquals(
            BookResponse(BookEdition("1", "T", source = BookSource.GOOGLE_BOOKS, sourceKey = "g")),
            client.send("GET", "/lookup?isbn=9780140328721").read(),
        )
    }

    @Test
    fun hidesEditionOfUnknownSource() = testGateway(catalog) {
        catalog.result = Edition { id = "1" }
        client.send("GET", "/lookup?isbn=9780140328721")
            .assertError(HttpStatusCode.InternalServerError, ApiErrorCode.INTERNAL, "The server has an internal error.")
    }

    @Test
    fun searches() = testGateway(catalog) {
        catalog.found = listOf(
            EditionCandidate {
                source = EditionSource.OPEN_LIBRARY
                sourceKey = "OL1M"
                title = "T"
                authors = listOf("A")
                publishYear = 1999
                isbn13 = "9780140328721"
                publisher = "P"
            },
            EditionCandidate {
                source = EditionSource.GOOGLE_BOOKS
                sourceKey = "g"
                title = "U"
            },
        )
        assertEquals(
            BookSearchResponse(
                listOf(
                    BookCandidate(BookSource.OPEN_LIBRARY, "OL1M", "T", listOf("A"), 1999, "9780140328721", "P"),
                    BookCandidate(BookSource.GOOGLE_BOOKS, "g", "U"),
                ),
            ),
            client.send("GET", "/search?query=%20war%20%26%20peace%20").read(),
        )
        client.send("GET", "/search?query=a&limit=50")
        assertEquals(
            listOf("war & peace" to 20, "a" to 50),
            catalog.requests.map { it as SearchEditionsRequest }.map { it.query to it.limit },
        )

        val invalid = listOf("", "?query=%20", "?query=${"a".repeat(201)}") +
            listOf("0", "51", "x", "").map { "?query=a&limit=$it" }
        for (query in invalid) {
            client.send("GET", "/search$query").assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        }
        assertErrors(emptyMap(), { catalog.failure = it }) { client.send("GET", "/search?query=a") }
    }

    @Test
    fun imports() = testGateway(catalog) {
        val body = """{"source":"OPEN_LIBRARY","sourceKey":"OL1M"}"""
        val response = client.send("POST", "/import", body)
        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(BookResponse(apiEdition), response.read())
        client.send("POST", "/import", """{"source":"GOOGLE_BOOKS","sourceKey":"g"}""")
        assertEquals(
            listOf(EditionSource.OPEN_LIBRARY to "OL1M", EditionSource.GOOGLE_BOOKS to "g"),
            catalog.requests.map { it as ImportEditionRequest }.map { it.source to it.sourceKey },
        )

        for ((source, key) in listOf("MANUAL" to "k", "UNKNOWN" to "k", "NEW" to "k", "OPEN_LIBRARY" to "k", "GOOGLE_BOOKS" to "")) {
            client.send("POST", "/import", """{"source":"$source","sourceKey":"$key"}""")
                .assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        }
        val errors = mapOf(
            GrpcStatusCode.NOT_FOUND to (404 to ApiErrorCode.EDITION_NOT_FOUND),
            GrpcStatusCode.FAILED_PRECONDITION to (409 to ApiErrorCode.SOURCE_NOT_CONFIGURED),
        )
        assertErrors(errors, { catalog.failure = it }) { client.send("POST", "/import", body) }
    }

    @Test
    fun createsManualEdition() = testGateway(catalog) {
        val response = client.send("POST", "/manual", MANUAL)
        assertEquals(HttpStatusCode.Created, response.status)
        assertEquals(BookResponse(apiEdition), response.read())
        // `null` and a blank text are the same as an absent value.
        client.send("POST", "/manual", """{"title":"T","authors":null,"subtitle":" ","pageCount":null,"coverKey":""}""")
        client.send("POST", "/manual", """{"title":"T"}""")

        fun request(values: ManualEdition) = CreateManualEditionRequest {
            createdByAccountId = ACCOUNT_ID
            edition = values
        }
        val onlyTitle = request(ManualEdition { title = "T" })
        assertEquals(listOf<Any>(request(manualEdition), onlyTitle, onlyTitle), catalog.requests)

        client.send("POST", "/manual", """{"title":" "}""")
            .assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST, "The title is empty.")
        val errors = mapOf(GrpcStatusCode.FAILED_PRECONDITION to (409 to ApiErrorCode.COVER_NOT_FOUND))
        assertErrors(errors, { catalog.failure = it }) { client.send("POST", "/manual", MANUAL) }
    }

    @Test
    fun accountHasALimitOfEntriesByHand() {
        for ((method, path) in listOf("POST" to "/manual", "PUT" to "/manual/1")) {
            val time = TestTimeSource()
            testGateway(catalog, recordRequests = AccountRequestLimits(burst = 2, perSecond = 1, time = time)) {
                repeat(2) { assertTrue(client.send(method, path, MANUAL).status.value < 300) }
                client.send(method, path, MANUAL).assertError(HttpStatusCode.TooManyRequests, ApiErrorCode.TOO_MANY_REQUESTS)
                time += 1.seconds
                assertTrue(client.send(method, path, MANUAL).status.value < 300)
            }
        }
    }

    @Test
    fun updatesManualEdition() = testGateway(catalog) {
        val response = client.send("PUT", "/manual/1", MANUAL)
        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(BookResponse(apiEdition), response.read())
        val expected = UpdateManualEditionRequest {
            editionId = "1"
            accountId = ACCOUNT_ID
            edition = manualEdition
        }
        assertEquals(listOf<Any>(expected), catalog.requests)

        client.send("PUT", "/manual/1", """{"title":"T","pageCount":0}""")
            .assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        val errors = mapOf(
            GrpcStatusCode.PERMISSION_DENIED to (403 to ApiErrorCode.FORBIDDEN),
            GrpcStatusCode.NOT_FOUND to (404 to ApiErrorCode.EDITION_NOT_FOUND),
            GrpcStatusCode.FAILED_PRECONDITION to (409 to ApiErrorCode.COVER_NOT_FOUND),
        )
        assertErrors(errors, { catalog.failure = it }) { client.send("PUT", "/manual/1", MANUAL) }
    }

    @Test
    fun startsReadsAndCancelsBatch() = testGateway(catalog) {
        val response = client.send("POST", "/batch", """{"isbns":["0-14-032872-6","9780140328721"]}""")
        assertEquals(HttpStatusCode.Created, response.status)
        assertEquals(apiBatch, response.read())
        val started = catalog.requests.single() as StartIsbnBatchRequest
        assertEquals(ACCOUNT_ID to List(2) { "9780140328721" }, started.accountId to started.isbns)

        assertEquals(apiBatch, client.send("GET", "/batch/b%20c").read())
        val read = catalog.requests.last() as GetIsbnBatchRequest
        assertEquals("b c" to ACCOUNT_ID, read.batchId to read.accountId)

        assertEquals(false to false, started.presence.hasKey to read.presence.hasCursor)

        client.send("POST", "/batch", """{"isbns":["9780140328721"],"key":" k-1 "}""")
        assertEquals("k-1", (catalog.requests.last() as StartIsbnBatchRequest).key)
        client.send("GET", "/batch/b?cursor=7")
        assertEquals("7", (catalog.requests.last() as GetIsbnBatchRequest).cursor)

        assertEquals(BookBatchesResponse(listOf(apiSummary)), client.send("GET", "/batch").read())
        assertEquals(ACCOUNT_ID, (catalog.requests.last() as ListIsbnBatchesRequest).accountId)

        val canceled = client.send("POST", "/batch/b/cancel")
        assertEquals(HttpStatusCode.OK, canceled.status)
        assertEquals(apiBatch, canceled.read())
        val cancel = catalog.requests.last() as CancelIsbnBatchRequest
        assertEquals("b" to ACCOUNT_ID, cancel.batchId to cancel.accountId)
    }

    @Test
    fun rejectsWrongBatch() = testGateway(catalog) {
        client.send("POST", "/batch", """{"isbns":["9780140328721","123"]}""")
            .assertError(HttpStatusCode.BadRequest, ApiErrorCode.INVALID_ISBN, "\"123\": An ISBN has 10 or 13 characters.")
        for (isbns in listOf("", List(501) { "\"9780140328721\"" }.joinToString(","))) {
            client.send("POST", "/batch", """{"isbns":[$isbns]}""").assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        }
        client.send("POST", "/batch", """{"isbns":["9780140328721"],"key":"a b"}""")
            .assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        assertEquals(emptyList(), catalog.requests)
        client.post("/api/v1/books/batch") { json("""{"isbns":["9780140328721"]}""") }
            .assertError(HttpStatusCode.Unauthorized, ApiErrorCode.UNAUTHENTICATED)
    }

    @Test
    fun mapsErrorsOfBatch() = testGateway(catalog) {
        val limit = GrpcStatusCode.RESOURCE_EXHAUSTED to (429 to ApiErrorCode.TOO_MANY_REQUESTS)
        assertErrors(mapOf(limit), { catalog.failure = it }) { client.send("POST", "/batch", """{"isbns":["9780140328721"]}""") }
        val notFound = GrpcStatusCode.NOT_FOUND to (404 to ApiErrorCode.NOT_FOUND)
        assertErrors(mapOf(notFound), { catalog.failure = it }) { client.send("GET", "/batch/b") }
        assertErrors(mapOf(notFound), { catalog.failure = it }) { client.send("POST", "/batch/b/cancel") }
    }
}

private val protoEdition = Edition {
    id = "1"
    workId = "w"
    title = "T"
    subtitle = "S"
    authors = listOf("A")
    publisher = "P"
    publishDate = "2015-03"
    pageCount = 9
    language = "en"
    heightMm = 1
    widthMm = 2
    thicknessMm = 3
    isbn10 = "0140328726"
    isbn13 = "9780140328721"
    cover = Cover {
        key = "k"
        width = 2
        height = 3
        dominantColors = listOf("#112233")
    }
    source = EditionSource.OPEN_LIBRARY
    sourceKey = "OL1M"
}

private val apiEdition = BookEdition(
    id = "1",
    title = "T",
    subtitle = "S",
    authors = listOf("A"),
    publisher = "P",
    publishDate = "2015-03",
    pageCount = 9,
    language = "en",
    heightMm = 1,
    widthMm = 2,
    thicknessMm = 3,
    isbn10 = "0140328726",
    isbn13 = "9780140328721",
    cover = apiCover,
    source = BookSource.OPEN_LIBRARY,
    sourceKey = "OL1M",
)

private val protoBatch = IsbnBatch {
    id = "b"
    state = IsbnBatchState.RUNNING
    results = listOf(
        IsbnBatchResult { isbn13 = "1"; state = IsbnBatchResultState.FOUND; edition = protoEdition },
        IsbnBatchResult { isbn13 = "2"; state = IsbnBatchResultState.NOT_FOUND },
        IsbnBatchResult { isbn13 = "3"; state = IsbnBatchResultState.UNAVAILABLE },
        IsbnBatchResult { isbn13 = "4"; state = IsbnBatchResultState.PENDING },
        IsbnBatchResult { isbn13 = "5"; state = IsbnBatchResultState.CANCELED },
    )
    cursor = "9"
    coversSettled = true
}

private val protoSummary = IsbnBatchSummary {
    id = "b"
    state = IsbnBatchState.CANCELED
    startedAt = Timestamp { seconds = 60 }
    resultCount = 5
    pendingCount = 1
    coversSettled = true
}

private val apiSummary = BookBatchSummary(
    id = "b",
    state = BookBatchState.CANCELED,
    startedAt = Instant.fromEpochSeconds(60),
    resultCount = 5,
    pendingCount = 1,
    coversSettled = true,
)

private val apiBatch = BookBatch(
    id = "b",
    state = BookBatchState.RUNNING,
    results = listOf(
        BookBatchResult("1", BookBatchResultState.FOUND, apiEdition),
        BookBatchResult("2", BookBatchResultState.NOT_FOUND),
        BookBatchResult("3", BookBatchResultState.UNAVAILABLE),
        BookBatchResult("4", BookBatchResultState.PENDING),
        BookBatchResult("5", BookBatchResultState.CANCELED),
    ),
    cursor = "9",
    coversSettled = true,
)
