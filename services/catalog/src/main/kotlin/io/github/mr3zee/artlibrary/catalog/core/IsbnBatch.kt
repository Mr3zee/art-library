package io.github.mr3zee.artlibrary.catalog.core

/** A job that finds the editions of many ISBNs. */
internal data class IsbnBatch(val id: String, val isCanceled: Boolean, val results: List<BatchResult>) {
    val isRunning: Boolean get() = results.any { it.state == BatchResultState.PENDING }
}

/** @property edition only for [BatchResultState.FOUND] */
internal data class BatchResult(val isbn13: String, val state: BatchResultState, val edition: Edition?)

/** The database has the names. */
internal enum class BatchResultState { PENDING, FOUND, NOT_FOUND, UNAVAILABLE, CANCELED }
