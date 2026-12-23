package io.github.mr3zee.artlibrary.catalog.core

import io.github.mr3zee.artlibrary.catalog.core.CatalogException.Kind
import io.github.mr3zee.artlibrary.catalog.source.BatchNotSupportedException
import io.github.mr3zee.artlibrary.catalog.source.BookSource
import io.github.mr3zee.artlibrary.catalog.source.SourceException
import io.github.mr3zee.artlibrary.catalog.source.SourceStatusException
import io.github.mr3zee.artlibrary.catalog.storage.BatchGroup
import io.github.mr3zee.artlibrary.catalog.storage.EditionRepository
import io.github.mr3zee.artlibrary.catalog.storage.IsbnBatchRepository
import io.github.mr3zee.artlibrary.catalog.storage.StoredBatch
import io.github.mr3zee.artlibrary.catalog.storage.StoredEdition
import io.github.mr3zee.artlibrary.common.logText
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import io.github.mr3zee.artlibrary.domain.messageFor
import io.github.mr3zee.artlibrary.domain.optionalText
import io.github.mr3zee.artlibrary.domain.validateBatchKey
import io.github.mr3zee.artlibrary.domain.validateBatchSize
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.slf4j.LoggerFactory
import java.io.IOException
import java.util.UUID
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.time.TimeSource

/**
 * The jobs that find the editions of many ISBNs. `catalog.proto` has the rules.
 *
 * Each source has its own queue. An ISBN goes to the next source when the source before it has no edition, or failed too
 * often. All state is in the database.
 *
 * @param sources in the order in which a lookup asks them
 */
internal class IsbnBatchService(
    private val editions: EditionRepository,
    private val batches: IsbnBatchRepository,
    private val covers: CoverQueue,
    private val sources: List<BookSource>,
    private val clock: Clock = Clock.System,
    private val timeSource: TimeSource = TimeSource.Monotonic,
) {
    private val queues = sources.mapIndexed { index, source -> SourceQueue(source, sources.getOrNull(index + 1)?.source) }

    /** @param key the same key returns the same job */
    suspend fun start(accountId: String, texts: List<String>, key: String? = null): IsbnBatch {
        checkAccount(accountId)
        val clientKey = optionalText(key)?.let { validateBatchKey(it).orInvalid() }
        validateBatchSize(texts.size).orInvalid()
        val isbns = texts.map { text ->
            when (val result = Isbn13.parse(text)) {
                is IsbnParseResult.Valid -> result.isbn.value
                is IsbnParseResult.Invalid -> invalid(result.error.messageFor(text))
            }
        }.distinct()

        val stored = editions.findAllByIsbn(isbns)
        val now = clock.now()
        val id = batches.create(
            accountId, clientKey, isbns, stored.ids(), stored.values.withMissingCover(), sources.first().source, now,
            expired = now - LIFETIME,
        ) ?: throw CatalogException(
                Kind.BUSY, "Too many lists of ISBNs are in progress. Try again when one of them is ready.",
            )
        covers.wake()
        queues.first().loop.wake()
        return get(id.toString(), accountId)
    }

    /** @param cursor only the results that changed after it, or `null` for all results */
    suspend fun get(id: String, accountId: String, cursor: String? = null): IsbnBatch {
        val uuid = parseUuid(id) ?: noBatch()
        val batch = batches.find(uuid, accountId, after = clock.now() - LIFETIME) ?: noBatch()
        return batch.withEditions(uuid, knownVersion = cursor?.toLongOrNull() ?: 0)
    }

    /** Returns the newest job first. */
    suspend fun list(accountId: String): List<BatchSummary> {
        checkAccount(accountId)
        return batches.list(accountId, after = clock.now() - LIFETIME)
    }

    suspend fun cancel(id: String, accountId: String): IsbnBatch {
        val uuid = parseUuid(id) ?: noBatch()
        batches.cancel(uuid, accountId, after = clock.now() - LIFETIME)
        return get(id, accountId)
    }

    private fun noBatch(): Nothing = notFound("This list of ISBNs doesn't exist any more.")

    private suspend fun StoredBatch.withEditions(id: UUID, knownVersion: Long): IsbnBatch {
        val changed = items.filter { it.version > knownVersion }
        val found = editions.findAll(changed.mapNotNull { it.editionId }.distinct()).associateBy { it.id }
        val results = changed.map { BatchResult(it.isbn13, it.state, found[it.editionId?.toString()]) }
        return IsbnBatch(id.toString(), state, results, cursor = items.maxOf { it.version }.toString(), areCoversSettled)
    }

    /** Works on the queues until the coroutine ends. */
    suspend fun run() = coroutineScope {
        launch { leaveOtherSources() }
        for (queue in queues) launch { queue.loop.run { queue.step() } }
        launch {
            WorkLoop("The removal of old lists of ISBNs").run {
                batches.deleteUntil(clock.now() - LIFETIME)
                CLEANUP_INTERVAL
            }
        }
    }

    /** The configuration can have fewer sources after a restart. */
    private suspend fun leaveOtherSources() = WorkLoop("The change of the sources").run {
        batches.leaveOtherSources(sources.map { it.source })
        null
    }

    /** @param next the source for the ISBNs that [source] doesn't have */
    private inner class SourceQueue(private val source: BookSource, private val next: EditionSource?) {
        val loop = WorkLoop("The queue for ${source.name}")
        private val backoff = Backoff()
        private var lastSuccess = clock.now()

        /** Returns the pause before the next step, or `null` when the queue is empty. */
        suspend fun step(): Duration? {
            val group = batches.next(source.source) { splits -> minOf(source.batchSize, GROUP_SIZES[splits]) } ?: return null
            val isbns = group.isbns
            // Another call can have stored an edition, also this queue before a restart.
            val stored = editions.findAllByIsbn(isbns)
            if (stored.isNotEmpty()) {
                covers.add(stored.values)
                batches.finish(source.source, stored.ids())
                return Duration.ZERO
            }
            return try {
                ask(isbns)
                backoff.reset()
                lastSuccess = clock.now()
                source.batchPause
            } catch (_: BatchNotSupportedException) {
                Duration.ZERO
            } catch (e: Throwable) {
                currentCoroutineContext().ensureActive()
                retryLater(group, e)
            }
        }

        private suspend fun ask(isbns: List<String>) {
            val request = isbns.map { (Isbn13.parse(it) as IsbnParseResult.Valid).isbn }
            val answers = withContext(BackgroundWork() + QueueClock(timeSource)) {
                withActiveTimeoutOrNull(TIME_LIMIT) { source.findAllByIsbn(request) }
            } ?: throw SourceException("No answer in $TIME_LIMIT")

            val found = mutableMapOf<String, StoredEdition>()
            val missing = mutableListOf<String>()
            val unanswered = mutableListOf<String>()
            for ((isbn, answer) in answers) {
                when (answer) {
                    is Answer.Value -> {
                        val edition = answer.value
                        if (edition == null) missing += isbn.value
                        else found[isbn.value] = editions.store(edition.withinLimits())
                    }
                    Answer.Unavailable -> unanswered += isbn.value
                }
            }
            // The jobs change last: after a crash before this line, the next step finds the stored editions.
            covers.add(found.values)
            batches.finish(source.source, found.ids(), missing, unanswered, next)
            wakeNext()
        }

        private suspend fun retryLater(group: BatchGroup, failure: Throwable): Duration {
            val isOutage = failure.isOutage()
            val pause = if (isOutage) backoff.pauseAfter(failure) else backoff.pauseAfter(failure, LONGEST_GROUP_PAUSE)
            if (failure is IOException) {
                log.warn("{} isn't available. The next attempt is in {}: {}", source.name, pause, failure.logText())
            } else {
                log.error("The batch of {} failed. The next attempt is in {}.", source.name, pause, failure)
            }
            // In an outage, smaller groups are only more requests.
            if (!isOutage && group.isbns.size > 1) {
                val splits = GROUP_SIZES.indexOfFirst { it < group.isbns.size }
                batches.split(source.source, group.isbns, splits)
            } else {
                batches.fail(source.source, group.isbns, MAX_ATTEMPTS, next)
            }
            val now = clock.now()
            if (now - lastSuccess >= RETRY_TIME) batches.leaveSource(source.source, oldest = now - RETRY_TIME, next)
            wakeNext()
            return pause
        }

        private fun wakeNext() {
            queues.find { it.source.source == next }?.loop?.wake()
        }
    }

    private companion object {
        private val log = LoggerFactory.getLogger(IsbnBatchService::class.java)
        val LIFETIME = 24.hours
        val CLEANUP_INTERVAL = 1.hours

        /** The jobs that are older give up when a source had no success for this time. */
        val RETRY_TIME = 1.hours

        /** The size of a group for its number of splits. A source can have a smaller limit. */
        val GROUP_SIZES = listOf(50, 10, 1)

        /** When only one group fails, the source works for the others. */
        val LONGEST_GROUP_PAUSE = 1.minutes
        const val MAX_ATTEMPTS = 5

        /** For one batch, without the time that it waits for the requests of the users. */
        val TIME_LIMIT = 60.seconds
    }
}

/** True: the source doesn't work at all. False: one of the books in the request can be the reason. */
private fun Throwable.isOutage(): Boolean = when (this) {
    is SourceStatusException -> status in setOf(403, 429, 502, 503, 504)
    is SourceException -> false
    else -> this is IOException
}

private fun Map<String, StoredEdition>.ids(): Map<String, UUID> = mapValues { UUID.fromString(it.value.edition.id) }
