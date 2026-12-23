package io.github.mr3zee.artlibrary.catalog.core

import io.github.mr3zee.artlibrary.catalog.source.SourceRejectedException
import io.github.mr3zee.artlibrary.catalog.source.SourceStatusException
import io.github.mr3zee.artlibrary.catalog.storage.CoverDownloadRepository
import io.github.mr3zee.artlibrary.catalog.storage.EditionRepository
import io.github.mr3zee.artlibrary.catalog.storage.StoredEdition
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.common.TestPostgres
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import java.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.time.Duration.Companion.minutes

/** The queue in virtual time, with a real database. */
@OptIn(ExperimentalCoroutinesApi::class)
class CoverQueueTest {
    private fun test(
        download: suspend TestScope.(url: String) -> Unit,
        block: suspend TestScope.(CoverQueue, CoverDownloadRepository, List<StoredEdition>) -> Unit,
    ) = runTest {
        ServiceDatabase.open("catalog", TestPostgres.createDatabase("catalog"), StandardTestDispatcher(testScheduler)).use { database ->
            val editions = List(3) { index ->
                val key = "OL${index + 1}"
                val edition = SourceEdition(
                    EditionSource.OPEN_LIBRARY, "${key}M", "${key}W", "T", EditionData("T"), emptySet(), coverUrl = "$index",
                )
                EditionRepository(database).store(edition)
            }
            val downloads = CoverDownloadRepository(database)
            val queue = CoverQueue(downloads) { _, url -> download(url) }
            val work = launch { queue.run() }
            block(queue, downloads, editions)
            work.cancel()
            work.join()
        }
    }

    private val requests = mutableListOf<Pair<String, Long>>()

    @Test
    fun downloadsOneCoverEachTwoSeconds() = test({ requests += it to currentTime }) { queue, downloads, editions ->
        queue.add(editions)
        queue.add(editions)
        delay(1.minutes)
        assertEquals(listOf("0" to 0L, "1" to 2_000L, "2" to 4_000L), requests)
        assertNull(downloads.next())
    }

    @Test
    fun slowsDownAfterFailuresAndGivesUp() = test({
        requests += it to currentTime / 1_000
        when (it) {
            "0" -> throw SourceStatusException(404, null)
            "1" -> throw IOException("Connection refused")
        }
    }) { queue, downloads, editions ->
        queue.add(editions)
        delay(5.minutes)
        assertEquals(listOf("0" to 0L, "1" to 2L, "2" to 12L, "1" to 14L, "1" to 24L), requests)
        assertNull(downloads.next())
    }

    @Test
    fun rejectedCoverIsPermanentAndErrorDoesNotStopTheQueue() = test({
        requests += it to currentTime / 1_000
        when (it) {
            "0" -> throw SourceRejectedException("The answer has more than 1 bytes")
            "1" -> throw OutOfMemoryError("test")
        }
    }) { queue, downloads, editions ->
        queue.add(editions)
        delay(5.minutes)
        assertEquals(listOf("0" to 0L, "1" to 2L, "2" to 12L, "1" to 14L, "1" to 24L), requests)
        assertNull(downloads.next())
    }
}
