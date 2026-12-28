package io.github.mr3zee.artlibrary.catalog

import io.github.mr3zee.artlibrary.catalog.core.UnusedCovers
import io.github.mr3zee.artlibrary.catalog.storage.CoverFiles
import io.github.mr3zee.artlibrary.catalog.storage.UnusedCoverRepository
import io.github.mr3zee.artlibrary.catalog.v1.CatalogService
import io.github.mr3zee.artlibrary.catalog.v1.CoverSize
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.CreateManualRecordRequest
import io.github.mr3zee.artlibrary.catalog.v1.DeleteAccountDataRequest
import io.github.mr3zee.artlibrary.catalog.v1.Film
import io.github.mr3zee.artlibrary.catalog.v1.ListUploadedCoversRequest
import io.github.mr3zee.artlibrary.catalog.v1.LookupByIsbnRequest
import io.github.mr3zee.artlibrary.catalog.v1.ManualEdition
import io.github.mr3zee.artlibrary.catalog.v1.ManualRecord
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.ReadCoverResponse
import io.github.mr3zee.artlibrary.catalog.v1.RecordService
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualEditionRequest
import io.github.mr3zee.artlibrary.catalog.v1.UpdateManualRecordRequest
import io.github.mr3zee.artlibrary.catalog.v1.UploadCoverRequest
import io.github.mr3zee.artlibrary.catalog.v1.invoke
import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.GrpcServiceConfig
import io.github.mr3zee.artlibrary.common.LOOPBACK
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import io.github.mr3zee.artlibrary.common.grpcClient
import io.github.mr3zee.artlibrary.common.tablesWith
import io.opentelemetry.api.OpenTelemetry
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.io.bytestring.ByteString
import kotlinx.rpc.grpc.GrpcStatusException
import kotlinx.rpc.withService
import org.junit.jupiter.api.io.TempDir
import java.awt.Color
import java.nio.file.Path
import kotlin.io.path.isRegularFile
import kotlin.io.path.name
import kotlin.io.path.walk
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.seconds

/** What holds a picture, and when it goes. */
class UnusedCoversTest {
    @TempDir
    lateinit var coverDir: Path

    private val web = FakeWeb()
    private val database: DatabaseConfig by lazy { TestPostgres.createDatabase("catalog") }

    private inner class Room(val catalog: CatalogService, val records: RecordService, private val unused: UnusedCoverRepository) {
        suspend fun upload(account: String, bytes: ByteArray, type: String = "image/png"): String = catalog.uploadCover(UploadCoverRequest {
            accountId = account
            content = ByteString(bytes)
            contentType = type
        }).cover.key

        suspend fun upload(account: String, color: Color): String = upload(account, image(color))

        suspend fun createBook(account: String, cover: String?): String = catalog.createManualEdition(CreateManualEditionRequest {
            createdByAccountId = account
            edition = book(cover)
        }).edition.id

        suspend fun updateBook(account: String, id: String, cover: String?) {
            catalog.updateManualEdition(UpdateManualEditionRequest {
                editionId = id
                accountId = account
                edition = book(cover)
            })
        }

        suspend fun createFilm(account: String, cover: String?): String = records.createManualRecord(CreateManualRecordRequest {
            accountId = account
            record = film(cover)
        }).record.id

        suspend fun updateFilm(account: String, id: String, cover: String?) {
            records.updateManualRecord(UpdateManualRecordRequest {
                recordId = id
                accountId = account
                record = film(cover)
            })
        }

        /** The bytes of the picture, as a friend gets them. */
        suspend fun read(key: String, of: CoverSize = CoverSize.LARGE): ByteArray = catalog.readCover(ReadCoverRequest {
            coverKey = key
            size = of
        }).toList().mapNotNull { (it.part as? ReadCoverResponse.Part.Chunk)?.value?.toByteArray() }.fold(byteArrayOf(), ByteArray::plus)

        suspend fun uploaded(account: String): List<String> =
            catalog.listUploadedCovers(ListUploadedCoversRequest { accountId = account }).covers.map { it.key }

        /** The sweep of the service at a later time. */
        suspend fun sweepAfter(time: Duration) = UnusedCovers(unused, object : Clock {
            override fun now() = Clock.System.now() + time
        }).sweep()

        /** One sweep sees that a picture is unused, and the one after the day deletes it. */
        suspend fun waitADay() {
            sweepAfter(0.hours)
            sweepAfter(25.hours)
        }

        suspend fun sweepWithoutWait() {
            unused.mark(Clock.System.now() - 48.hours)
            unused.deleteUntil(Clock.System.now())
        }
    }

    private fun image(color: Color) = stripes(1000, color to 700).encode("png")

    private fun book(cover: String?) = ManualEdition {
        title = "Book"
        cover?.let { coverKey = it }
    }

    private fun film(cover: String?) = ManualRecord {
        title = "Film"
        details = ManualRecord.Details.Film(Film {})
        cover?.let { coverKey = it }
    }

    private fun files(): List<String> = coverDir.walk().filter { it.isRegularFile() }.map { it.name }.sorted().toList()

    private fun withRoom(block: suspend Room.() -> Unit) {
        val config = CatalogConfig(GrpcServiceConfig(LOOPBACK, 0, database), coverDir, "TestAgent", null)
        startCatalog(config, OpenTelemetry.noop(), web.engine, 8.seconds, noLimit).use { server ->
            val client = grpcClient("$LOOPBACK:${server.port}", OpenTelemetry.noop())
            try {
                ServiceDatabase.open("catalog", database).use { opened ->
                    val unused = UnusedCoverRepository(opened, CoverFiles.open(coverDir))
                    runBlocking { Room(client.withService<CatalogService>(), client.withService<RecordService>(), unused).block() }
                }
            } finally {
                client.shutdownNow()
            }
        }
    }

    @Test
    fun replacedPictureGoesWithAllItsSizesAfterADay() = withRoom {
        val (ofBook, ofFilm, new) = listOf(Color.RED, Color.BLUE, Color.GREEN).map { upload("ann", it) }
        val book = createBook("ann", ofBook)
        val film = createFilm("ann", ofFilm)
        for (key in listOf(ofBook, ofFilm)) for (size in listOf(CoverSize.SMALL, CoverSize.MEDIUM)) read(key, size)
        assertEquals(7, files().size)
        updateBook("ann", book, new)
        updateFilm("ann", film, new)

        sweepAfter(0.hours)
        sweepAfter(23.hours)
        assertEquals(7, files().size)
        sweepAfter(25.hours)
        assertEquals(listOf(new), files())
        assertEquals(listOf(new), uploaded("ann"))
        for (key in listOf(ofBook, ofFilm)) assertEquals(emptyList(), database.tablesWith(key))
    }

    @Test
    fun removedPictureGoesAfterADay() = withRoom {
        val film = createFilm("ann", upload("ann", Color.RED))
        updateFilm("ann", film, null)
        waitADay()
        assertEquals(emptyList(), files())
    }

    /** The gateway makes a copy with the same two steps: it reads the picture of the owner and uploads it for the friend. */
    @Test
    fun friendsCopyKeepsItsPictureWhenTheOwnerReplacesTheirs() = withRoom {
        val ofOwner = upload("ann", Color.RED)
        val film = createFilm("ann", ofOwner)
        val ofFriend = upload("bob", read(ofOwner), "image/jpeg")
        createFilm("bob", ofFriend)
        val picture = read(ofFriend)

        val new = upload("ann", Color.GREEN)
        updateFilm("ann", film, new)
        waitADay()
        assertEquals(setOf(ofFriend, new), files().toSet())
        assertTrue(picture.contentEquals(read(ofFriend)))
        assertEquals(listOf(ofFriend), uploaded("bob"))
    }

    @Test
    fun sameFileOfTwoAccountsStaysUntilBothReplaceIt() = withRoom {
        val shared = upload("ann", Color.RED)
        assertEquals(shared, upload("bob", Color.RED))
        val ofAnn = createBook("ann", shared)
        val ofBob = createFilm("bob", shared)
        updateBook("ann", ofAnn, null)
        waitADay()
        assertEquals(listOf(shared), files())
        assertEquals(emptyList(), uploaded("ann"))
        assertEquals(listOf(shared), uploaded("bob"))

        updateFilm("bob", ofBob, null)
        waitADay()
        assertEquals(emptyList(), files())
    }

    @Test
    fun pictureOfTwoRecordsStaysWhileOneHasIt() = withRoom {
        val key = upload("ann", Color.RED)
        val book = createBook("ann", key)
        val film = createFilm("ann", key)
        updateBook("ann", book, null)
        waitADay()
        assertEquals(listOf(key), files())
        updateFilm("ann", film, null)
        waitADay()
        assertEquals(emptyList(), files())
    }

    @Test
    fun sameImageFromASourceStays() {
        web.addFox()
        web.bytes(FOX_COVER, image(Color.GREEN))
        withRoom {
            val fox = catalog.lookupByIsbn(LookupByIsbnRequest { isbn = FOX_ISBN }).edition
            assertEquals(fox.cover.key, upload("ann", Color.GREEN))
            waitADay()
            assertEquals(emptyList(), uploaded("ann"))
            assertEquals(listOf(fox.cover.key), files())
        }
    }

    @Test
    fun pictureOfACardThatNobodySavedStaysForADay() = withRoom {
        val key = upload("ann", Color.RED)
        sweepAfter(0.hours)
        sweepAfter(23.hours)
        val saved = createBook("ann", key)
        sweepAfter(25.hours)
        assertEquals(listOf(key), files())

        updateBook("ann", saved, null)
        waitADay()
        assertEquals(emptyList(), files())
    }

    @Test
    fun pictureThatComesAgainGetsANewDay() = withRoom {
        val key = upload("ann", Color.RED)
        sweepAfter(0.hours)
        assertEquals(key, upload("ann", Color.RED))
        sweepAfter(25.hours)
        assertEquals(listOf(key), files())
        sweepAfter(50.hours)
        assertEquals(emptyList(), files())
    }

    /** Each saved record has its file, also when a sweep without a waiting time runs in the middle. */
    @Test
    fun sweepTakesNoFileOfARunningUploadOrSave() = withRoom {
        val saved = withContext(Dispatchers.IO) {
            val sweeps = async { repeat(60) { sweepWithoutWait() } }
            val cards = List(4) { index ->
                async {
                    List(15) { runCatching { upload("ann", Color(index * 60, 90, 90)).also { createBook("ann", it) } } }
                }
            }.awaitAll().flatten()
            sweeps.await()
            cards
        }
        // A save can come after a sweep that took its picture. Then it fails, and the card sends the picture again.
        for (failure in saved.mapNotNull { it.exceptionOrNull() }) assertTrue(failure is GrpcStatusException, "$failure")
        val keys = saved.mapNotNull { it.getOrNull() }.toSet()
        assertTrue(keys.isNotEmpty())
        sweepWithoutWait()
        assertEquals(keys.sorted(), files())
        for (key in keys) assertTrue(read(key).isNotEmpty())
    }

    @Test
    fun deletionOfAnAccountTakesItsReplacedPicturesAtOnce() = withRoom {
        val old = upload("ann", Color.RED)
        val film = createFilm("ann", old)
        updateFilm("ann", film, upload("ann", Color.BLUE))
        catalog.deleteAccountData(DeleteAccountDataRequest { accountId = "ann" })
        assertEquals(emptyList(), files())
        assertEquals(emptyList(), database.tablesWith(old))
        assertFailsWith<GrpcStatusException> { read(old) }
    }
}
