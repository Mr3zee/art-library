package io.github.mr3zee.artlibrary.catalog

import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualRecordRequest
import io.github.mr3zee.artlibrary.catalog.v1.DeleteAccountDataRequest
import io.github.mr3zee.artlibrary.catalog.v1.Film
import io.github.mr3zee.artlibrary.catalog.v1.Game
import io.github.mr3zee.artlibrary.catalog.v1.GameEdition
import io.github.mr3zee.artlibrary.catalog.v1.GamePart
import io.github.mr3zee.artlibrary.catalog.v1.GamePartKind
import io.github.mr3zee.artlibrary.catalog.v1.GetRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListManualRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListOwnPlatformsRequest
import io.github.mr3zee.artlibrary.catalog.v1.ManualEdition
import io.github.mr3zee.artlibrary.catalog.v1.ManualRecord
import io.github.mr3zee.artlibrary.catalog.v1.OwnPlatform
import io.github.mr3zee.artlibrary.catalog.v1.Record
import io.github.mr3zee.artlibrary.catalog.v1.RecordKind
import io.github.mr3zee.artlibrary.catalog.v1.RecordService
import io.github.mr3zee.artlibrary.catalog.v1.SearchRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.Season
import io.github.mr3zee.artlibrary.catalog.v1.Series
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualRecordRequest
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.Refusal
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.common.refusal
import io.github.mr3zee.artlibrary.common.tablesWith
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusCode
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.grpc.status
import kotlinx.rpc.grpc.statusCode
import kotlinx.rpc.withService
import org.junit.jupiter.api.io.TempDir
import java.awt.Color
import java.nio.file.Path
import java.sql.DriverManager
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.seconds

/** The rules of `records.proto`. */
class RecordServiceTest {
    @TempDir
    lateinit var coverDir: Path

    private val database: DatabaseConfig by lazy { TestPostgres.createDatabase("catalog") }

    private class Client(val records: RecordService, val catalog: CatalogService)

    private fun withRecords(maxPerDay: Int = 500, block: suspend Client.() -> Unit) {
        val config = CatalogConfig(GrpcServiceConfig(LOOPBACK, 0, database), coverDir, "TestAgent", null, maxPerDay)
        startCatalog(config, OpenTelemetry.noop(), FakeWeb().engine, 8.seconds, noLimit).use { server ->
            val client = grpcClient("$LOOPBACK:${server.port}", OpenTelemetry.noop())
            try {
                runBlocking { Client(client.withService<RecordService>(), client.withService<CatalogService>()).block() }
            } finally {
                client.shutdownNow()
            }
        }
    }

    private val noFacts = ManualRecord.Details.Film(Film {})

    private fun values(
        text: String, kind: ManualRecord.Details? = noFacts, released: Int? = null, original: String? = null, cover: String? = null,
    ) = ManualRecord {
        title = text
        details = kind
        released?.let { year = it }
        original?.let { originalTitle = it }
        cover?.let { coverKey = it }
    }

    private fun series(numbers: Iterable<Int>) = ManualRecord.Details.Series(Series { seasons = numbers.map { Season { number = it } } })

    private fun edition(key: String, box: String, own: Pair<String, String>? = null) = GameEdition {
        platform = key
        case = box
        own?.let {
            ownPlatform = OwnPlatform {
                name = it.first
                code = it.second
            }
        }
    }

    private fun game(vararg all: GameEdition) = ManualRecord.Details.Game(Game { editions = all.toList() })

    private fun amiga(name: String, code: String) = game(edition("OTHER", "BIG_BOX", name to code))

    private suspend fun Client.create(account: String, values: ManualRecord): Record = records.createManualRecord(CreateManualRecordRequest {
        accountId = account
        record = values
    }).record

    private suspend fun Client.update(account: String, id: String, values: ManualRecord): Record =
        records.updateManualRecord(UpdateManualRecordRequest {
            recordId = id
            accountId = account
            record = values
        }).record

    private suspend fun Client.get(vararg keys: String) = records.getRecords(GetRecordsRequest { ids = keys.toList() })

    private suspend fun Client.search(
        account: String, text: String, of: RecordKind = RecordKind.FILM, released: Int? = null, max: Int = 50,
    ) = records.searchRecords(SearchRecordsRequest {
        accountId = account
        kind = of
        query = text
        released?.let { year = it }
        limit = max
    })

    private suspend fun Client.titles(account: String, text: String, released: Int? = null) =
        search(account, text, released = released).records.map { it.title }

    private suspend fun Client.upload(account: String, color: Color): String = catalog.uploadCover(UploadCoverRequest {
        accountId = account
        content = ByteString(stripes(1000, color to 700).encode("png"))
        contentType = "image/png"
    }).cover.key

    private suspend fun assertFails(code: GrpcStatusCode, call: suspend () -> Unit) {
        assertEquals(code, assertFailsWith<GrpcStatusException> { call() }.status.statusCode)
    }

    private suspend fun assertLimit(refusal: Refusal, call: suspend () -> Unit) {
        val exception = assertFailsWith<GrpcStatusException> { call() }
        assertEquals(GrpcStatusCode.RESOURCE_EXHAUSTED to refusal, exception.status.statusCode to exception.refusal)
    }

    private fun execute(sql: String) = DriverManager.getConnection(database.jdbcUrl, database.user, database.password).use { connection ->
        connection.createStatement().use { it.execute(sql) }
    }

    @Test
    fun filmHasAllItsValues() = withRecords {
        val cover = upload("ann", Color.RED)
        val film = create("ann", ManualRecord {
            title = " The Glass Harbor "
            originalTitle = "Стеклянная гавань"
            originalLanguage = "ru"
            year = 1987
            coverKey = cover
            details = ManualRecord.Details.Film(Film {
                directors = listOf("Ira Vantongeren", " ", "Pell Okonjo")
                runtimeMinutes = 118
            })
        })
        assertEquals(listOf("The Glass Harbor", "Стеклянная гавань", "ru", cover), listOf(film.title, film.originalTitle, film.originalLanguage, film.cover.key))
        val details = (film.details as Record.Details.Film).value
        assertEquals(listOf("Ira Vantongeren", "Pell Okonjo") to 118, details.directors to details.runtimeMinutes)
        assertTrue(film.manual)
        assertEquals(1987, film.year)
        assertEquals(emptyList(), film.externalKeys)
        assertEquals(listOf(film), get(film.id).records)

        // A field without a value deletes the old value.
        val changed = update("ann", film.id, values("Harbor"))
        assertEquals(listOf(changed), get(film.id).records)
        assertFalse(changed.presence.hasCover || changed.presence.hasYear || changed.presence.hasOriginalTitle)
        assertEquals(emptyList(), (changed.details as Record.Details.Film).value.directors)
        assertEquals(listOf("Harbor"), titles("ann", "harbor"))
        assertEquals(emptyList(), titles("ann", "glass"))
    }

    @Test
    fun seriesIsOneRecordWithItsSeasons() = withRecords {
        for (count in listOf(1, 20, 40)) {
            val series = create("ann", values("Series $count", series(count downTo 1)))
            assertEquals((1..count).toList(), (get(series.id).records.single().details as Record.Details.Series).value.seasons.map { it.number })
        }
        val first = create("ann", values("Tide", series(1..1)))
        val seasons = listOf(
            Season { number = 0; name = "Specials" },
            Season { number = 1; episodes = 8; year = 2019 },
            Season { number = 2; episodes = 0 },
        )
        val later = update("ann", first.id, values("Tide", ManualRecord.Details.Series(Series {
            creators = listOf("Mo")
            this.seasons = seasons
        })))
        assertEquals(first.id, later.id)
        assertEquals(seasons, (get(first.id).records.single().details as Record.Details.Series).value.seasons)
        assertFalse((later.details as Record.Details.Series).value.seasons.first().presence.hasEpisodes)
        assertFails(GrpcStatusCode.INVALID_ARGUMENT) { create("ann", values("Tide", series(listOf(1, 1)))) }
    }

    @Test
    fun gameHasPlatformsAndParts() = withRecords {
        val editions = listOf(
            edition("PLAYSTATION_4", "BLU_RAY_CASE"), edition("PLAYSTATION_4", "DIGITAL"), edition("PC", "BIG_BOX"),
            edition("OTHER", "BIG_BOX", "Amiga" to "AMI"), edition("OTHER", "OTHER"),
        )
        val extra = GamePart { name = "Deep Water"; kind = GamePartKind.EXPANSION }
        val game = create("ann", values("Lantern", ManualRecord.Details.Game(Game {
            developers = listOf("Dev")
            publishers = listOf("Pub", "Pub 2")
            this.editions = editions
            parts = listOf(extra)
        })))
        val stored = (get(game.id).records.single().details as Record.Details.Game).value
        assertEquals(editions, stored.editions)
        assertEquals(listOf(extra), stored.parts)
        assertEquals(listOf("Dev") to listOf("Pub", "Pub 2"), stored.developers to stored.publishers)
        for (wrong in listOf(edition("AMIGA", "BIG_BOX"), edition("PC", "BAG"), edition("OTHER", "OTHER", "Clone" to "GB"))) {
            assertFails(GrpcStatusCode.INVALID_ARGUMENT) { create("ann", values("Lantern", game(wrong))) }
        }
    }

    @Test
    fun oneCodeIsOnePlatformOfTheAccount() = withRecords {
        val first = create("ann", values("One", amiga("Amiga", "AMI")))
        create("ann", values("Two", amiga("AMIGA", "ami")))
        assertFails(GrpcStatusCode.ALREADY_EXISTS) { create("ann", values("Three", amiga("Amstrad", "AMI"))) }
        val other = create("ann", values("Three", amiga("Amstrad", "AMS")))
        assertFails(GrpcStatusCode.ALREADY_EXISTS) { update("ann", other.id, values("Three", amiga("Amstrad", "AMI"))) }
        // Another account has its own codes, and learns nothing about the ones of Ann.
        create("bob", values("Four", amiga("Amstrad", "AMI")))
        suspend fun platforms(account: String) =
            records.listOwnPlatforms(ListOwnPlatformsRequest { accountId = account }).platforms.map { it.name to it.code }
        assertEquals(listOf("Amiga" to "AMI", "Amstrad" to "AMS"), platforms("ann"))
        assertEquals(listOf("Amstrad" to "AMI"), platforms("bob"))
        assertEquals(emptyList(), platforms("eve"))
        // The record itself doesn't take its code.
        update("ann", other.id, values("Three", amiga("Amstrad CPC", "AMS")))
        assertEquals("One", get(first.id).records.single().title)
    }

    @Test
    fun checksValues() = withRecords {
        val wrong = listOf(
            values(" "), values("a".repeat(501)), values("A", kind = null), values("A", released = 1869),
            values("A", ManualRecord.Details.Film(Film { directors = List(51) { "a" } })),
            values("A", series(1..151)),
        )
        for (record in wrong) assertFails(GrpcStatusCode.INVALID_ARGUMENT) { create("ann", record) }
        assertFails(GrpcStatusCode.INVALID_ARGUMENT) { create("", values("A")) }
        assertFails(GrpcStatusCode.FAILED_PRECONDITION) { create("ann", values("A", cover = "0".repeat(64))) }
        assertEquals("AB", create("ann", values("A\u202eB")).title)
        assertEquals(1, titles("ann", "ab").size)

        for (query in listOf("", " ", "a".repeat(201))) assertFails(GrpcStatusCode.INVALID_ARGUMENT) { search("ann", query) }
        for (limit in listOf(0, 51)) assertFails(GrpcStatusCode.INVALID_ARGUMENT) { search("ann", "a", max = limit) }
        assertFails(GrpcStatusCode.INVALID_ARGUMENT) { search("ann", "a", released = 1) }
        assertFails(GrpcStatusCode.INVALID_ARGUMENT) { search("ann", "a", RecordKind.UNSPECIFIED) }
        assertFails(GrpcStatusCode.INVALID_ARGUMENT) { search("", "a") }
        assertFails(GrpcStatusCode.INVALID_ARGUMENT) { get(*Array(501) { "$it" }) }
    }

    @Test
    fun getsRecordsInOrder() = withRecords {
        val (a, b) = listOf("A", "B").map { create("ann", values(it)) }
        val unknown = UUID.randomUUID().toString()
        val answer = get(b.id, unknown, a.id, "x", b.id)
        assertEquals(listOf(b, a), answer.records)
        assertEquals(listOf(unknown, "x"), answer.missingIds)
    }

    @Test
    fun onlyTheCreatorChangesARecord() = withRecords {
        val film = create("ann", values("Film"))
        assertFails(GrpcStatusCode.PERMISSION_DENIED) { update("bob", film.id, values("Stolen")) }
        assertFails(GrpcStatusCode.INVALID_ARGUMENT) { update("ann", film.id, values("Film", series(1..1))) }
        for (id in listOf("x", UUID.randomUUID().toString())) assertFails(GrpcStatusCode.NOT_FOUND) { update("ann", id, values("Film")) }
        execute("UPDATE record SET source = 'demo', created_by_account_id = NULL")
        assertFails(GrpcStatusCode.PERMISSION_DENIED) { update("ann", film.id, values("Film 2")) }
        assertEquals("Film", get(film.id).records.single().title)
    }

    @Test
    fun searchIgnoresCaseAccentsAndPunctuation() = withRecords {
        create("ann", values("Amélie: 100%", original = "Ёлка"))
        for (query in listOf("amelie", "AMÉLIE", "ame 100", "100, amel", "елка", "ЁЛК")) assertEquals(1, titles("ann", query).size, query)
        // The characters of a pattern are text.
        for (query in listOf("%", "_", "amelia", "amelie 7")) assertEquals(0, titles("ann", query).size, query)
        assertEquals(emptyList(), search("ann", "amelie", RecordKind.GAME).records)
        assertFalse(search("ann", "amelie").hasSource)
    }

    @Test
    fun searchHasTheBestTitlesFirst() = withRecords {
        for ((title, year) in listOf("Night Harbor" to 1990, "Harbor Lights" to 1991, "The Harbor" to 1992, "Harbor" to 1991)) {
            create("ann", values(title, released = year))
        }
        assertEquals(listOf("The Harbor", "Harbor", "Harbor Lights", "Night Harbor"), titles("ann", "harbor"))
        assertEquals(listOf("Harbor", "Harbor Lights"), titles("ann", "harbor", 1991))
        assertEquals(2, search("ann", "harbor", max = 2).records.size)
    }

    /** A record of another account would tell what somebody else has. */
    @Test
    fun searchHidesManualRecordsOfOthers() = withRecords {
        val own = create("ann", values("Harbor of Ann"))
        create("bob", values("Harbor of Bob"))
        assertEquals(listOf("Harbor of Ann"), titles("ann", "harbor"))
        assertEquals(listOf("Harbor of Bob"), titles("bob", "harbor"))
        assertEquals(emptyList(), titles("eve", "harbor"))
        execute("UPDATE record SET source = 'demo', created_by_account_id = NULL WHERE id = '${own.id}'")
        assertEquals(listOf("Harbor of Ann"), titles("eve", "harbor"))
    }

    @Test
    fun accountHasALimitPerDay() = withRecords(maxPerDay = 3) {
        val film = create("ann", values("0"))
        // Two calls at the same time don't pass the limit together.
        val results = withContext(Dispatchers.IO) { List(8) { async { runCatching { create("ann", values("$it")) } } }.awaitAll() }
        assertEquals(2, results.count { it.isSuccess })
        assertFails(GrpcStatusCode.RESOURCE_EXHAUSTED) { create("ann", values("Late")) }
        update("ann", film.id, values("Changed"))
        create("bob", values("Bob"))
        execute("UPDATE record SET created_at = now() - interval '25 hours' WHERE id = '${film.id}'")
        create("ann", values("Next day"))
    }

    @Test
    fun booksAndFilmsShareTheLimitPerDay() = withRecords(maxPerDay = 3) {
        suspend fun createBook(account: String) = catalog.createManualEdition(CreateManualEditionRequest {
            createdByAccountId = account
            edition = ManualEdition { title = "Book" }
        }).edition
        val book = createBook("ann")
        // Calls at the same time don't pass the limit together.
        val results = withContext(Dispatchers.IO) {
            List(8) { async { runCatching { if (it % 2 == 0) createBook("ann") else create("ann", values("$it")) } } }.awaitAll()
        }
        assertEquals(2, results.count { it.isSuccess })
        assertLimit(Refusal(RefusalReason.RECORDS_OF_THE_DAY, max = 3)) { createBook("ann") }
        assertLimit(Refusal(RefusalReason.RECORDS_OF_THE_DAY, max = 3)) { create("ann", values("Late")) }
        createBook("bob")
        execute("UPDATE edition SET created_at = now() - interval '25 hours' WHERE id = '${book.id}'")
        createBook("ann")
    }

    @Test
    fun deletionOfAnAccountDeletesItsRecords() = withRecords {
        val (own, ofKept, shared) = listOf(Color.RED, Color.BLUE, Color.GREEN).map { upload("ann", it) }
        val book = catalog.createManualEdition(CreateManualEditionRequest {
            createdByAccountId = "ann"
            edition = ManualEdition { title = "Book" }
        }).edition
        val gone = listOf(
            create("ann", values("canary", cover = own)), create("ann", values("canary", series(1..3))),
            create("ann", values("canary", amiga("canary", "CAN"))),
        )
        val kept = create("ann", values("Kept", cover = ofKept))
        val ofBob = create("bob", values("Of Bob", cover = shared))
        val all = catalog.listManualRecords(ListManualRecordsRequest { accountId = "ann" }).recordIds
        assertEquals((gone + kept).map { it.id }.toSet() + book.id, all.toSet())

        repeat(2) {
            catalog.deleteAccountData(DeleteAccountDataRequest {
                accountId = "ann"
                keptRecordIds = listOf(kept.id)
            })
            val ids = (gone + kept + ofBob).map { it.id }
            assertEquals(gone.map { it.id }, get(*ids.toTypedArray()).missingIds)
            assertEquals(listOf(kept, ofBob), get(*ids.toTypedArray()).records)
            assertEquals(emptyList(), database.tablesWith("canary"))
            assertEquals(emptyList(), database.tablesWith(own))
            assertEquals(listOf("deleted_account"), database.tablesWith("ann"))
        }
        for (account in listOf("ann", "bob")) assertFails(GrpcStatusCode.PERMISSION_DENIED) { update(account, kept.id, values("New")) }
        assertFails(GrpcStatusCode.NOT_FOUND) { create("ann", values("Late")) }
        assertEquals(emptyList(), titles("bob", "kept"))
    }
}
