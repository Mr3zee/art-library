package io.github.mr3zee.artlibrary.gateway

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.library.Library
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.EditionSource
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsResponse
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.federation.v1.SharedEdition
import io.github.mr3zee.artlibrary.federation.v1.SharedItem
import io.github.mr3zee.artlibrary.federation.v1.SharedLibraryHeader
import io.github.mr3zee.artlibrary.federation.v1.invoke
import io.github.mr3zee.artlibrary.friends.v1.FriendLibraryPage
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryRequest
import io.github.mr3zee.artlibrary.friends.v1.ReadFriendLibraryResponse
import io.github.mr3zee.artlibrary.friends.v1.VisitService
import io.github.mr3zee.artlibrary.friends.v1.invoke
import io.github.mr3zee.artlibrary.gateway.conformance.RunningGateway
import io.github.mr3zee.artlibrary.library.v1.Cart
import io.github.mr3zee.artlibrary.library.v1.CustomStatuses
import io.github.mr3zee.artlibrary.library.v1.GetLibraryRequest
import io.github.mr3zee.artlibrary.library.v1.GetLibraryResponse
import io.github.mr3zee.artlibrary.library.v1.Item
import io.github.mr3zee.artlibrary.library.v1.ItemKind
import io.github.mr3zee.artlibrary.library.v1.LibraryChange
import io.github.mr3zee.artlibrary.library.v1.LibraryService
import io.github.mr3zee.artlibrary.library.v1.OnCart
import io.github.mr3zee.artlibrary.library.v1.Place
import io.github.mr3zee.artlibrary.library.v1.ReorderShelfRequest
import io.github.mr3zee.artlibrary.library.v1.ReorderShelfResponse
import io.github.mr3zee.artlibrary.library.v1.Wing
import io.github.mr3zee.artlibrary.library.v1.invoke
import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsBytes
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.http.encodeURLParameter
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import kotlinx.serialization.json.Json
import org.junit.jupiter.api.io.TempDir
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.Socket
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The compression of the answers, and the tag of the own library. */
class CompressionTest {
    private var books = 200
    private var editionTitle = "The same title"
    private var isReversed = false
    private val orders = mutableListOf<List<String>>()

    private val library = object : LibraryService by unused() {
        override suspend fun getLibrary(message: GetLibraryRequest) = GetLibraryResponse {
            cart = Cart { itemIds = List(books) { "i$it" } }
            customStatuses = CustomStatuses {}
            items = List(books) {
                Item {
                    id = "i$it"
                    kind = ItemKind.BOOK
                    recordId = "e$it"
                    place = Place { kind = Place.Kind.Cart(OnCart {}) }
                }
            }.let { if (isReversed) it.reversed() else it }
            revision = 4
            accountId = message.accountId
        }

        override suspend fun reorderShelf(message: ReorderShelfRequest): ReorderShelfResponse {
            orders += message.itemIds
            return ReorderShelfResponse {
                change = LibraryChange {
                    wing = Wing.BOOKS
                    revision = 5
                }
            }
        }
    }

    private val catalog = object : CatalogService by unused() {
        override suspend fun getEditions(message: GetEditionsRequest) = GetEditionsResponse {
            editions = message.ids.map {
                Edition {
                    id = it
                    title = editionTitle
                    source = EditionSource.MANUAL
                    sourceKey = it
                }
            }.let { all -> if (isReversed) all.sortedByDescending { it.id } else all }
        }
    }

    private suspend fun HttpClient.library(accept: String? = "gzip, deflate, br, zstd", vararg headers: Pair<String, String>) =
        get("/api/v1/library?wing=BOOKS") {
            signedIn()
            accept?.let { header(HttpHeaders.AcceptEncoding, it) }
            for ((name, value) in headers) header(name, value)
        }

    private suspend fun HttpResponse.unzipped() = GZIPInputStream(bodyAsBytes().inputStream()).readBytes().decodeToString()

    private fun assertPlain(response: HttpResponse, case: String) {
        assertEquals(HttpStatusCode.OK, response.status, case)
        assertNull(response.headers[HttpHeaders.ContentEncoding], case)
    }

    @Test
    fun compressesTheLibrary() = testGateway(catalog, library) {
        val plain = client.library(accept = null)
        assertPlain(plain, "without Accept-Encoding")
        val response = client.library()
        assertEquals(listOf("gzip"), response.headers.getAll(HttpHeaders.ContentEncoding))
        assertEquals(listOf(HttpHeaders.AcceptEncoding), response.headers.getAll(HttpHeaders.Vary))
        assertNull(response.headers[HttpHeaders.ContentLength])
        assertEquals(plain.bodyAsText(), response.unzipped())
        assertEquals(books, Json.decodeFromString<Library>(response.unzipped()).items.size)
        assertTrue(response.bodyAsBytes().size * 5 < plain.bodyAsBytes().size)
    }

    @Test
    fun sendsTheLibraryPlainWhenTheClientNeedsIt() = testGateway(catalog, library) {
        for (accept in listOf("identity", "br", "gzip;q=0", "*;q=0")) assertPlain(client.library(accept), accept)
        assertPlain(client.library("gzip", HttpHeaders.Range to "bytes=0-99"), "range")
        books = 1
        assertPlain(client.library(), "small")
    }

    @Test
    fun sendsTheLibraryPlainToAnOldProxy() = RunningGateway(catalog, library, FakeSessions()).use { gateway ->
        fun head(version: String): List<String> = Socket(LOOPBACK, gateway.port).use { socket ->
            // Only for a test that hangs.
            socket.soTimeout = 60_000
            val request = "GET /api/v1/library?wing=BOOKS HTTP/$version\r\nHost: localhost\r\nConnection: close\r\nAccept-Encoding: gzip\r\n" +
                "Cookie: art_library_session=${TOKEN.encodeURLParameter()}\r\n\r\n"
            socket.getOutputStream().write(request.encodeToByteArray())
            socket.getInputStream().readBytes().decodeToString().substringBefore("\r\n\r\n").lowercase().lines()
        }
        assertTrue("content-encoding: gzip" in head("1.1"))
        val old = head("1.0")
        assertTrue(old.none { it.startsWith("content-encoding") || it.startsWith("transfer-encoding") }, "$old")
        assertTrue(old.any { it.startsWith("content-length: ") }, "$old")
    }

    @Test
    fun answersAKnownTagWithoutTheLibrary() = testGateway(catalog, library) {
        val first = client.library()
        val tag = assertNotNull(first.headers[HttpHeaders.ETag])
        // The bytes of a compressed answer aren't the bytes of a plain one, so the tag is weak.
        assertTrue(Regex("W/\"[A-Za-z0-9_-]{43}\"").matches(tag), tag)
        assertEquals(tag, client.library(accept = null).headers[HttpHeaders.ETag])
        for (known in listOf(tag, tag.removePrefix("W/"), "\"other\", $tag")) {
            val same = client.library(headers = arrayOf(HttpHeaders.IfNoneMatch to known))
            assertEquals(HttpStatusCode.NotModified, same.status, known)
            assertEquals(0, same.bodyAsBytes().size)
            assertEquals(tag, same.headers[HttpHeaders.ETag])
        }
        // The services return the same library in another order.
        isReversed = true
        assertEquals(HttpStatusCode.NotModified, client.library(headers = arrayOf(HttpHeaders.IfNoneMatch to tag)).status)
        // The revision stays the same.
        editionTitle = "A new title"
        val changed = client.library(headers = arrayOf(HttpHeaders.IfNoneMatch to tag))
        assertEquals(HttpStatusCode.OK, changed.status)
        assertNotEquals(tag, changed.headers[HttpHeaders.ETag])
        assertTrue("A new title" in changed.unzipped())
    }

    /** The library has the private notes. A proxy and the browser must not keep it, also not with a tag. */
    @Test
    fun noCacheStoresTheLibrary() = testGateway(catalog, library) {
        val first = client.library()
        val same = client.library(headers = arrayOf(HttpHeaders.IfNoneMatch to first.headers[HttpHeaders.ETag]!!))
        for (response in listOf(first, same)) assertEquals(listOf("no-store"), response.headers.getAll(HttpHeaders.CacheControl))
    }

    @Test
    fun givesNoTagWithoutASession() = testGateway(catalog, library) {
        val response = client.get("/api/v1/library?wing=BOOKS") { header(HttpHeaders.IfNoneMatch, "*") }
        response.assertError(HttpStatusCode.Unauthorized, ApiErrorCode.UNAUTHENTICATED)
        assertNull(response.headers[HttpHeaders.ETag])
    }

    /** A tag of a friend's library would show each change of the answer to a proxy. The visit has its own version. */
    @Test
    fun compressesAVisitWithoutATag() {
        val visits = object : VisitService by unused() {
            override suspend fun readFriendLibrary(message: ReadFriendLibraryRequest) = ReadFriendLibraryResponse {
                result = ReadFriendLibraryResponse.Result.Page(FriendLibraryPage {
                    library = SharedLibraryHeader { itemCount = 100 }
                    items = List(100) {
                        SharedItem {
                            id = "i$it"
                            record = SharedItem.Record.Edition(SharedEdition { title = "T" })
                        }
                    }
                })
            }
        }
        testGateway(visits = visits) {
            val response = client.get("/api/v1/friends/f/library") {
                signedIn()
                header(HttpHeaders.AcceptEncoding, "gzip")
            }
            assertEquals("gzip", response.headers[HttpHeaders.ContentEncoding])
            assertNull(response.headers[HttpHeaders.ETag])
            assertEquals("no-store", response.headers[HttpHeaders.CacheControl])
        }
    }

    /** A new route can have a secret in its answer (BREACH). */
    @Test
    fun doesNotCompressARouteThatDidNotAskForIt() = testGateway(
        extraRoutes = { get("/api/v1/extra") { call.respondText("a".repeat(10_000), ContentType.Application.Json) } },
    ) {
        assertPlain(client.get("/api/v1/extra") { header(HttpHeaders.AcceptEncoding, "gzip") }, "extra")
    }

    @Test
    fun compressesTheTextFilesOfTheWebApp(@TempDir dir: File) {
        val assets = dir.resolve("assets").apply { mkdirs() }
        val text = "text ".repeat(1_000)
        dir.resolve("index.html").writeText(text)
        for (name in listOf("a.js", "a.css", "a.svg", "a.woff2", "a.woff", "a.png", "a.jpg", "a.webp", "a.mp3")) assets.resolve(name).writeText(text)
        testGateway(config = testConfig.copy(webDir = dir)) {
            suspend fun file(path: String, range: String? = null) = client.get(path) {
                header(HttpHeaders.AcceptEncoding, "gzip")
                range?.let { header(HttpHeaders.Range, it) }
            }
            for (path in listOf("/", "/shelf/1", "/assets/a.js", "/assets/a.css", "/assets/a.svg")) {
                val response = file(path)
                assertEquals("gzip", response.headers[HttpHeaders.ContentEncoding], path)
                assertEquals(HttpHeaders.AcceptEncoding, response.headers[HttpHeaders.Vary], path)
                assertEquals(text, response.unzipped(), path)
                val cache = if (path.startsWith("/assets")) "max-age=31536000, public, immutable" else "no-cache"
                assertEquals(cache, response.headers[HttpHeaders.CacheControl], path)
                assertPlain(file(path, "bytes=0-9"), "range of $path")
            }
            for (name in listOf("a.woff2", "a.woff", "a.png", "a.jpg", "a.webp", "a.mp3")) assertPlain(file("/assets/$name"), name)
        }
    }

    /** A small compressed body can become larger than each limit. */
    @Test
    fun doesNotDecodeTheBodyOfARequest() = testGateway(catalog, library) {
        fun body(size: Int) = """{"itemIds":["${"a".repeat(size)}"]}"""
        for (size in listOf(10, 5 * 1024 * 1024)) {
            val bytes = ByteArrayOutputStream().also { out -> GZIPOutputStream(out).use { it.write(body(size).encodeToByteArray()) } }.toByteArray()
            assertTrue(bytes.size < 10_000)
            client.put("/api/v1/library/shelves/s/items") {
                signedIn()
                header(HttpHeaders.ContentEncoding, "gzip")
                contentType(ContentType.Application.Json)
                setBody(bytes)
            }.assertError(HttpStatusCode.BadRequest, ApiErrorCode.BAD_REQUEST)
        }
        assertEquals(emptyList(), orders)
    }
}
