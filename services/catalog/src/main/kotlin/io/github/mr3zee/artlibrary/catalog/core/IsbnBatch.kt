package io.github.mr3zee.artlibrary.catalog.core

import kotlin.time.Instant

/**
 * A job that finds the editions of many ISBNs.
 *
 * @property results all results, or only those that changed after the cursor in the request
 */
internal data class IsbnBatch(
    val id: String,
    val state: BatchState,
    val results: List<BatchResult>,
    val cursor: String,
    val areCoversSettled: Boolean,
)

internal data class BatchSummary(
    val id: String,
    val state: BatchState,
    val startedAt: Instant,
    val resultCount: Int,
    val pendingCount: Int,
    val areCoversSettled: Boolean,
)

internal enum class BatchState { RUNNING, FINISHED, CANCELED }

/** @property edition only for [BatchResultState.FOUND] */
internal data class BatchResult(val isbn13: String, val state: BatchResultState, val edition: Edition?)

/** The database has the names. */
internal enum class BatchResultState { PENDING, FOUND, NOT_FOUND, UNAVAILABLE, CANCELED }
