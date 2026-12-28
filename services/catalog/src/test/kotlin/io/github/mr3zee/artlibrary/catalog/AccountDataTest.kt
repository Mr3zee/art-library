package io.github.mr3zee.artlibrary.catalog

import io.github.mr3zee.artlibrary.catalog.core.AccountData
import io.github.mr3zee.artlibrary.catalog.cover.CoverConverter
import io.github.mr3zee.artlibrary.catalog.cover.CoverVariants
import io.github.mr3zee.artlibrary.catalog.storage.AccountDataRepository
import io.github.mr3zee.artlibrary.catalog.storage.CoverFiles
import io.github.mr3zee.artlibrary.catalog.storage.EditionRepository
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.CoverSize
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.DeleteAccountDataRequest
import io.github.mr3zee.artlibrary.catalog.v1.Edition
import io.github.mr3zee.artlibrary.catalog.v1.GetEditionsRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListManualRecordsRequest
import io.github.mr3zee.artlibrary.catalog.v1.ListUploadedCoversRequest
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnRequest
import io.github.mr3zee.artlibrary.catalog.v1.ManualEdition
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.StartIsbnBatchRequest
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.catalog.v1.presence
import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.Refusal
import io.github.mr3zee.artlibrary.common.RefusalReason
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.common.refusal
import io.github.mr3zee.artlibrary.common.tablesWith
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.toList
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
import kotlin.io.path.fileSize
import kotlin.io.path.isRegularFile
import kotlin.io.path.name
import kotlin.io.path.walk
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Clock
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

/** The rules of `DeleteAccountData` in `catalog.proto`. */
class AccountDataTest {
    @TempDir
    lateinit var coverDir: Path

    private val web = FakeWeb()
    private val database: DatabaseConfig by lazy { TestPostgres.createDatabase("catalog") }

    private fun image(color: Color) = stripes(1000, color to 700).encode("png")

    private fun withCatalog(maxCovers: Int = 500, block: suspend (CatalogService) -> Unit) {
        val config = CatalogConfig(GrpcServiceConfig(LOOPBACK, 0, database), coverDir, "TestAgent", null, maxNewCoversPerDay = maxCovers)
        startCatalog(config, OpenTelemetry.noop(), web.engine, 8.seconds, noLimit).use { server ->
            val client = grpcClient("$LOOPBACK:${server.port}", OpenTelemetry.noop())
            try {
                runBlocking { block(client.withService<CatalogService>()) }
            } finally {
                client.shutdownNow()
            }
        }
    }

    private suspend fun CatalogService.upload(account: String, bytes: ByteArray): String = uploadCover(UploadCoverRequest {
        accountId = account
        content = ByteString(bytes)
        contentType = "image/png"
    }).cover.key

    private suspend fun CatalogService.uploaded(account: String) = listUploadedCovers(ListUploadedCoversRequest { accountId = account }).covers

    private suspend fun CatalogService.create(account: String, text: String, cover: String? = null): Edition =
        createManualEdition(CreateManualEditionRequest {
            createdByAccountId = account
            edition = ManualEdition {
                title = text
                cover?.let { coverKey = it }
            }
        }).edition

    private suspend fun CatalogService.update(account: String, id: String) = updateManualEdition(UpdateManualEditionRequest {
        editionId = id
        accountId = account
        edition = ManualEdition { title = "New" }
    })

    private suspend fun CatalogService.startBatch(account: String) = startIsbnBatch(StartIsbnBatchRequest {
        accountId = account
        isbns = listOf(FOX_ISBN)
    })

    private suspend fun CatalogService.delete(account: String, vararg kept: String) {
        deleteAccountData(DeleteAccountDataRequest {
            accountId = account
            keptRecordIds = kept.toList()
        })
    }

    private suspend fun CatalogService.manual(account: String) =
        listManualRecords(ListManualRecordsRequest { accountId = account }).recordIds

    private suspend fun CatalogService.get(vararg keys: String) = getEditions(GetEditionsRequest { ids = keys.toList() })

    private suspend fun CatalogService.readAllSizes(key: String) {
        for (value in listOf(CoverSize.SMALL, CoverSize.MEDIUM, CoverSize.LARGE)) {
            readCover(ReadCoverRequest {
                coverKey = key
                size = value
            }).toList()
        }
    }

    private fun files(): List<String> = coverDir.walk().filter { it.isRegularFile() }.map { it.name }.toList()

    private fun covers(): List<String> = files().map { it.substringBefore('-') }.distinct().sorted()

    private fun execute(sql: String) {
        DriverManager.getConnection(database.jdbcUrl, database.user, database.password).use { connection ->
            connection.createStatement().use { it.execute(sql) }
        }
    }

    private suspend fun assertFails(code: GrpcStatusCode, call: suspend () -> Unit) {
        assertEquals(code, assertFailsWith<GrpcStatusException> { call() }.status.statusCode)
    }

    private suspend fun assertLimit(refusal: Refusal, call: suspend () -> Unit) {
        val exception = assertFailsWith<GrpcStatusException> { call() }
        assertEquals(GrpcStatusCode.RESOURCE_EXHAUSTED to refusal, exception.status.statusCode to exception.refusal)
    }

    @Test
    fun accountHasALimitOfNewCoversPerDay() = withCatalog(maxCovers = 3) { catalog ->
        val first = catalog.upload("ann", image(Color.RED))
        // Calls at the same time don't pass the limit together.
        val colors = listOf(Color.BLUE, Color.CYAN, Color.PINK, Color.BLACK, Color.ORANGE)
        val results = withContext(Dispatchers.IO) { colors.map { async { runCatching { catalog.upload("ann", image(it)) } } }.awaitAll() }
        assertEquals(2, results.count { it.isSuccess })
        assertLimit(Refusal(RefusalReason.COVERS_OF_THE_DAY, max = 3)) { catalog.upload("ann", image(Color.GREEN)) }
        assertEquals(3, files().size, "A rejected cover leaves no file.")

        assertEquals(first, catalog.upload("ann", image(Color.RED)), "The same cover again needs no place.")
        catalog.upload("bob", image(Color.GREEN))
        execute("UPDATE cover_upload SET uploaded_at = now() - interval '25 hours' WHERE cover_key = '$first'")
        catalog.upload("ann", image(Color.GREEN))
        assertLimit(Refusal(RefusalReason.COVERS_OF_THE_DAY, max = 3)) { catalog.upload("ann", image(Color.MAGENTA)) }
    }

    @Test
    fun deletesOnlyWhatNobodyElseHas() {
        web.addFox()
        web.bytes(FOX_COVER, image(Color.GREEN))
        withCatalog { catalog ->
            val fox = catalog.lookupByIsbn(LookupByIsbnRequest { isbn = FOX_ISBN }).edition
            val own = catalog.upload("ann", image(Color.RED))
            val unused = catalog.upload("ann", image(Color.BLUE))
            val alsoOfBob = catalog.upload("ann", image(Color.CYAN)).also { assertEquals(it, catalog.upload("bob", image(Color.CYAN))) }
            val inUseByBob = catalog.upload("ann", image(Color.PINK))
            val ofKept = catalog.upload("ann", image(Color.BLACK))
            // The same image as the one from the source.
            assertEquals(fox.cover.key, catalog.upload("ann", image(Color.GREEN)))
            val book = catalog.create("ann", "canary title", own)
            val kept = catalog.create("ann", "Kept", ofKept)
            val ofBob = catalog.create("bob", "Of Bob", inUseByBob)
            catalog.startBatch("ann")
            for (key in listOf(own, unused, ofKept)) catalog.readAllSizes(key)
            assertEquals(3, files().count { it.startsWith(own) })
            assertEquals(setOf(book.id, kept.id), catalog.manual("ann").toSet())

            repeat(2) {
                catalog.delete("ann", kept.id)
                assertEquals(listOf(book.id), catalog.get(book.id, kept.id, ofBob.id, fox.id).missingIds)
                assertEquals(listOf(kept, ofBob, fox), catalog.get(kept.id, ofBob.id, fox.id).editions)
                assertEquals(listOf(alsoOfBob, inUseByBob, ofKept, fox.cover.key).sorted(), covers())
                assertEquals(3, files().count { it.startsWith(ofKept) })
                assertEquals(emptyList(), database.tablesWith("canary title"))
                assertEquals(emptyList(), database.tablesWith(own))
                assertEquals(emptyList(), database.tablesWith(unused))
                assertEquals(listOf("deleted_account"), database.tablesWith("ann"))
            }
            assertFails(GrpcStatusCode.PERMISSION_DENIED) { catalog.update("bob", kept.id) }
            // The last account that has the image goes too.
            catalog.delete("bob")
            assertEquals(listOf(ofKept, fox.cover.key).sorted(), covers())
            assertFails(GrpcStatusCode.INVALID_ARGUMENT) { catalog.delete("") }
            assertFails(GrpcStatusCode.INVALID_ARGUMENT) { catalog.manual("") }
        }
    }

    /** The export of an account has exactly these covers. */
    @Test
    fun listsOnlyTheCoversThatTheAccountUploaded() {
        web.addFox()
        web.bytes(FOX_COVER, image(Color.GREEN))
        withCatalog { catalog ->
            catalog.lookupByIsbn(LookupByIsbnRequest { isbn = FOX_ISBN })
            val own = catalog.upload("ann", image(Color.RED))
            catalog.upload("bob", image(Color.PINK))
            assertEquals(listOf(own), catalog.uploaded("ann").map { it.key })
            assertEquals(coverDir.walk().single { it.name == own }.fileSize(), catalog.uploaded("ann").single().bytes)

            // The same image again is the same cover.
            catalog.upload("ann", image(Color.RED))
            assertEquals(listOf(own), catalog.uploaded("ann").map { it.key })
            val second = catalog.upload("ann", image(Color.BLUE))
            assertEquals(listOf(own, second).sorted(), catalog.uploaded("ann").map { it.key })
            assertEquals(emptyList(), catalog.uploaded("nobody"))
            assertFails(GrpcStatusCode.INVALID_ARGUMENT) { catalog.uploaded("") }
        }
    }

    @Test
    fun deletedAccountStoresNothing() = withCatalog { catalog ->
        val kept = catalog.create("ann", "Kept")
        catalog.delete("ann", kept.id)
        assertFails(GrpcStatusCode.NOT_FOUND) { catalog.upload("ann", image(Color.RED)) }
        assertFails(GrpcStatusCode.NOT_FOUND) { catalog.create("ann", "Late") }
        assertFails(GrpcStatusCode.NOT_FOUND) { catalog.startBatch("ann") }
        assertFails(GrpcStatusCode.PERMISSION_DENIED) { catalog.update("ann", kept.id) }
        assertEquals(emptyList(), files())
        catalog.create("bob", "In time")
    }

    /** Each call ends before the deletion, and goes with it, or it fails. */
    @Test
    fun callsDuringTheDeletionLeaveNothing() = withCatalog { catalog ->
        repeat(5) { round ->
            val account = "account-$round"
            withContext(Dispatchers.IO) {
                List(12) { index ->
                    async {
                        when {
                            index == 6 -> catalog.delete(account)
                            index % 3 == 0 -> runCatching { catalog.upload(account, image(Color(index * 9, round * 40, 90))) }
                            index % 3 == 1 -> runCatching { catalog.create(account, "Book") }
                            else -> runCatching { catalog.startBatch(account) }
                        }
                    }
                }.awaitAll()
            }
            assertEquals(listOf("deleted_account"), database.tablesWith(account))
            assertEquals(emptyList(), files())
        }
    }

    @Test
    fun deletionCompletesAfterACrash() = withCatalog { catalog ->
        val keys = listOf(Color.RED, Color.BLUE, Color.GREEN).map { catalog.upload("ann", image(it)) }
        catalog.create("ann", "Book", keys.first())
        execute(
            """
            CREATE FUNCTION crash() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''crash''; END';
            CREATE TRIGGER crash BEFORE DELETE ON cover FOR EACH ROW WHEN (OLD.key = '${keys.last()}') EXECUTE FUNCTION crash();
            """,
        )
        assertFailsWith<GrpcStatusException> { catalog.delete("ann") }
        assertEquals(emptyList(), catalog.manual("ann"))
        assertTrue(database.tablesWith(keys.last()).isNotEmpty())
        execute("DROP TRIGGER crash ON cover")
        catalog.delete("ann")
        assertEquals(emptyList(), files())
        for (key in keys) assertEquals(emptyList(), database.tablesWith(key))
    }

    /** A cover can go between the download and the change of the edition. */
    @Test
    fun coverThatIsGoneIsNotSet() = withCatalog { catalog ->
        val edition = catalog.create("ann", "Book")
        val missing = "0".repeat(64)
        ServiceDatabase.open("catalog", database).use { opened ->
            EditionRepository(opened).setCover(edition.id, missing)
        }
        assertTrue(!catalog.get(edition.id).editions.single().presence.hasCover)
        assertFails(GrpcStatusCode.FAILED_PRECONDITION) { catalog.create("ann", "Book", missing) }
    }

    @Test
    fun smallerCoverOfADeletedCoverDoesNotStay() = runBlocking {
        val files = CoverFiles.open(coverDir)
        val scope = CoroutineScope(Dispatchers.Default)
        files.write("key", byteArrayOf(1))
        val variants = CoverVariants(files, CoverConverter(scope), scope) { content, _ -> content.also { files.deleteNow("key") } }
        assertNull(variants.open("key", 256))
        assertEquals(emptyList(), files())
        scope.cancel()
    }

    @Test
    fun forgetsADeletedAccountAfterADay() = runBlocking {
        ServiceDatabase.open("catalog", database).use { opened ->
            val repository = AccountDataRepository(opened, CoverFiles.open(coverDir))
            val now = Clock.System.now()
            repository.deleteRecords("ann", emptySet(), now - 25.hours)
            repository.deleteRecords("bob", emptySet(), now - 23.hours)
            val job = async { AccountData(repository).cleanUp() }
            while (database.tablesWith("ann").isNotEmpty()) delay(20.milliseconds)
            assertEquals(listOf("deleted_account"), database.tablesWith("bob"))
            job.cancel()
        }
    }
}
