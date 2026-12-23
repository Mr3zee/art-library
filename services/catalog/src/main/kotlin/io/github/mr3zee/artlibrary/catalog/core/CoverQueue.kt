package io.github.mr3zee.artlibrary.catalog.core

import io.github.mr3zee.artlibrary.catalog.source.SourceStatusException
import io.github.mr3zee.artlibrary.catalog.storage.CoverDownloadRepository
import io.github.mr3zee.artlibrary.catalog.storage.StoredEdition
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withTimeoutOrNull
import org.slf4j.LoggerFactory
import java.io.IOException
import java.util.UUID
import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

/**
 * Downloads the covers for the jobs, one after the other with a pause, because Open Library asks clients not to crawl its
 * covers. After a failure that stays, the next lookup or import of the edition tries the download again.
 *
 * @param download downloads and stores the cover of an edition. Throws an [IOException] when the source doesn't answer.
 */
internal class CoverQueue(
    private val downloads: CoverDownloadRepository,
    private val download: suspend (editionId: String, url: String) -> Unit,
) {
    private val loop = WorkLoop("The queue for covers")
    private val backoff = Backoff()

    /** Adds the editions that have no cover, but have one at the source. */
    suspend fun add(editions: Collection<StoredEdition>) {
        val missing = editions.filter { it.missingCoverUrl != null }.map { UUID.fromString(it.edition.id) }
        if (missing.isEmpty()) return
        downloads.add(missing.distinct())
        loop.wake()
    }

    /** Works on the queue until the coroutine ends. */
    suspend fun run() = loop.run { step() }

    /** Returns the pause before the next step, or `null` when the queue is empty. */
    private suspend fun step(): Duration? {
        val stored = downloads.next() ?: return null
        val id = UUID.fromString(stored.edition.id)
        val url = stored.missingCoverUrl
        if (url == null) {
            // A lookup downloaded it.
            downloads.remove(id)
            return Duration.ZERO
        }
        return try {
            withTimeoutOrNull(TIME_LIMIT) { download(stored.edition.id, url) }
                ?: throw IOException("No answer in $TIME_LIMIT")
            downloads.remove(id)
            backoff.reset()
            PAUSE
        } catch (e: Exception) {
            currentCoroutineContext().ensureActive()
            if (e is SourceStatusException && e.status in 400..499 && e.status !in TEMPORARY) {
                log.warn("The cover {} doesn't exist: {}", url, e.message)
                downloads.remove(id)
                return PAUSE
            }
            val pause = backoff.pauseAfter(e)
            log.warn("The cover {} isn't available. The next download is in {}: {}", url, pause, e.withCauses())
            downloads.fail(id, MAX_ATTEMPTS)
            pause
        }
    }

    private companion object {
        private val log = LoggerFactory.getLogger(CoverQueue::class.java)
        val PAUSE = 2.seconds
        const val MAX_ATTEMPTS = 3
        val TIME_LIMIT = 2.minutes

        /** The cover server uses 403 for too many requests. */
        val TEMPORARY = setOf(403, 408, 429)
    }
}
