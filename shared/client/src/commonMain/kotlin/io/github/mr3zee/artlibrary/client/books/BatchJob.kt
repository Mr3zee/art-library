package io.github.mr3zee.artlibrary.client.books

import io.github.mr3zee.artlibrary.api.books.BookBatch
import io.github.mr3zee.artlibrary.api.books.BookBatchResult
import io.github.mr3zee.artlibrary.api.books.BookBatchState
import kotlin.random.Random

/** What the client knows about one job of the server that finds the editions of many ISBNs. */
internal class BatchJob(val isbns: List<String>) {
    /** The server returns the same job for the same key, so a lost answer to the start starts no second job. */
    val key: String = Random.nextBytes(16).joinToString("") { it.toUByte().toString(16).padStart(2, '0') }
    var id: String? = null
        private set
    var cursor: String? = null
        private set
    var isRunning = true
        private set
    var coversSettled = false
        private set

    /** The last result for each ISBN-13. */
    val results = mutableMapOf<String, BookBatchResult>()

    fun receive(batch: BookBatch) {
        id = batch.id
        cursor = batch.cursor
        isRunning = batch.state == BookBatchState.RUNNING
        coversSettled = batch.coversSettled
        batch.results.associateByTo(results) { it.isbn13 }
    }
}
