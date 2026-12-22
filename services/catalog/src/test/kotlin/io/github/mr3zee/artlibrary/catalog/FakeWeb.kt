package io.github.mr3zee.artlibrary.catalog

import io.github.mr3zee.artlibrary.catalog.source.RateLimit
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.MockRequestHandleScope
import io.ktor.client.engine.mock.respond
import io.ktor.client.engine.mock.respondError
import io.ktor.client.request.HttpRequestData
import io.ktor.client.request.HttpResponseData
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import java.io.IOException
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.time.Duration

internal val noLimit = RateLimit(burst = 1, interval = Duration.ZERO)

/** The sites of the sources. An address without an answer returns the status 404. */
class FakeWeb {
    private val answers = linkedMapOf<String, suspend MockRequestHandleScope.(HttpRequestData) -> HttpResponseData>()
    val requests = CopyOnWriteArrayList<HttpRequestData>()

    val engine = MockEngine { request ->
        requests += request
        val url = request.url.toString()
        val answer = synchronized(answers) { answers.entries.lastOrNull { url.startsWith(it.key) }?.value }
        if (answer == null) respondError(HttpStatusCode.NotFound) else answer(request)
    }

    fun requestsTo(prefix: String) = requests.count { it.url.toString().startsWith(prefix) }

    /** Answers each request to an address that starts with [prefix]. The last registered answer wins. */
    fun on(prefix: String, answer: suspend MockRequestHandleScope.(HttpRequestData) -> HttpResponseData) {
        synchronized(answers) {
            answers.remove(prefix)
            answers[prefix] = answer
        }
    }

    fun json(prefix: String, resource: String, status: HttpStatusCode = HttpStatusCode.OK) =
        text(prefix, resource(resource).decodeToString(), status)

    fun text(prefix: String, text: String, status: HttpStatusCode = HttpStatusCode.OK) =
        on(prefix) { respond(text, status, headersOf(HttpHeaders.ContentType, "application/json")) }

    fun bytes(prefix: String, content: ByteArray) = on(prefix) { respond(content) }

    fun redirect(prefix: String, location: String) =
        on(prefix) { respond("", HttpStatusCode.Found, headersOf(HttpHeaders.Location, location)) }

    fun down(prefix: String) = on(prefix) { throw IOException("Connection refused") }
}

fun resource(path: String): ByteArray =
    checkNotNull(FakeWeb::class.java.getResourceAsStream("/$path")) { "No test data $path" }.use { it.readBytes() }

const val OPEN_LIBRARY = "https://openlibrary.org"
const val OPEN_LIBRARY_COVERS = "https://covers.openlibrary.org"
const val GOOGLE_BOOKS = "https://www.googleapis.com/books/v1/volumes"
const val FOX_ISBN = "9780140328721"
const val FOX_COVER = "$OPEN_LIBRARY_COVERS/b/id/15152634-L.jpg"
const val STORY_ISBN = "9780553804577"

/** "Fantastic Mr. Fox" as Open Library has it, without its cover. */
fun FakeWeb.addFox() {
    redirect("$OPEN_LIBRARY/isbn/$FOX_ISBN.json", "$OPEN_LIBRARY/books/OL7353617M.json")
    json("$OPEN_LIBRARY/books/OL7353617M.json", "openlibrary/edition-OL7353617M.json")
    json("$OPEN_LIBRARY/search.json?q=key%3A%22%2Fworks%2FOL45804W", "openlibrary/work-OL45804W.json")
}

/** "The Google story" as Google Books has it. */
fun FakeWeb.addGoogleStory() {
    json("$GOOGLE_BOOKS?q=isbn", "googlebooks/search-none.json")
    json("$GOOGLE_BOOKS?q=isbn%3A$STORY_ISBN", "googlebooks/search-google-story.json")
    json("$GOOGLE_BOOKS/zyTCAlFPjgYC", "googlebooks/volume-zyTCAlFPjgYC.json")
}
