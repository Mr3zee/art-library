package io.github.mr3zee.artlibrary.catalog

import io.github.mr3zee.artlibrary.catalog.v1.CancelIsbnBatchRequest
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.Cover
import io.github.mr3zee.artlibrary.catalog.v1.CoverSize
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.EditionSource
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.GetIsbnBatchRequest
import io.github.mr3zee.artlibrary.catalog.v1.ImportEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatch
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatchResultState
import io.github.mr3zee.artlibrary.catalog.v1.IsbnBatchState
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnRequest
import io.github.mr3zee.artlibrary.catalog.v1.ManualEdition
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.SearchEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.StartIsbnBatchRequest
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.TelemetryRecorder
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.grpcClient
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpStatusCode
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.description
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import kotlinx.rpc.withService
import org.junit.jupiter.api.io.TempDir
import java.awt.Color
import java.nio.file.Files
import java.nio.file.Path
import java.security.MessageDigest
import java.sql.DriverManager
import java.util.HexFormat
import java.util.UUID
import javax.imageio.ImageIO
import kotlin.io.path.createFile
import kotlin.io.path.deleteExisting
import kotlin.io.path.isRegularFile
import kotlin.io.path.readBytes
import kotlin.io.path.walk
import kotlin.io.path.writeBytes
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

/** The rules of `catalog.proto`, over gRPC, with a real database and fake sources. */
class CatalogServiceTest {
    @TempDir
    lateinit var coverDir: Path

    private val web = FakeWeb()
    private val database: DatabaseConfig by lazy { TestPostgres.createDatabase("catalog") }
    private val png = stripes(40, Color.RED to 30, Color.BLUE to 20).encode("png")

    private fun withCatalog(
        googleKey: String? = "key",
        timeLimit: Duration = 8.seconds,
        web: FakeWeb = this.web,
        coverDir: Path = this.coverDir,
        telemetry: OpenTelemetry = OpenTelemetry.noop(),
        block: suspend (CatalogService) -> Unit,
    ) {
        val config = CatalogConfig(GrpcServiceConfig(LOOPBACK, 0, database), coverDir, "TestAgent", googleKey)
        startCatalog(config, telemetry, web.engine, timeLimit, noLimit).use { server ->
            val client = grpcClient("$LOOPBACK:${server.port}", telemetry)
            try {
                runBlocking { block(client.withService<CatalogService>()) }
            } finally {
                client.shutdownNow()
            }
        }
    }

    private suspend fun assertFails(code: GrpcStatusCode, description: String? = null, call: suspend () -> Unit) {
        val status = assertFailsWith<GrpcStatusException> { call() }.status
        assertEquals(code, status.statusCode, status.description)
        assertFalse(status.description.isNullOrBlank())
        if (description != null) assertEquals(description, status.description)
    }

    private suspend fun CatalogService.lookup(text: String): Edition =
        lookupByIsbn(LookupByIsbnRequest { isbn = text }).edition

    private suspend fun CatalogService.import(from: EditionSource, key: String): Edition =
        importEdition(ImportEditionRequest { source = from; sourceKey = key }).edition

    private suspend fun CatalogService.search(text: String, max: Int = 10) =
        searchEditions(SearchEditionsRequest { query = text; limit = max }).candidates

    private suspend fun CatalogService.create(account: String = "ann", values: ManualEdition.Builder.() -> Unit) =
        createManualEdition(
            CreateManualEditionRequest { createdByAccountId = account; edition = ManualEdition(values) },
        ).edition

    private suspend fun CatalogService.update(
        id: String,
        account: String = "ann",
        values: ManualEdition.Builder.() -> Unit,
    ) = updateManualEdition(
        UpdateManualEditionRequest { editionId = id; accountId = account; edition = ManualEdition(values) },
    ).edition

    private suspend fun CatalogService.upload(bytes: ByteArray, type: String = "image/png"): Cover =
        uploadCover(UploadCoverRequest { accountId = "ann"; content = ByteString(bytes); contentType = type }).cover

    private suspend fun CatalogService.get(vararg keys: String) =
        getEditions(GetEditionsRequest { ids = keys.toList() })

    private suspend fun CatalogService.read(key: String) = readCover(ReadCoverRequest { coverKey = key }).toList()

    private fun count(table: String): Int =
        DriverManager.getConnection(database.jdbcUrl, database.user, database.password).use { connection ->
            connection.createStatement().executeQuery("SELECT count(*) FROM $table").use { it.next(); it.getInt(1) }
        }

    // Lookup

    @Test
    fun lookupStoresEditionAndCover() {
        web.addFox()
        web.bytes(FOX_COVER, png)
        withCatalog { catalog ->
            val edition = catalog.lookup("0-14-032872-6")
            assertEquals("Fantastic Mr. Fox", edition.title)
            assertEquals(listOf("Roald Dahl"), edition.authors)
            assertEquals(FOX_ISBN to "0140328726", edition.isbn13 to edition.isbn10)
            assertEquals(EditionSource.OPEN_LIBRARY to "OL7353617M", edition.source to edition.sourceKey)
            assertEquals("1988-10-01", edition.publishDate)
            assertFalse(edition.presence.hasSubtitle)
            assertFalse(edition.presence.hasHeightMm)
            assertTrue(edition.presence.hasCover)
            assertEquals(50 to 40, edition.cover.width to edition.cover.height)
            assertEquals(2, edition.cover.dominantColors.size)

            val requests = web.requests.size
            assertEquals(edition, catalog.lookup(FOX_ISBN))
            assertEquals(edition, catalog.import(EditionSource.OPEN_LIBRARY, "OL7353617M"))
            assertEquals(listOf(edition), catalog.get(edition.id).editions)
            assertEquals(requests, web.requests.size)
        }
        // The edition is in the database, so the sources aren't necessary after a restart.
        withCatalog(web = FakeWeb()) { assertEquals("Fantastic Mr. Fox", it.lookup(FOX_ISBN).title) }
    }

    @Test
    fun lookupRejectsWrongIsbn() = withCatalog { catalog ->
        assertFails(GrpcStatusCode.INVALID_ARGUMENT, "An ISBN has 10 or 13 characters.") { catalog.lookup("123") }
        assertEquals(0, web.requests.size)
    }

    @Test
    fun lookupFallsBackToGoogleBooks() {
        web.addGoogleStory()
        withCatalog { catalog ->
            val edition = catalog.lookup(STORY_ISBN)
            assertEquals(EditionSource.GOOGLE_BOOKS to "zyTCAlFPjgYC", edition.source to edition.sourceKey)
            // Also when Open Library doesn't answer.
            web.down("$OPEN_LIBRARY*")
            assertEquals(edition, catalog.lookup(STORY_ISBN))
        }
    }

    @Test
    fun lookupPrefersOpenLibrary() {
        web.addGoogleStory()
        web.addFox()
        withCatalog { catalog ->
            assertEquals(EditionSource.GOOGLE_BOOKS, catalog.lookup(STORY_ISBN).source)
            // An older Google Books edition and a newer Open Library edition with one ISBN.
            val record = resource("openlibrary/edition-OL7353617M.json").decodeToString()
            web.text("$OPEN_LIBRARY/books/OL7353617M.json", record.replace(FOX_ISBN, STORY_ISBN))
            val imported = catalog.import(EditionSource.OPEN_LIBRARY, "OL7353617M")
            assertEquals(imported, catalog.lookup(STORY_ISBN))
            // The second ISBN of the same record also finds the edition.
            assertEquals(imported.id, catalog.lookup(FOX_ISBN).id)
        }
    }

    @Test
    fun lookupFindsNothing() {
        web.json("$GOOGLE_BOOKS*", "googlebooks/search-none.json")
        withCatalog { catalog ->
            assertFails(GrpcStatusCode.NOT_FOUND, "No edition has the ISBN $FOX_ISBN.") { catalog.lookup(FOX_ISBN) }
            for (failing in listOf(OPEN_LIBRARY, GOOGLE_BOOKS)) {
                val other = if (failing == OPEN_LIBRARY) GOOGLE_BOOKS else OPEN_LIBRARY
                val status = if (other == GOOGLE_BOOKS) HttpStatusCode.OK else HttpStatusCode.NotFound
                web.text("$other*", """{"totalItems": 0}""", status)
                web.down("$failing*")
                assertFails(GrpcStatusCode.UNAVAILABLE) { catalog.lookup(FOX_ISBN) }
            }
            assertEquals(0, count("edition"))
        }
    }

    @Test
    fun lookupWithoutGoogleKeyAsksOnlyOpenLibrary() = withCatalog(googleKey = null) { catalog ->
        assertFails(GrpcStatusCode.NOT_FOUND) { catalog.lookup(FOX_ISBN) }
        // A retry doesn't help, so this isn't UNAVAILABLE.
        assertFails(GrpcStatusCode.FAILED_PRECONDITION) { catalog.import(EditionSource.GOOGLE_BOOKS, "zyTCAlFPjgYC") }
        assertEquals(0, web.requestsTo(GOOGLE_BOOKS))
    }

    @Test
    fun sourceWithoutAnswerIsUnavailable() {
        for (site in listOf(OPEN_LIBRARY, GOOGLE_BOOKS)) web.on("$site*") { awaitCancellation() }
        withCatalog(timeLimit = 300.milliseconds) { catalog ->
            assertFails(GrpcStatusCode.UNAVAILABLE) { catalog.lookup(FOX_ISBN) }
            assertFails(GrpcStatusCode.UNAVAILABLE) { catalog.search("fox") }
            assertFails(GrpcStatusCode.UNAVAILABLE) { catalog.import(EditionSource.OPEN_LIBRARY, "OL1M") }
        }
    }

    @Test
    fun telemetryHasNoIsbnNoSearchTextAndNoCover() {
        val words = "canarywords"
        web.addFox()
        web.text(FOX_COVER, "This isn't an image")
        TelemetryRecorder("catalog").use { recorder ->
            lateinit var edition: String
            lateinit var cover: String
            withCatalog(telemetry = recorder.telemetry) { catalog ->
                edition = catalog.lookup(FOX_ISBN).id
                cover = catalog.upload(png).key
                Files.delete(coverDir.toFile().walk().first { it.isFile && it.name.startsWith(cover) }.toPath())
                assertFails(GrpcStatusCode.NOT_FOUND) { catalog.read(cover) }
                web.down("$OPEN_LIBRARY/*")
                web.down("$GOOGLE_BOOKS*")
                assertFails(GrpcStatusCode.UNAVAILABLE) { catalog.lookup(STORY_ISBN) }
                assertFails(GrpcStatusCode.UNAVAILABLE) { catalog.search(words) }
            }
            val secrets = mapOf(
                "ISBN" to FOX_ISBN, "second ISBN" to STORY_ISBN, "search text" to words, "edition" to edition, "cover" to cover,
                "address of the cover" to "15152634", "key of Open Library" to "OL7353617M",
            )
            assertEquals("", recorder.leaks(secrets).joinToString("\n"))
            val log = recorder.exported("logs")
            assertContains(log, "Open Library isn't available: java.io.IOException")
            assertContains(log, "A downloaded cover isn't valid")
            assertContains(log, "The database has a cover that the cover directory doesn't have")
            for (signal in listOf("traces", "metrics")) for (source in listOf("open_library", "google_books", "covers")) {
                assertContains(recorder.exported(signal), source)
            }
        }
    }

    @Test
    fun retriesMissingCover() {
        web.addFox()
        web.down(FOX_COVER)
        withCatalog { catalog ->
            val edition = catalog.lookup(FOX_ISBN)
            assertFalse(edition.presence.hasCover)
            web.bytes(FOX_COVER, "not an image".encodeToByteArray())
            assertFalse(catalog.lookup(FOX_ISBN).presence.hasCover)

            web.bytes(FOX_COVER, png)
            val complete = catalog.import(EditionSource.OPEN_LIBRARY, "OL7353617M")
            assertTrue(complete.presence.hasCover)
            assertEquals(edition.id, complete.id)
            assertEquals(complete, catalog.lookup(FOX_ISBN))
            assertEquals(3, web.requestsTo(FOX_COVER))
        }
    }

    @Test
    fun coverThatTheServiceCannotStoreDoesNotFailTheLookup() {
        web.addFox()
        web.bytes(FOX_COVER, stripes(10, Color.RED to 70_000).encode("png"))
        val directory = coverDir.resolve("covers")
        withCatalog(coverDir = directory) { catalog ->
            assertFalse(catalog.lookup(FOX_ISBN).presence.hasCover)

            // A file in place of the directory, so that each write fails.
            web.bytes(FOX_COVER, png)
            directory.deleteExisting()
            directory.createFile()
            assertFalse(catalog.lookup(FOX_ISBN).presence.hasCover)

            directory.deleteExisting()
            assertTrue(catalog.lookup(FOX_ISBN).presence.hasCover)
        }
    }

    @Test
    fun mergedEditionHasTwoKeys() {
        web.addFox()
        web.text(
            "$OPEN_LIBRARY/books/OL5M.json",
            """{"key": "/books/OL5M", "type": {"key": "/type/redirect"}, "location": "/books/OL7353617M"}""",
        )
        web.bytes(FOX_COVER, png)
        withCatalog { catalog ->
            val edition = catalog.import(EditionSource.OPEN_LIBRARY, "OL5M")
            assertEquals("OL7353617M", edition.sourceKey)
            val requests = web.requests.size
            assertEquals(edition, catalog.import(EditionSource.OPEN_LIBRARY, "OL5M"))
            assertEquals(edition, catalog.import(EditionSource.OPEN_LIBRARY, "OL7353617M"))
            assertEquals(requests, web.requests.size)
        }
    }

    @Test
    fun cutsLongTextsOfTheSources() {
        val authors = List(60) { "\"${"a".repeat(300)}$it\"" }
        web.text(
            "$GOOGLE_BOOKS/long",
            """{"id": "long", "volumeInfo": {"title": "${"t".repeat(499)}\uD83D\uDCD6", "authors": $authors,
              "subtitle": "${"s".repeat(501)}", "publisher": "${"p".repeat(201)}"}}""",
        )
        withCatalog { catalog ->
            val edition = catalog.import(EditionSource.GOOGLE_BOOKS, "long")
            // The last character of the title has two code units, and there is only space for one.
            assertEquals("t".repeat(499), edition.title)
            assertEquals(500 to 200, edition.subtitle.length to edition.publisher.length)
            assertEquals(50 to setOf(200), edition.authors.size to edition.authors.map { it.length }.toSet())
        }
    }

    @Test
    fun editionWithoutCoverAtTheSourceHasNoRetry() {
        web.addFox()
        web.json("$OPEN_LIBRARY/books/OL47678729M.json", "openlibrary/edition-OL47678729M-no-cover.json")
        withCatalog { catalog ->
            val edition = catalog.import(EditionSource.OPEN_LIBRARY, "OL47678729M")
            assertFalse(edition.presence.hasCover)
            val requests = web.requests.size
            assertEquals(edition, catalog.import(EditionSource.OPEN_LIBRARY, "OL47678729M"))
            assertEquals(requests, web.requests.size)
        }
    }

    @Test
    fun simultaneousLookupsStoreOneEdition() {
        web.addFox()
        web.bytes(FOX_COVER, png)
        web.on("$OPEN_LIBRARY/books/OL7353617M.json") {
            delay(300)
            respond(resource("openlibrary/edition-OL7353617M.json"))
        }
        withCatalog { catalog ->
            val editions = runBlocking { List(10) { async { catalog.lookup(FOX_ISBN) } }.awaitAll() }
            assertEquals(1, editions.distinct().size)
            assertEquals(1, web.requestsTo("$OPEN_LIBRARY/isbn/"))
            assertEquals(1, web.requestsTo(FOX_COVER))
        }
        assertEquals(1, count("edition"))
    }

    @Test
    fun twoInstancesStoreOneEdition() {
        web.addFox()
        web.bytes(FOX_COVER, png)
        // Another process with the same database.
        val otherWeb = FakeWeb().apply { addFox(); bytes(FOX_COVER, png) }
        withCatalog { first ->
            withCatalog(web = otherWeb) { second ->
                val editions = runBlocking {
                    List(8) { index ->
                        async {
                            val catalog = if (index % 2 == 0) first else second
                            if (index < 4) catalog.lookup(FOX_ISBN)
                            else catalog.import(EditionSource.OPEN_LIBRARY, "OL7353617M")
                        }
                    }.awaitAll()
                }
                assertEquals(1, editions.distinct().size)
            }
        }
        assertEquals(listOf(1, 1, 1, 1), listOf("edition", "work", "cover", "edition_isbn").map(::count))
    }

    // Search

    @Test
    fun searchStoresNothing() {
        web.json("$OPEN_LIBRARY/search.json*", "openlibrary/search-matilda.json")
        web.json("$GOOGLE_BOOKS*", "googlebooks/search-google-story.json")
        withCatalog { catalog ->
            val candidates = catalog.search(" roald dahl matilda ")
            assertEquals(6, candidates.size)
            val first = candidates.first()
            assertEquals("Matilda" to listOf("Roald Dahl"), first.title to first.authors)
            assertEquals(EditionSource.OPEN_LIBRARY to "OL53287015M", first.source to first.sourceKey)
            assertEquals(1996 to "9780606027458", first.publishYear to first.isbn13)
            assertEquals(EditionSource.GOOGLE_BOOKS, candidates.last().source)

            // Enough results from Open Library, so Google Books isn't necessary.
            val requests = web.requestsTo(GOOGLE_BOOKS)
            assertEquals(candidates.take(2), catalog.search("matilda", max = 2))
            assertEquals(requests, web.requestsTo(GOOGLE_BOOKS))
        }
        assertEquals(0, count("edition"))
    }

    @Test
    fun searchUsesTheSourcesThatAnswer() {
        web.down("$OPEN_LIBRARY*")
        web.json("$GOOGLE_BOOKS*", "googlebooks/search-google-story.json")
        withCatalog { catalog ->
            assertEquals("The Google story", catalog.search("google").single().title)
            web.json("$OPEN_LIBRARY/search.json*", "openlibrary/search-none.json")
            web.down("$GOOGLE_BOOKS*")
            assertEquals(emptyList(), catalog.search("google"))
            web.down("$OPEN_LIBRARY/search.json*")
            assertFails(GrpcStatusCode.UNAVAILABLE) { catalog.search("google") }
        }
    }

    @Test
    fun searchRejectsWrongValues() = withCatalog { catalog ->
        for (query in listOf(" ", "a".repeat(201))) {
            assertFails(GrpcStatusCode.INVALID_ARGUMENT) { catalog.search(query) }
        }
        for (limit in listOf(0, 51)) assertFails(GrpcStatusCode.INVALID_ARGUMENT) { catalog.search("a", limit) }
        assertEquals(emptyList(), catalog.search("?!"))
        assertEquals(0, web.requests.size)
    }

    // Import

    @Test
    fun editionsOfOneWorkShareTheWork() {
        web.addFox()
        web.json("$OPEN_LIBRARY/books/OL47678729M.json", "openlibrary/edition-OL47678729M-no-cover.json")
        withCatalog { catalog ->
            val first = catalog.lookup(FOX_ISBN)
            val second = catalog.import(EditionSource.OPEN_LIBRARY, "OL47678729M")
            assertNotEquals(first.id, second.id)
            assertEquals(first.workId, second.workId)
        }
        assertEquals(1, count("work"))
    }

    @Test
    fun importRejectsWrongKeys() = withCatalog { catalog ->
        val wrong = listOf(
            EditionSource.UNSPECIFIED to "OL1M",
            EditionSource.UNRECOGNIZED(9) to "OL1M",
            EditionSource.MANUAL to UUID.randomUUID().toString(),
            EditionSource.OPEN_LIBRARY to "",
            EditionSource.OPEN_LIBRARY to "OL1W",
            EditionSource.GOOGLE_BOOKS to "a/b",
        )
        for ((source, key) in wrong) assertFails(GrpcStatusCode.INVALID_ARGUMENT) { catalog.import(source, key) }
        assertEquals(0, web.requests.size)
    }

    @Test
    fun importReportsMissingEditionAndFailingSource() = withCatalog { catalog ->
        val sources = listOf(
            Triple(EditionSource.OPEN_LIBRARY, "OL1M", OPEN_LIBRARY),
            Triple(EditionSource.GOOGLE_BOOKS, "abc", GOOGLE_BOOKS),
        )
        for ((source, key, site) in sources) {
            assertFails(GrpcStatusCode.NOT_FOUND) { catalog.import(source, key) }
            web.down("$site*")
            assertFails(GrpcStatusCode.UNAVAILABLE) { catalog.import(source, key) }
        }
    }

    // Manual editions

    /** The text can come from a friend, and another friend can see it. */
    @Test
    fun cleansTheTextsOfAManualEdition() = withCatalog { catalog ->
        val edition = catalog.create { title = "The\u202E  Stranger"; subtitle = "\u200B"; authors = listOf("Al\u2066bert", "\u200E"); publisher = "P\u00AD" }
        assertEquals(listOf("The Stranger", false, listOf("Albert"), "P"), listOf(edition.title, edition.presence.hasSubtitle, edition.authors, edition.publisher))
        val changed = catalog.update(edition.id) { title = "\u202Ex" }
        assertEquals("x", changed.title)
        assertFails(GrpcStatusCode.INVALID_ARGUMENT) { catalog.create { title = "\u200B" } }
    }

    @Test
    fun createsManualEdition() = withCatalog { catalog ->
        val cover = catalog.upload(png)
        val edition = catalog.create {
            title = " My book "
            subtitle = "S"
            authors = listOf("Me", " ")
            publisher = "P"
            publishDate = "2020-05"
            pageCount = 10
            language = "en"
            heightMm = 200
            widthMm = 100
            thicknessMm = 20
            coverKey = cover.key
            isbn13 = "0-14-032872-6"
        }
        assertEquals("My book", edition.title)
        assertEquals(listOf("Me"), edition.authors)
        assertEquals(cover, edition.cover)
        assertEquals(FOX_ISBN to "0140328726", edition.isbn13 to edition.isbn10)
        assertEquals(EditionSource.MANUAL to edition.id, edition.source to edition.sourceKey)
        assertEquals(listOf(edition), catalog.get(edition.id).editions)

        // Each call creates a new edition and a new work. The lookup returns none of them.
        val second = catalog.create { title = "My book"; isbn13 = FOX_ISBN }
        assertNotEquals(edition.id, second.id)
        assertNotEquals(edition.workId, second.workId)
        web.json("$GOOGLE_BOOKS*", "googlebooks/search-none.json")
        assertFails(GrpcStatusCode.NOT_FOUND) { catalog.lookup(FOX_ISBN) }
    }

    /** A copy of a friend's book has the texts that the friend selected. No search and no lookup may return it (P-060). */
    @Test
    fun nobodyFindsAManualEdition() {
        web.json("$GOOGLE_BOOKS*", "googlebooks/search-none.json")
        web.text("$OPEN_LIBRARY/search.json*", """{"docs": []}""")
        withCatalog { catalog ->
            val planted = catalog.create(account = "ann") { title = "Fantastic Mr. Fox"; authors = listOf("Roald Dahl"); isbn13 = FOX_ISBN }
            assertEquals(emptyList(), catalog.search("Fantastic Mr. Fox"))
            assertFails(GrpcStatusCode.NOT_FOUND) { catalog.lookup(FOX_ISBN) }
            assertFails(GrpcStatusCode.INVALID_ARGUMENT) { catalog.import(EditionSource.MANUAL, planted.sourceKey) }
        }
    }

    @Test
    fun blankOptionalTextMeansNotSet() = withCatalog { catalog ->
        val edition = catalog.create {
            title = "T"; subtitle = " "; publisher = ""; publishDate = " "; language = ""; coverKey = " "; isbn13 = ""
        }
        with(edition.presence) {
            assertEquals(
                List(7) { false },
                listOf(hasSubtitle, hasPublisher, hasPublishDate, hasLanguage, hasCover, hasIsbn13, hasIsbn10),
            )
        }
    }

    @Test
    fun rejectsWrongManualEdition() = withCatalog { catalog ->
        val wrong = listOf<ManualEdition.Builder.() -> Unit>(
            { },
            { title = " " },
            { title = "T"; publishDate = "2020-13" },
            { title = "T"; pageCount = 0 },
            { title = "T"; isbn13 = "123" },
            // The values come before the cover.
            { title = " "; coverKey = "x" },
        )
        val edition = catalog.create { title = "T" }
        for (values in wrong) {
            assertFails(GrpcStatusCode.INVALID_ARGUMENT) { catalog.create(values = values) }
            assertFails(GrpcStatusCode.INVALID_ARGUMENT) { catalog.update(edition.id, values = values) }
            assertFails(GrpcStatusCode.INVALID_ARGUMENT) { catalog.update("x", values = values) }
        }
        assertFails(GrpcStatusCode.INVALID_ARGUMENT) { catalog.create(account = "") { title = "T" } }
        for (key in listOf("x", "0".repeat(64), "\u0000", "../../x")) {
            assertFails(GrpcStatusCode.FAILED_PRECONDITION) { catalog.create { title = "T"; coverKey = key } }
            assertFails(GrpcStatusCode.FAILED_PRECONDITION) {
                catalog.update(edition.id) { title = "T"; coverKey = key }
            }
        }
        assertEquals(1, count("edition"))
    }

    @Test
    fun updateReplacesAllValues() = withCatalog { catalog ->
        val cover = catalog.upload(png)
        val edition = catalog.create { title = "Old"; publisher = "P"; coverKey = cover.key; pageCount = 5 }
        val changed = catalog.update(edition.id) { title = "New"; authors = listOf("A") }
        assertEquals(edition.id to edition.workId, changed.id to changed.workId)
        assertEquals("New" to listOf("A"), changed.title to changed.authors)
        assertEquals(
            listOf(false, false, false),
            with(changed.presence) { listOf(hasPublisher, hasCover, hasPageCount) },
        )
        assertEquals(listOf(changed), catalog.get(edition.id).editions)
    }

    @Test
    fun onlyCreatorUpdatesManualEdition() {
        web.addFox()
        withCatalog { catalog ->
            val edition = catalog.create { title = "T" }
            val imported = catalog.lookup(FOX_ISBN)
            for (account in listOf("bob", "")) {
                assertFails(GrpcStatusCode.PERMISSION_DENIED) { catalog.update(edition.id, account) { title = "X" } }
            }
            assertFails(GrpcStatusCode.PERMISSION_DENIED) { catalog.update(imported.id) { title = "X" } }
            for (id in listOf("x", UUID.randomUUID().toString())) {
                assertFails(GrpcStatusCode.NOT_FOUND) { catalog.update(id) { title = "X" } }
            }
            assertEquals(listOf(edition, imported), catalog.get(edition.id, imported.id).editions)
        }
    }

    // Get

    @Test
    fun getsEditionsInTheOrderOfTheRequest() = withCatalog { catalog ->
        val first = catalog.create { title = "1" }
        val second = catalog.create { title = "2" }
        val unknown = UUID.randomUUID().toString()
        val response = catalog.get(second.id, "x", first.id, second.id, unknown, "x")
        assertEquals(listOf(second, first), response.editions)
        assertEquals(listOf("x", unknown), response.missingIds)

        assertEquals(emptyList(), catalog.get().editions)
        val many = List(500) { UUID.randomUUID().toString() }.toTypedArray()
        assertEquals(500, catalog.get(*many).missingIds.size)
        assertFails(GrpcStatusCode.INVALID_ARGUMENT) { catalog.get(*many, "x") }
    }

    // Covers

    @Test
    fun readsUploadedCover() = withCatalog { catalog ->
        // Noise, so that the stored image needs several chunks.
        val random = Random(1)
        val image = stripes(400, Color.WHITE to 500)
        for (x in 0 until 500) for (y in 0 until 400) image.setRGB(x, y, random.nextInt())
        val upload = image.encode("jpeg").withJpegExif(6)

        val cover = catalog.upload(upload, "image/jpeg")
        assertEquals(400 to 500, cover.width to cover.height)
        assertEquals(cover, catalog.upload(upload, "image/jpeg"))

        val parts = catalog.read(cover.key).map { it.part }
        val header = (parts.first() as ReadCoverResponse.Part.Header).value
        val chunks = parts.drop(1).map { (it as ReadCoverResponse.Part.Chunk).value.toByteArray() }
        val content = chunks.reduce(ByteArray::plus)
        assertEquals("image/jpeg" to content.size.toLong(), header.contentType to header.totalBytes)
        assertTrue(chunks.size > 1)
        assertTrue(chunks.all { it.size in 1..65_536 })
        assertEquals(cover.key, HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content)))
        assertFalse("SECRET-PLACE" in String(content, Charsets.ISO_8859_1))

        val files = coverDir.walk().filter { it.isRegularFile() }.toList()
        assertContentEquals(content, files.single().readBytes())
    }

    @Test
    fun rejectsWrongCover() = withCatalog { catalog ->
        val wrong = listOf(
            ByteArray(0) to "image/png",
            png to "image/gif",
            png to "image/jpeg",
            png to "image/png; charset=x",
            "text".encodeToByteArray() to "image/png",
            png.copyOf(2_097_153) to "image/png",
            pngHeader(8_000, 5_001) to "image/png",
        )
        for ((content, type) in wrong) {
            assertFails(GrpcStatusCode.INVALID_ARGUMENT) { catalog.upload(content, type) }
        }
        catalog.upload(png.copyOf(2_097_152))
        assertEquals(1, count("cover"))
    }

    @Test
    fun readReportsMissingCover() = withCatalog { catalog ->
        for (key in listOf("", "x", "../x", "0".repeat(64))) {
            assertFails(GrpcStatusCode.NOT_FOUND) { catalog.read(key) }
        }
        val cover = catalog.upload(png)
        coverDir.walk().single { it.isRegularFile() }.deleteExisting()
        assertFails(GrpcStatusCode.NOT_FOUND) { catalog.read(cover.key) }
        // A new upload repairs the storage.
        assertEquals(cover, catalog.upload(png))
        assertEquals(2, catalog.read(cover.key).size)
    }

    private fun List<ReadCoverResponse>.header() = (first().part as ReadCoverResponse.Part.Header).value

    private fun List<ReadCoverResponse>.content() =
        drop(1).map { (it.part as ReadCoverResponse.Part.Chunk).value.toByteArray() }.reduce(ByteArray::plus)

    private suspend fun CatalogService.read(key: String, coverSize: CoverSize) =
        readCover(ReadCoverRequest { coverKey = key; size = coverSize }).toList()

    @Test
    fun readsEachCoverSize() = withCatalog { catalog ->
        val upload = stripes(1_500, Color.RED to 600, Color.BLUE to 400).encode("jpeg").withJpegExif(1)
        val cover = catalog.upload(upload, "image/jpeg")
        val stored = catalog.read(cover.key)
        assertEquals(1_000 to 1_500, stored.header().width to stored.header().height)

        for ((size, expected) in listOf(CoverSize.SMALL to (171 to 256), CoverSize.MEDIUM to (512 to 768))) {
            val first = catalog.read(cover.key, size)
            val header = first.header()
            val image = ImageIO.read(first.content().inputStream())
            assertEquals(expected, header.width to header.height)
            assertEquals(expected, image.width to image.height)
            assertEquals("image/jpeg" to first.content().size.toLong(), header.contentType to header.totalBytes)
            assertFalse(header.fallback)
            assertTrue(Color(image.getRGB(10, 10)).red > 200)
            assertTrue(Color(image.getRGB(image.width - 10, 10)).blue > 200)
            assertFalse("Exif" in String(first.content(), Charsets.ISO_8859_1))
            assertContentEquals(first.content(), catalog.read(cover.key, size).content())
        }
        for (size in listOf(CoverSize.LARGE, CoverSize.UNSPECIFIED)) {
            assertContentEquals(stored.content(), catalog.read(cover.key, size).content())
        }
        assertEquals(3, coverDir.walk().count { it.isRegularFile() })
        assertFails(GrpcStatusCode.NOT_FOUND) { catalog.read("0".repeat(64), CoverSize.SMALL) }
    }

    @Test
    fun neverMakesCoverLarger() = withCatalog { catalog ->
        val small = catalog.upload(png)
        val limit = catalog.upload(stripes(256, Color.RED to 100).encode("png"))
        for (cover in listOf(small, limit)) for (size in listOf(CoverSize.SMALL, CoverSize.MEDIUM)) {
            val read = catalog.read(cover.key, size)
            assertEquals(cover.width to cover.height, read.header().width to read.header().height)
            assertContentEquals(catalog.read(cover.key).content(), read.content())
            assertFalse(read.header().fallback)
        }
        assertEquals(2, coverDir.walk().count { it.isRegularFile() })
    }

    @Test
    fun returnsStoredCoverWhenTheSmallerOneFails() = withCatalog { catalog ->
        val cover = catalog.upload(stripes(300, Color.RED to 200).encode("png"))
        val file = coverDir.walk().single { it.isRegularFile() }
        val content = file.readBytes()
        file.writeBytes("damaged".encodeToByteArray())
        val fallback = catalog.read(cover.key, CoverSize.SMALL)
        assertEquals("damaged", fallback.content().decodeToString())
        assertEquals(200 to 300, fallback.header().width to fallback.header().height)
        assertTrue(fallback.header().fallback)

        file.writeBytes(content)
        assertFalse(catalog.read(cover.key, CoverSize.SMALL).header().fallback)
    }

    // Batches

    private suspend fun CatalogService.startBatch(account: String, vararg texts: String): IsbnBatch =
        startIsbnBatch(StartIsbnBatchRequest { accountId = account; isbns = texts.toList() }).batch

    private suspend fun CatalogService.batch(id: String, account: String = "ann"): IsbnBatch =
        getIsbnBatch(GetIsbnBatchRequest { batchId = id; accountId = account }).batch

    @Test
    fun batchFindsEditionsAndThenTheirCovers() {
        web.text(OPEN_LIBRARY_BATCH, resource("openlibrary/batch-details.json").decodeToString())
        web.json("$OPEN_LIBRARY/search.json*", "openlibrary/works-search.json")
        web.json("$GOOGLE_BOOKS?q=isbn*", "googlebooks/search-none.json")
        web.bytes(FOX_COVER, png)
        withCatalog { catalog ->
            var batch = catalog.startBatch("ann", "0-14-032872-6", "9780306406157", FOX_ISBN)
            while (batch.state == IsbnBatchState.RUNNING) {
                delay(20.milliseconds)
                batch = catalog.batch(batch.id)
            }
            assertEquals(IsbnBatchState.FINISHED, batch.state)
            assertEquals(
                listOf(FOX_ISBN to IsbnBatchResultState.FOUND, "9780306406157" to IsbnBatchResultState.NOT_FOUND),
                batch.results.map { it.isbn13 to it.state },
            )
            assertEquals(listOf(true, false), batch.results.map { it.presence.hasEdition })
            while (!catalog.batch(batch.id).results.first().edition.presence.hasCover) delay(20.milliseconds)
            assertEquals(1, web.requestsTo(FOX_COVER))
            assertEquals(0, count("cover_download"))
            assertEquals(catalog.batch(batch.id).results.first().edition, catalog.lookup(FOX_ISBN))
        }
    }

    @Test
    fun batchHasErrorsOfContract() = withCatalog { catalog ->
        assertFails(GrpcStatusCode.INVALID_ARGUMENT) { catalog.startBatch("ann") }
        assertFails(GrpcStatusCode.INVALID_ARGUMENT) { catalog.startBatch("", FOX_ISBN) }
        val message = "\"123\": An ISBN has 10 or 13 characters."
        assertFails(GrpcStatusCode.INVALID_ARGUMENT, message) { catalog.startBatch("ann", FOX_ISBN, "123") }
        web.on("$OPEN_LIBRARY*") { awaitCancellation() }
        val batch = catalog.startBatch("ann", FOX_ISBN)
        repeat(3) { catalog.startBatch("ann", FOX_ISBN) }
        assertFails(GrpcStatusCode.RESOURCE_EXHAUSTED) { catalog.startBatch("ann", FOX_ISBN) }
        for ((id, account) in listOf(batch.id to "bob", "x" to "ann", UUID.randomUUID().toString() to "ann")) {
            assertFails(GrpcStatusCode.NOT_FOUND) { catalog.batch(id, account) }
            assertFails(GrpcStatusCode.NOT_FOUND) {
                catalog.cancelIsbnBatch(CancelIsbnBatchRequest { batchId = id; accountId = account })
            }
        }
        val canceled = catalog.cancelIsbnBatch(CancelIsbnBatchRequest { batchId = batch.id; accountId = "ann" }).batch
        assertEquals(IsbnBatchState.CANCELED to IsbnBatchResultState.CANCELED, canceled.state to canceled.results.single().state)
    }
}
