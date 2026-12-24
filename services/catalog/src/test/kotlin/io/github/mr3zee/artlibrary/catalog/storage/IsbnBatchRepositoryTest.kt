package io.github.mr3zee.artlibrary.catalog.storage

import io.github.mr3zee.artlibrary.catalog.core.EditionData
import io.github.mr3zee.artlibrary.catalog.core.EditionSource
import io.github.mr3zee.artlibrary.catalog.core.SourceEdition
import io.github.mr3zee.artlibrary.common.DatabaseConfig
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import java.sql.Connection
import java.sql.DriverManager
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Instant

class IsbnBatchRepositoryTest {
    private val config: DatabaseConfig by lazy { TestPostgres.createDatabase("catalog") }
    private val now = Instant.parse("2026-12-22T10:00:00Z")

    private inline fun <T> connect(use: (Connection) -> T): T =
        DriverManager.getConnection(config.jdbcUrl, config.user, config.password).use(use)

    private fun Connection.count(query: String): Int =
        createStatement().executeQuery("SELECT count(*) FROM $query").use { it.next(); it.getInt(1) }

    private suspend fun ServiceDatabase.addEdition(): UUID {
        val edition = SourceEdition(
            EditionSource.OPEN_LIBRARY, "OL1M", "OL1W", "T", EditionData("T"), setOf("1"), coverUrl = "https://example.org/cover",
        )
        return UUID.fromString(EditionRepository(this).store(edition).edition.id)
    }

    private suspend fun IsbnBatchRepository.create(isbn: String, key: String? = null, edition: UUID? = null): UUID? = create(
        accountId = "ann",
        key = key,
        isbns = listOf(isbn),
        found = if (edition == null) emptyMap() else mapOf(isbn to edition),
        missingCovers = listOfNotNull(edition),
        source = EditionSource.OPEN_LIBRARY,
        now = now,
        expired = now - 24.hours,
    )

    @Test
    fun jobIsNotSettledWhenACoverEntersTheQueueDuringTheRead() = runBlocking {
        ServiceDatabase.open("catalog", config).use { database ->
            val batches = IsbnBatchRepository(database)
            val edition = database.addEdition()
            val id = assertNotNull(batches.create("1"))
            connect { other ->
                other.autoCommit = false
                other.createStatement().execute("LOCK TABLE isbn_batch IN ACCESS EXCLUSIVE MODE")
                val read = async(Dispatchers.IO) { batches.find(id, "ann", after = now - 1.hours) }
                withTimeout(1.minutes) {
                    while (connect { it.count("pg_locks WHERE NOT granted AND relation = 'isbn_batch'::regclass") } == 0) {
                        delay(10.milliseconds)
                    }
                }
                other.createStatement().execute("INSERT INTO cover_download (edition_id) VALUES ('$edition')")
                other.createStatement().execute("UPDATE isbn_batch_item SET state = 'FOUND', edition_id = '$edition'")
                other.commit()
                assertFalse(assertNotNull(read.await()).areCoversSettled)
            }
        }
    }

    @Test
    fun onlyNewJobQueuesCovers() = runBlocking {
        ServiceDatabase.open("catalog", config).use { database ->
            val batches = IsbnBatchRepository(database, BatchLimits(runningPerAccount = 1))
            val edition = database.addEdition()
            fun waiting() = connect { it.count("cover_download") }

            val running = batches.create("2", key = "k")
            assertEquals(running, batches.create("1", key = "k", edition = edition))
            assertEquals(0, waiting())
            // One ISBN is stored and has no cover, and the other one needs a second running job.
            val rejected = batches.create(
                "ann", key = null, listOf("1", "3"), mapOf("1" to edition), listOf(edition), EditionSource.OPEN_LIBRARY, now,
                expired = now - 24.hours,
            )
            assertNull(rejected)
            assertEquals(0, waiting())

            assertNotNull(batches.create("1", edition = edition))
            assertEquals(1, waiting())
        }
    }
}
