package io.github.mr3zee.artlibrary.catalog.core

import io.github.mr3zee.artlibrary.catalog.source.SourceRejectedException
import io.github.mr3zee.artlibrary.catalog.source.SourceStatusException
import io.github.mr3zee.artlibrary.catalog.storage.CoverDownloadRepository
import io.github.mr3zee.artlibrary.catalog.storage.StoredEdition
import io.github.mr3zee.artlibrary.common.logText
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import org.slf4j.LoggerFactory
import java.io.IOException
import java.util.UUID
import kotlin.time.Duration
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
        val missing = editions.withMissingCover()
        if (missing.isEmpty()) return
        downloads.add(missing)
        wake()
    }

    /** Call it after a transaction that added editions to the queue. */
    fun wake() = loop.wake()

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
            download(stored.edition.id, url)
            downloads.remove(id)
            backoff.reset()
            PAUSE
        } catch (e: Throwable) {
            currentCoroutineContext().ensureActive()
            if (e.isPermanent()) {
                log.warn("A cover isn't usable: {}", e.logText())
                log.debug("The address of this cover is {}", url)
                downloads.remove(id)
                return PAUSE
            }
            val pause = backoff.pauseAfter(e)
            log.warn("A cover isn't available. The next download is in {}: {}", pause, e.logText())
            log.debug("The address of this cover is {}", url)
            downloads.fail(id, MAX_ATTEMPTS)
            pause
        }
    }

    private fun Throwable.isPermanent() = this is SourceRejectedException ||
        this is SourceStatusException && status in 400..499 && status !in TEMPORARY

    private companion object {
        private val log = LoggerFactory.getLogger(CoverQueue::class.java)
        val PAUSE = 2.seconds
        const val MAX_ATTEMPTS = 3

        /** The cover server uses 403 for too many requests. */
        val TEMPORARY = setOf(403, 408, 429)
    }
}

/** Returns the IDs of the editions that have no cover, but have one at the source. */
internal fun Collection<StoredEdition>.withMissingCover(): List<UUID> =
    filter { it.missingCoverUrl != null }.map { UUID.fromString(it.edition.id) }.distinct()
