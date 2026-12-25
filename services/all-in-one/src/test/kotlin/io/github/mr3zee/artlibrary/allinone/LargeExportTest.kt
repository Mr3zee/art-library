package io.github.mr3zee.artlibrary.allinone

import com.sun.management.GarbageCollectionNotificationInfo
import io.github.mr3zee.artlibrary.api.export.ExportRequest
import io.github.mr3zee.artlibrary.client.suite.registerReader
import io.github.mr3zee.artlibrary.domain.Wing
import java.io.OutputStream
import java.lang.management.ManagementFactory
import java.lang.management.MemoryType
import java.nio.file.Files
import java.util.zip.ZipFile
import javax.management.NotificationEmitter
import javax.management.NotificationListener
import javax.management.openmbean.CompositeData
import kotlin.io.path.deleteIfExists
import kotlin.io.path.fileSize
import kotlin.io.path.outputStream
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.time.measureTimedValue
import kotlinx.coroutines.runBlocking

private const val MIB = 1024 * 1024

/** A large library with 500 MB of pictures. The four services and the browser of the test share one heap. */
class LargeExportTest {
    @Test
    fun aLargeExportNeedsLittleMemory() = RealStack().use { stack ->
        runBlocking {
            val owner = stack.client()
            val account = owner.registerReader("ann").id
            for (wing in Wing.entries) owner.wings.openWing(wing)
            stack.fill(account)

            val file = Files.createTempFile("art-library-export", ".zip")
            try {
                val memory = LiveMemory()
                val (peak, duration) = measureTimedValue {
                    file.outputStream().use { output -> memory.peakDuring { owner.export.export(ExportRequest(privateNotes = true)) { output.write(it) } } }
                }
                println("The export has ${file.fileSize() / MIB} MiB: $duration, $peak")
                ZipFile(file.toFile()).use { zip ->
                    assertEquals(PICTURES, zip.entries().asSequence().count { it.name.startsWith("covers/") })
                    // Reads each file completely, so the checksums are correct.
                    for (entry in zip.entries()) zip.getInputStream(entry).use { it.transferTo(OutputStream.nullOutputStream()) }
                    fun rows(name: String) = zip.getInputStream(zip.getEntry("csv/$name.csv")).bufferedReader().useLines { it.count() } - 1
                    assertEquals(listOf(2_000, 2_000, 400, 2_000), listOf("books", "films", "series", "games").map(::rows))
                    assertEquals(6_400, rows("history"))
                }
                assertTrue(peak.grownMib < MAX_GROWTH_MIB, "$peak")
            } finally {
                file.deleteIfExists()
            }
        }
    }

    private fun RealStack.fill(account: String) {
        // The start is different in each file, and the rest can't be compressed.
        val random = Random(1)
        val keys = List(PICTURES) { index -> index.toString(16).padStart(64, '0').reversed() }
        for (key in keys) storeCoverFile(key, random.nextBytes(MIB))
        for (key in keys) {
            changeCatalog(
                "INSERT INTO cover (key, content_type, width, height, dominant_colors) VALUES ('$key', 'image/jpeg', 1200, 1800, '{#102030}'); " +
                    "INSERT INTO cover_upload (account_id, cover_key) VALUES ('$account', '$key')",
            )
        }
        changeCatalog(
            """
            CREATE TEMP TABLE picture AS SELECT cover_key, row_number() OVER (ORDER BY cover_key) AS n FROM cover_upload;
            INSERT INTO work (id, source, source_key, title, authors)
                SELECT ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'MANUAL', 'w' || n, 'Book ' || n, '{Author}' FROM generate_series(1, 2000) n;
            INSERT INTO edition (id, work_id, source, source_key, created_by_account_id, title, authors, page_count, cover_key)
                SELECT id, id, 'MANUAL', id::text, '$account', title, authors, 320, (SELECT cover_key FROM picture WHERE 'Book ' || n = title) FROM work;
            CREATE TEMP TABLE typed AS SELECT * FROM (VALUES ('FILM', 1, 2000), ('SERIES', 2, 400), ('GAME', 3, 2000)) v (kind, digit, size);
            INSERT INTO record (id, created_at, updated_at, kind, source, source_key, created_by_account_id, year, search_text)
                SELECT id, now(), now(), kind, 'MANUAL', id::text, '$account', 1999, 'title'
                FROM (SELECT kind, (digit || '0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid AS id FROM typed, generate_series(1, size) n) r;
            INSERT INTO record_title (record_id, language, title, sort_title) SELECT id, 'und', kind || ' ' || id, 'title' FROM record;
            INSERT INTO season (record_id, number, name, episodes, year) SELECT id, n, 'Season ' || n, 10, 1999 FROM record, generate_series(1, 10) n WHERE kind = 'SERIES';
            """.trimIndent(),
        )
        changeLibrary(
            """
            CREATE TEMP TABLE added AS SELECT kind, wing, n, (digit || '0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid AS record
                FROM (VALUES ('BOOK', 'BOOKS', 0, 2000), ('FILM', 'VIDEO', 1, 2000), ('SERIES', 'VIDEO', 2, 400), ('GAME', 'GAMES', 3, 2000))
                    v (kind, wing, digit, size), generate_series(1, size) n;
            INSERT INTO item (id, account_id, wing, kind, record_id, shelf_id, position, built_in_status, added_at)
                SELECT record, '$account', wing, kind, record::text,
                    (SELECT id FROM shelf WHERE shelf.wing = added.wing AND account_id = '$account' ORDER BY position LIMIT 1),
                    row_number() OVER (PARTITION BY wing ORDER BY record) - 1, 'FINISHED', now()
                FROM added;
            INSERT INTO experience (id, item_id, kind, sequence, date, rating_quarters, review)
                SELECT gen_random_uuid(), id, kind, 0, '2026-01-02', 32, repeat('A good evening. ', 60) FROM item;
            INSERT INTO private_notes (item_id, kind, text) SELECT id, kind, repeat('Only for me. ', 40) FROM item;
            INSERT INTO season_progress (item_id, season, episodes) SELECT id, n, 10 FROM item, generate_series(1, 10) n WHERE kind = 'SERIES';
            """.trimIndent(),
        )
    }

    private companion object {
        const val PICTURES = 500
        const val MAX_GROWTH_MIB = 150
    }
}

/** The part of the heap that is still in use after each collection. The garbage before a collection says nothing about the need for memory. */
private class LiveMemory {
    data class Peak(val beforeMib: Long, val peakMib: Long) {
        val grownMib get() = peakMib - beforeMib
    }

    private val heapPools = ManagementFactory.getMemoryPoolMXBeans().filter { it.type == MemoryType.HEAP }.map { it.name }.toSet()

    @Volatile
    private var peak = 0L

    private val listener = NotificationListener { notification, _ ->
        if (notification.type == GarbageCollectionNotificationInfo.GARBAGE_COLLECTION_NOTIFICATION) {
            val after = GarbageCollectionNotificationInfo.from(notification.userData as CompositeData).gcInfo.memoryUsageAfterGc
            peak = maxOf(peak, after.filterKeys(heapPools::contains).values.sumOf { it.used })
        }
    }

    suspend fun peakDuring(work: suspend () -> Unit): Peak {
        val collectors = ManagementFactory.getGarbageCollectorMXBeans().map { it as NotificationEmitter }
        System.gc()
        val before = ManagementFactory.getMemoryMXBean().heapMemoryUsage.used
        for (collector in collectors) collector.addNotificationListener(listener, null, null)
        try {
            work()
        } finally {
            for (collector in collectors) collector.removeNotificationListener(listener)
        }
        return Peak(before / MIB, peak / MIB)
    }
}
