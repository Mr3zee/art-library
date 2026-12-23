package io.github.mr3zee.artlibrary.client.memory

import io.github.mr3zee.artlibrary.api.ApiErrorCode
import io.github.mr3zee.artlibrary.api.books.BookBatch
import io.github.mr3zee.artlibrary.api.books.BookBatchResult
import io.github.mr3zee.artlibrary.api.books.BookBatchResultState
import io.github.mr3zee.artlibrary.api.books.BookBatchState
import io.github.mr3zee.artlibrary.domain.Isbn13
import io.github.mr3zee.artlibrary.domain.IsbnParseResult
import io.github.mr3zee.artlibrary.domain.messageFor
import io.github.mr3zee.artlibrary.domain.validateBatchSize
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Instant

/** The jobs for many ISBNs. A job has no coroutine: each call calculates the progress from the time. */
internal class MemoryBatches(private val state: MemoryState, private val delayPerBook: Duration) {
    private class Batch(
        val id: String,
        val accountId: String,
        val startedAt: Instant,
        val results: MutableList<BookBatchResult>,
    ) {
        val pendingAtStart = results.indices.filter { results[it].state == BookBatchResultState.PENDING }
        var isCanceled = false
        val isRunning get() = results.any { it.state == BookBatchResultState.PENDING }
    }

    private val batches = mutableListOf<Batch>()

    fun start(isbns: List<String>): BookBatch {
        val accountId = state.session().account.id
        validateBatchSize(isbns.size).orBadRequest()
        val normalized = isbns.map { text ->
            when (val result = Isbn13.parse(text)) {
                is IsbnParseResult.Valid -> result.isbn.value
                is IsbnParseResult.Invalid -> fail(400, ApiErrorCode.INVALID_ISBN, result.error.messageFor(text))
            }
        }.distinct()
        batches.forEach(::update)

        val results = normalized.map { isbn ->
            val stored = state.sourceEditions.find { it.isbn13 == isbn }?.let { state.editions[it.id] }?.edition
            if (stored == null) BookBatchResult(isbn, BookBatchResultState.PENDING)
            else BookBatchResult(isbn, BookBatchResultState.FOUND, stored)
        }
        val batch = Batch(state.nextId("batch"), accountId, state.clock.now(), results.toMutableList())
        if (batch.isRunning && batches.count { it.accountId == accountId && it.isRunning } >= MAX_RUNNING) {
            fail(429, ApiErrorCode.TOO_MANY_REQUESTS, "Too many lists of ISBNs are in progress. Try again when one of them is ready.")
        }
        batches += batch
        return batch.current()
    }

    fun get(id: String): BookBatch = find(id).current()

    fun cancel(id: String): BookBatch {
        val batch = find(id).also(::update)
        if (batch.isRunning) {
            batch.isCanceled = true
            for ((index, result) in batch.results.withIndex()) {
                if (result.state == BookBatchResultState.PENDING) {
                    batch.results[index] = result.copy(state = BookBatchResultState.CANCELED)
                }
            }
        }
        return batch.current()
    }

    private fun find(id: String): Batch {
        val accountId = state.session().account.id
        batches.removeAll { state.clock.now() >= it.startedAt + LIFETIME }
        return batches.find { it.id == id && it.accountId == accountId } ?: notFound("This list of ISBNs doesn't exist any more.")
    }

    private fun Batch.current(): BookBatch {
        update(this)
        val batchState = when {
            isCanceled -> BookBatchState.CANCELED
            isRunning -> BookBatchState.RUNNING
            else -> BookBatchState.FINISHED
        }
        return BookBatch(id, batchState, results.toList())
    }

    /** Finishes the books whose time is over. */
    private fun update(batch: Batch) {
        for ((number, index) in batch.pendingAtStart.withIndex()) {
            val result = batch.results[index]
            if (result.state != BookBatchResultState.PENDING) continue
            if (state.clock.now() < batch.startedAt + delayPerBook * (number + 1)) return
            val found = state.sourceEditions.find { it.isbn13 == result.isbn13 }?.let(state::store)
            val newState = if (found == null) BookBatchResultState.NOT_FOUND else BookBatchResultState.FOUND
            batch.results[index] = result.copy(state = newState, edition = found)
        }
    }

    private companion object {
        const val MAX_RUNNING = 4
        val LIFETIME = 24.hours
    }
}
