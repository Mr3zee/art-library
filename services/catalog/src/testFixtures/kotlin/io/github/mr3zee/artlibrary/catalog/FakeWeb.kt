package io.github.mr3zee.artlibrary.catalog

import io.github.mr3zee.artlibrary.catalog.source.RateLimit
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.MockEngineConfig
import io.ktor.client.engine.mock.MockRequestHandleScope
import io.ktor.client.engine.mock.respond
import io.ktor.client.engine.mock.respondError
import io.ktor.client.request.HttpRequestData
import io.ktor.client.request.HttpResponseData
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import java.io.IOException
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.time.Duration

internal val noLimit = RateLimit(burst = 1, interval = Duration.ZERO)

/** Starts the catalog with the sources in [web] and without the rate limit of Open Library. The server closes [web]. */
fun startCatalog(config: CatalogConfig, telemetry: OpenTelemetry, web: FakeWeb): CatalogServer =
    startCatalog(config, telemetry, web.engine, openLibraryLimit = noLimit)

/** The sites of the sources. An address without an answer returns the status 404. */
class FakeWeb(dispatcher: CoroutineDispatcher = Dispatchers.IO, private val onRequest: (HttpRequestData) -> Unit = {}) {
    private val answers = linkedMapOf<String, suspend MockRequestHandleScope.(HttpRequestData) -> HttpResponseData>()
    val requests = CopyOnWriteArrayList<HttpRequestData>()

    val engine = MockEngine(MockEngineConfig().apply {
        this.dispatcher = dispatcher
        addHandler { answer(this, it) }
    })

    private suspend fun answer(scope: MockRequestHandleScope, request: HttpRequestData): HttpResponseData {
        requests += request
        onRequest(request)
        val url = request.url.toString()
        val answer = synchronized(answers) { answers.entries.lastOrNull { matches(it.key, url) }?.value }
        return if (answer == null) scope.respondError(HttpStatusCode.NotFound) else scope.answer(request)
    }

    fun requestsTo(prefix: String) = requests.count { it.url.toString().startsWith(prefix) }

    private fun matches(address: String, url: String) =
        if (address.endsWith('*')) url.startsWith(address.dropLast(1)) else url == address

    /**
     * Answers each request to [address], which is a full address with its query. With `*` at the end, it is the
     * start of the address. The last registered answer wins.
     */
    fun on(address: String, answer: suspend MockRequestHandleScope.(HttpRequestData) -> HttpResponseData) {
        synchronized(answers) {
            answers.remove(address)
            answers[address] = answer
        }
    }

    fun json(address: String, resource: String, status: HttpStatusCode = HttpStatusCode.OK) =
        text(address, resource(resource).decodeToString(), status)

    fun text(address: String, text: String, status: HttpStatusCode = HttpStatusCode.OK) =
        on(address) { respond(text, status, headersOf(HttpHeaders.ContentType, "application/json")) }

    fun bytes(address: String, content: ByteArray) = on(address) { respond(content) }

    fun redirect(address: String, location: String) =
        on(address) { respond("", HttpStatusCode.Found, headersOf(HttpHeaders.Location, location)) }

    fun down(address: String) = on(address) { throw IOException("Connection refused") }
}

fun resource(path: String): ByteArray =
    checkNotNull(FakeWeb::class.java.getResourceAsStream("/$path")) { "No test data $path" }.use { it.readBytes() }

const val OPEN_LIBRARY = "https://openlibrary.org"
const val OPEN_LIBRARY_COVERS = "https://covers.openlibrary.org"
const val GOOGLE_BOOKS = "https://www.googleapis.com/books/v1/volumes"
const val FOX_ISBN = "9780140328721"
const val FOX_COVER = "$OPEN_LIBRARY_COVERS/b/id/15152634-L.jpg?default=false"
const val FOX_WORK_SEARCH =
    "$OPEN_LIBRARY/search.json?q=key%3A%22%2Fworks%2FOL45804W%22&fields=key%2Ctitle%2Cauthor_name&limit=1"
const val STORY_ISBN = "9780553804577"

/** "Fantastic Mr. Fox" as Open Library has it, without its cover. */
fun FakeWeb.addFox() {
    redirect("$OPEN_LIBRARY/isbn/$FOX_ISBN.json", "$OPEN_LIBRARY/books/OL7353617M.json")
    json("$OPEN_LIBRARY/books/OL7353617M.json", "openlibrary/edition-OL7353617M.json")
    json(FOX_WORK_SEARCH, "openlibrary/work-OL45804W.json")
}

/** "The Google story" as Google Books has it. */
fun FakeWeb.addGoogleStory() {
    json("$GOOGLE_BOOKS?q=isbn*", "googlebooks/search-none.json")
    json("$GOOGLE_BOOKS?q=isbn%3A$STORY_ISBN&maxResults=5", "googlebooks/search-google-story.json")
    json("$GOOGLE_BOOKS/zyTCAlFPjgYC", "googlebooks/volume-zyTCAlFPjgYC.json")
}

/** The start of each request to the Books API of Open Library. */
const val OPEN_LIBRARY_BATCH = "$OPEN_LIBRARY/api/books?*"

/** The ISBNs in a request to [OPEN_LIBRARY_BATCH]. */
fun HttpRequestData.batchIsbns(): List<String> =
    checkNotNull(url.parameters["bibkeys"]).split(',').map { it.removePrefix("ISBN:") }

/** An answer of [OPEN_LIBRARY_BATCH] with the JSON of the record of each ISBN. */
fun batchAnswer(records: Map<String, String>): String =
    records.entries.joinToString(",", "{", "}") { (isbn, record) -> """"ISBN:$isbn": {"bib_key": "ISBN:$isbn", "details": $record}""" }
