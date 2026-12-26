package io.github.mr3zee.artlibrary.allinone

import io.github.mr3zee.artlibrary.common.Environment
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.TelemetryRecorder
import io.github.mr3zee.artlibrary.common.TrustedProxies
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpRequest.BodyPublishers
import java.net.http.HttpResponse.BodyHandlers
import java.util.Base64
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertTrue

private const val AGENT = "canaryagent/1.0"
private const val SECRET = "canary password"
private const val SEARCH = "canarysearch"
private const val STATE = "canarystate"
private const val BAGGAGE = "canarybaggage"
private const val DATABASE_PASSWORD = "canarydbpassword"
private const val ADDRESS = "203.0.113.77"
private const val NETWORK = "2001:db8:c1c1:"

/** A trace ID that the browser selects. */
private val TRACE = "ab".repeat(16)

private val PROXIES = TrustedProxies.fromEnvironment("PROXIES", Environment(mapOf("PROXIES" to LOOPBACK)))

/** Sends marked values through all services and looks for them in the export and on the console. */
class TelemetryPrivacyTest {
    private val http = HttpClient.newHttpClient()

    /** The marked values by name. */
    private val secrets = linkedMapOf(
        "user agent" to AGENT, "password" to SECRET, "search text" to SEARCH, "trace state" to STATE,
        "baggage" to BAGGAGE, "database password" to DATABASE_PASSWORD, "trace ID" to TRACE,
        "address" to ADDRESS, "IPv6 network" to NETWORK,
        // The export has the bytes of the ID.
        "bytes of the trace ID" to "\u00ab".repeat(16),
    )

    private inner class Browser(val url: String, private val address: String) {
        var cookie = ""

        fun send(method: String, path: String, body: Any? = null, type: String = "application/json", expected: IntRange = 200..299): JsonElement? {
            val publisher = when (body) {
                null -> BodyPublishers.noBody()
                is ByteArray -> BodyPublishers.ofByteArray(body)
                else -> BodyPublishers.ofString("$body")
            }
            val request = HttpRequest.newBuilder(URI("$url$path")).method(method, publisher)
                .header("User-Agent", AGENT).header("traceparent", "00-$TRACE-${"cd".repeat(8)}-01").header("baggage", "who=$BAGGAGE")
                .header("tracestate", "a=$STATE").header("X-Forwarded-For", address)
                .header("Cookie", cookie).header("Content-Type", type).build()
            val response = http.send(request, BodyHandlers.ofByteArray())
            response.header("Set-Cookie")?.let { cookie = it.substringBefore(';') }
            val text = response.text
            assertTrue(response.statusCode() in expected, "$method $path: ${response.statusCode()} $text")
            return if (response.header("Content-Type").orEmpty().startsWith("application/json")) Json.parseToJsonElement(text) else null
        }

        fun register(name: String, display: String, invite: String? = null) {
            val code = invite?.let { ""","inviteCode":"$it"""" }.orEmpty()
            send("POST", "/api/v1/auth/register", """{"userName":"$name","password":"$SECRET","displayName":"$display"$code}""")
            send("PUT", "/api/v1/library/wings/BOOKS")
            secrets += "user name $name" to name
            secrets += "display name $display" to display
            val token = cookie.substringAfter('=')
            secrets += "session of $name" to token
        }
    }

    private fun JsonElement?.text(vararg path: String): String {
        var element = checkNotNull(this)
        for (name in path) element = if (element is JsonArray) element[name.toInt()] else element.jsonObject.getValue(name)
        return element.jsonPrimitive.content
    }

    /** Adds each ID, key, and version in an answer. */
    private fun mark(element: JsonElement?) {
        when (element) {
            is JsonObject -> for ((name, value) in element) {
                if (value is JsonPrimitive && value.isString && value.content.length > 12 &&
                    (name.endsWith("Id") || name == "id" || name == "version" || name == "code" || name.contains("cover", ignoreCase = true))
                ) {
                    secrets["$name ${value.content}"] = value.content
                }
                mark(value)
            }
            is JsonArray -> element.forEach(::mark)
            else -> Unit
        }
    }

    /** Uses each part of the library, and returns the paths of all requests that a failure can repeat. */
    private fun useLibrary(ann: Browser, kim: Browser): List<Pair<String, String>> {
        ann.register("canaryann", "Canary Annabel")
        kim.register("canarykim", "Canary Kimberly", ann.send("POST", "/api/v1/auth/invites").also(::mark).text("code"))
        secrets += "ISBN" to MATILDA_ISBN
        val matilda = ann.send("GET", "/api/v1/books/lookup?isbn=$MATILDA_ISBN").also(::mark).text("edition", "id")
        ann.send("GET", "/api/v1/books/lookup?isbn=9780306406157", expected = 404..404)
        secrets += "ISBN of an unknown book" to "9780306406157"
        ann.send("GET", "/api/v1/books/search?query=$SEARCH")
        val image = Base64.getDecoder().decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
        )
        val cover = ann.send("POST", "/api/v1/covers", image, "image/png").also(::mark)
        val key = checkNotNull(cover).jsonObject.values.first { it.jsonPrimitive.content.length > 30 }.jsonPrimitive.content
        secrets += "cover key" to key
        ann.send("GET", "/api/v1/covers/$key?size=small")
        secrets += "title" to "Canarytitle"
        secrets += "author" to "Canaryauthor"
        secrets += "shelf name" to "Canaryshelf"
        secrets += "status name" to "Canarystatus"
        val manual = ann.send("POST", "/api/v1/books/manual", """{"title":"Canarytitle","authors":["Canaryauthor"]}""").also(::mark).text("edition", "id")
        val shelf = ann.send("GET", "/api/v1/library?wing=BOOKS").also(::mark).text("shelves", "0", "id")
        ann.send("POST", "/api/v1/library/shelves?wing=BOOKS", """{"name":"Canaryshelf","index":1}""").also(::mark)
        ann.send("POST", "/api/v1/library/statuses?wing=BOOKS", """{"name":"Canarystatus","color":"#102030"}""").also(::mark)
        val item = ann.send(
            "POST", "/api/v1/library/items?wing=BOOKS",
            """{"recordId":"$matilda","target":{"place":{"type":"SHELF","shelfId":"$shelf"},"index":0}}""",
        ).also(::mark).text("itemId")
        secrets += "review" to "Canaryreview"
        ann.send("POST", "/api/v1/library/items/$item/reads", """{"date":"2020","ratingQuarters":28,"review":"Canaryreview"}""").also(::mark)
        secrets += "review of an opinion" to "Canaryopinion"
        ann.send("PUT", "/api/v1/library/items/$item/opinion", """{"ratingQuarters":28,"review":"Canaryopinion"}""").also(::mark)
        secrets += "private notes" to PRIVATE_MARKER
        val wish = ann.send(
            "POST", "/api/v1/library/items?wing=BOOKS",
            """{"recordId":"$manual","target":{"place":{"type":"CART"},"index":0}}""",
        ).also(::mark).text("itemId")
        for (id in listOf(item, wish)) ann.send("PUT", "/api/v1/library/items/$id/private-notes", """{"text":"$PRIVATE_MARKER"}""")
        ann.send("PUT", "/api/v1/library/items/$item/private-notes", """{"text":"$PRIVATE_MARKER ${"a".repeat(10_000)}"}""", expected = 400..400)
        ann.send("PUT", "/api/v1/library/items/$item/private-notes", """{"text":"$PRIVATE_MARKER""", expected = 400..400)
        // Each kind of crossed-out line. One is written again, one is rubbed out, and the others stay.
        secrets += "crossed-out line" to LINE_MARKER
        val read = ann.send("POST", "/api/v1/library/items/$item/reads", """{"review":"$LINE_MARKER read"}""").also(::mark).text("readId")
        ann.send("PUT", "/api/v1/library/reads/$read", """{"content":{"review":"$LINE_MARKER 2"},"shown":{"review":"$LINE_MARKER"}}""").also(::mark)
        ann.send("POST", "/api/v1/library/reads/$read/cross-out")
        ann.send("PUT", "/api/v1/library/items/$item/opinion", """{"review":"$LINE_MARKER opinion","shown":{"review":"$LINE_MARKER"}}""")
        val crossed = ann.send("PUT", "/api/v1/library/items/$item/opinion", "{}").also(::mark)
        val lines = List(3) { crossed.text("items", "0", "crossedOut", "$it", "id") }
        ann.send("POST", "/api/v1/library/crossed-out/${lines[0]}/restore").also(::mark)
        ann.send("DELETE", "/api/v1/library/crossed-out/${lines[1]}").also(::mark)
        ann.send("DELETE", "/api/v1/library/crossed-out/${lines[1]}", expected = 404..404)
        for (text in listOf("null", "\"$PRIVATE_MARKER\"")) ann.send("PUT", "/api/v1/library/items/$item/private-notes", """{"text":$text}""")
        ann.send("GET", "/api/v1/library?wing=BOOKS").also(::mark)

        // The second one is too early.
        ann.send("POST", "/api/v1/library/export", """{"privateNotes":true}""")
        ann.send("POST", "/api/v1/library/export", """{"privateNotes":true}""", expected = 429..429)

        // Both books go into the crate. One returns, and the other one falls.
        ann.send("POST", "/api/v1/library/crate/items", """{"itemId":"$item","expectedCrateIds":[]}""").also(::mark)
        ann.send("POST", "/api/v1/library/crate/items", """{"itemId":"$wish","expectedCrateIds":[]}""", expected = 409..409)
        ann.send("POST", "/api/v1/library/crate/items", """{"itemId":"$wish","expectedCrateIds":["$item"]}""").also(::mark)
        ann.send("PUT", "/api/v1/library/items/$item/private-notes", """{"text":"$PRIVATE_MARKER"}""", expected = 409..409)
        ann.send("GET", "/api/v1/library?wing=BOOKS").also(::mark)
        ann.send("POST", "/api/v1/library/crate/empty", """{"itemIds":["$wish"]}""").also(::mark)
        ann.send("POST", "/api/v1/library/crate/empty", """{"itemIds":["$wish"]}""", expected = 409..409)
        ann.send("PUT", "/api/v1/library/items/$item/place", """{"target":{"place":{"type":"SHELF","shelfId":"$shelf"},"index":0}}""")

        // Without it, the friend gets a closed room, and the calls below read nothing.
        val allOn = """{"showRatings":true,"showDates":true,"showReviews":true,"showWishlist":true,"showProgress":true}"""
        ann.send("PUT", "/api/v1/library/sharing", allOn).also(::mark)
        val link = ann.send("POST", "/api/v1/friends/invites").also(::mark).text("link")
        val code = link.substringAfter("code=")
        secrets += "friend invite" to code
        val unused = ann.send("POST", "/api/v1/friends/invites").also(::mark)
        secrets += "revoked friend invite" to unused.text("link").substringAfter("code=")
        val invite = unused.text("id")
        ann.send("DELETE", "/api/v1/friends/invites/$invite").also(::mark)
        val friend = kim.send("POST", "/api/v1/friends/requests", """{"address":"canaryann","invite":{"code":"$code"}}""")
            .also(::mark).text("friends", "0", "id")
        val room = kim.send("GET", "/api/v1/friends/$friend/library?wing=BOOKS").also(::mark)
        val version = room.text("version")
        kim.send("GET", "/api/v1/friends/$friend/library?wing=BOOKS&version=$version")
        val page = "Q2FuYXJ5cGFnZQ"
        secrets += "page of a visit" to page
        kim.send("GET", "/api/v1/friends/$friend/library?wing=BOOKS&page=$page", expected = 409..409)
        kim.send("GET", "/api/v1/friends/$friend/items/$item/cover?size=small", expected = 200..404)
        kim.send("POST", "/api/v1/friends/$friend/items/$item/cover/copy", expected = 201..404)
        val account = ann.send("GET", "/api/v1/admin/federation/accounts").also(::mark).text("accounts", "0", "accountId")
        ann.send("PUT", "/api/v1/admin/federation/accounts/$account", """{"enabled":true}""")
        manageAccount(ann, Browser(kim.url, ADDRESS))
        ann.send("GET", "/canarypath/unknown?canaryquery=1", expected = 200..404)
        secrets += "unknown path" to "canarypath"
        secrets += "query" to "canaryquery"
        return listOf(
            "GET" to "/api/v1/library?wing=BOOKS", "GET" to "/api/v1/books/lookup?isbn=$MATILDA_ISBN", "GET" to "/api/v1/books/search?query=$SEARCH",
            "GET" to "/api/v1/covers/$key?size=small", "DELETE" to "/api/v1/library/items/$item",
            "GET" to "/api/v1/friends/$friend/library?wing=BOOKS&version=$version", "GET" to "/api/v1/friends/$friend/library?wing=BOOKS&page=$page",
            "GET" to "/api/v1/friends/$friend/items/$item/cover",
            "POST" to "/api/v1/friends/$friend/items/$item/cover/copy", "DELETE" to "/api/v1/friends/invites/$invite",
            "DELETE" to "/api/v1/friends/$friend",
        )
    }

    /** Uses each action of an administrator on one account, and the registration mode. */
    private fun manageAccount(ann: Browser, lee: Browser) {
        lee.register("canarylee", "Canary Leandra")
        val list = checkNotNull(ann.send("GET", "/api/v1/admin/accounts").also(::mark)).jsonObject.getValue("accounts").jsonArray
        val account = list.single { it.text("userName") == "canarylee" }.text("id")
        val path = "/api/v1/admin/accounts/$account"
        val code = ann.send("POST", "$path/password-link").text("link").substringAfter("#code=")
        secrets += "password link" to code
        for (expected in listOf(204, 404)) {
            lee.send("POST", "/api/v1/auth/password-link", """{"code":"$code","newPassword":"$SECRET 2"}""", expected = expected..expected)
        }
        lee.send("POST", "/api/v1/auth/login", """{"userName":"canarylee","password":"$SECRET 2"}""")
        secrets += "second session of canarylee" to lee.cookie.substringAfter('=')
        lee.send("DELETE", "/api/v1/auth/password-letter")
        ann.send("POST", "$path/password-link")
        ann.send("DELETE", "$path/password-link")
        for (state in listOf("OFF", "ACTIVE", "OFF")) ann.send("PUT", "$path/state", """{"state":"$state"}""")
        ann.send("DELETE", path)
        ann.send("DELETE", path, expected = 404..404)
        ann.send("PUT", "/api/v1/admin/registration", """{"registrationMode":"OPEN"}""")
    }

    private fun record(test: (RealStack, TelemetryRecorder) -> Unit) = TelemetryRecorder("all-in-one").use { recorder ->
        RealStack(telemetry = recorder.telemetry, urlParameters = "?sslpassword=$DATABASE_PASSWORD", trustedProxies = PROXIES)
            .use { test(it, recorder) }
    }

    @Test
    fun noMarkedValueLeavesTheServices() = record { stack, recorder ->
        val ann = Browser(stack.url, ADDRESS)
        val kim = Browser(stack.url, "${NETWORK}c2c2::77")
        val requests = useLibrary(ann, kim)

        // The failures of the limit have the source too.
        for (number in 1..31) {
            // Another user name each time, so the limit of the source comes first.
            val expected = if (number <= 30) 401 else 429
            kim.send("POST", "/api/v1/auth/login", """{"userName":"canary$number","password":"$SECRET"}""", expected = expected..expected)
        }

        // The database rejects the second display name, and the message of the error has the name.
        stack.changeLibrary("CREATE UNIQUE INDEX one_display_name ON account (display_name)")
        ann.send("PUT", "/api/v1/auth/profile", """{"displayName":"Canary Kimberly"}""", expected = 500..500)
        stack.changeLibrary("DROP INDEX one_display_name")

        // The database puts the row into its error.
        stack.changeLibrary("ALTER TABLE private_notes ADD CONSTRAINT no_canary CHECK (text NOT LIKE '%failed%')")
        val path = requests.first { (method, path) -> method == "DELETE" && "/library/items/" in path }.second
        ann.send("PUT", "$path/private-notes", """{"text":"$PRIVATE_MARKER failed"}""", expected = 500..500)

        stack.changeLibrary("ALTER TABLE crossed_out_line ADD CONSTRAINT no_canary CHECK (id IS NULL) NOT VALID")
        ann.send("PUT", "$path/private-notes", """{"text":null}""", expected = 500..500)

        stack.web.down("https://openlibrary.org/*")
        stack.web.down("https://www.googleapis.com/*")
        ann.send("GET", "/api/v1/books/lookup?isbn=9780306406157", expected = 503..503)
        ann.send("GET", "/api/v1/books/search?query=$SEARCH", expected = 503..503)

        assertNothingOutside(stack)

        // The probe of the library writes its URL.
        stack.changeLibrary("DO \$\$ BEGIN EXECUTE format('ALTER DATABASE %I CONNECTION LIMIT 0', current_database()); END \$\$")
        ann.send("GET", "/api/v1/ready", expected = 503..503)

        for (stop in listOf(stack::stopCatalog, stack::stopFederation, stack::stopLibrary)) {
            stop()
            for ((method, path) in requests) kim.send(method, path, expected = 200..599)
        }
        assertEquals("", recorder.leaks(secrets).joinToString("\n"))
        assertUseful(recorder)
    }

    /** The sources get the ISBN and the search text, because they need them, but nothing about the trace and the user. */
    private fun assertNothingOutside(stack: RealStack) {
        val requests = stack.web.requests
        assertTrue(listOf("openlibrary.org", "www.googleapis.com").all { host -> requests.any { it.url.host == host } })
        for (request in requests) {
            val headers = request.headers.entries().associate { (name, values) -> name.lowercase() to values.joinToString() }
            for (name in listOf("traceparent", "tracestate", "baggage", "cookie")) assertTrue(name !in headers, "${request.url}: $headers")
            assertEquals(emptyList(), secrets.filterValues { secret -> headers.values.any { secret in it } }.keys.toList(), "$headers")
        }
    }

    /** The telemetry must still show the route, the call, the source, the status, and the duration. */
    private fun assertUseful(recorder: TelemetryRecorder) {
        val spans = recorder.exported("traces")
        val metrics = recorder.exported("metrics")
        for (text in listOf(
            "http.route", "/covers/{key}", "/items/{itemId}/cover", "http.response.status_code", "rpc.method", "UpdateProfile",
            "ReadFriendLibrary", "PutInCrate", "/crate/empty", "source", "open_library", "google_books",
        )) {
            assertContains(spans, text)
            assertContains(metrics, text)
        }
        assertContains(spans, "GET /api/v1/(session)/covers/{key}")
        assertContains(spans, "artlibrary.library.v1.AccountService/UpdateProfile")
        for (name in listOf("http.server.request.duration", "http.client.request.duration", "rpc.server.")) assertContains(metrics, name)

        val console = recorder.console.joinToString("\n")
        for (log in listOf(console, recorder.exported("logs"))) {
            assertContains(log, "The call artlibrary.library.v1.AccountService/UpdateProfile failed")
            assertContains(log, "PSQLException: SQL state 23505, constraint one_display_name")
            assertContains(log, "PSQLException: SQL state 23514, constraint no_canary")
            assertContains(log, "GET /api/v1/(session)/covers/{key} failed: 503 Service Unavailable")
            assertContains(log, Regex("The database jdbc:postgresql://[\\w.:\\[\\]]+/\\w+ isn't available"))
            assertContains(log, "Open Library isn't available: java.io.IOException")
        }
        assertContains(console, Regex("""ERROR \[all-in-one] GrpcErrorInterceptor \[trace_id=[0-9a-f]{32} span_id=[0-9a-f]{16}] - """))
    }
}
