package io.github.mr3zee.artlibrary.catalog.storage

import io.github.mr3zee.artlibrary.catalog.core.BatchResultState
import io.github.mr3zee.artlibrary.catalog.core.EditionSource
import io.github.mr3zee.artlibrary.common.ServiceDatabase
import org.jetbrains.exposed.v1.core.Op
import org.jetbrains.exposed.v1.core.SortOrder
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.greater
import org.jetbrains.exposed.v1.core.greaterEq
import org.jetbrains.exposed.v1.core.inList
import org.jetbrains.exposed.v1.core.inSubQuery
import org.jetbrains.exposed.v1.core.lessEq
import org.jetbrains.exposed.v1.core.notInList
import org.jetbrains.exposed.v1.core.plus
import org.jetbrains.exposed.v1.core.statements.StatementType
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.batchInsert
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import java.util.UUID
import kotlin.time.Instant

internal class StoredBatch(val isCanceled: Boolean, val items: List<StoredBatchItem>)

internal class StoredBatchItem(val isbn13: String, val state: BatchResultState, val editionId: UUID?)

/** ISBNs for one request. @property splits how often a larger group with these ISBNs failed */
internal class BatchGroup(val isbns: List<String>, val splits: Int)

/** The limits for the jobs that have pending items, and the number of jobs that an account keeps. */
internal class BatchLimits(val runningPerAccount: Int = 4, val pendingIsbns: Int = 20_000, val keptPerAccount: Int = 20)

/** The jobs for many ISBNs. A pending item waits in the queue of one source. */
internal class IsbnBatchRepository(private val database: ServiceDatabase, private val limits: BatchLimits = BatchLimits()) {
    /**
     * Stores a job. The ISBNs in [found] have their edition at once. The other ones wait for [source].
     *
     * Returns `null` when a limit is reached.
     */
    suspend fun create(
        accountId: String,
        isbns: List<String>,
        found: Map<String, UUID>,
        source: EditionSource,
        now: Instant,
    ): UUID? = change {
        val pending = isbns.count { it !in found }
        val stored = IsbnBatches.select(IsbnBatches.id).where { IsbnBatches.accountId eq accountId }
            .orderBy(IsbnBatches.createdOrder, SortOrder.DESC).map { it[IsbnBatches.id] }
        val running = IsbnBatchItems.select(IsbnBatchItems.batchId).withDistinct()
            .where { isPending and (IsbnBatchItems.batchId inList stored) }
            .mapTo(mutableSetOf()) { it[IsbnBatchItems.batchId] }
        if (pending > 0) {
            val allPending = IsbnBatchItems.selectAll().where { isPending }.count()
            if (running.size >= limits.runningPerAccount || allPending + pending > limits.pendingIsbns) return@change null
        }
        val old = stored.drop(limits.keptPerAccount - 1).filter { it !in running }
        IsbnBatches.deleteWhere { id inList old }

        val batch = UUID.randomUUID()
        IsbnBatches.insert {
            it[id] = batch
            it[IsbnBatches.accountId] = accountId
            it[createdAt] = now.toSql()
            it[canceled] = false
        }
        IsbnBatchItems.batchInsert(isbns.withIndex(), shouldReturnGeneratedValues = false) { (index, isbn) ->
            val edition = found[isbn]
            this[IsbnBatchItems.batchId] = batch
            this[IsbnBatchItems.position] = index
            this[IsbnBatchItems.isbn13] = isbn
            this[IsbnBatchItems.state] = if (edition == null) BatchResultState.PENDING else BatchResultState.FOUND
            this[IsbnBatchItems.bookSource] = source.name
            this[IsbnBatchItems.attempts] = 0
            this[IsbnBatchItems.splits] = 0
            this[IsbnBatchItems.unanswered] = false
            this[IsbnBatchItems.editionId] = edition
        }
        batch
    }

    /** Finds a job of [accountId] that started after [after]. */
    suspend fun find(id: UUID, accountId: String, after: Instant): StoredBatch? = database.query {
        val batch = select(id, accountId, after) ?: return@query null
        val items = IsbnBatchItems.selectAll().where { IsbnBatchItems.batchId eq id }.orderBy(IsbnBatchItems.position)
            .map { StoredBatchItem(it[IsbnBatchItems.isbn13], it[IsbnBatchItems.state], it[IsbnBatchItems.editionId]) }
        StoredBatch(batch[IsbnBatches.canceled], items)
    }

    /** Cancels the pending items of a job. Does nothing when the job has none, or when [find] doesn't find the job. */
    suspend fun cancel(id: UUID, accountId: String, after: Instant) {
        change {
            select(id, accountId, after) ?: return@change
            val canceledItems = IsbnBatchItems.update({ isPending and (IsbnBatchItems.batchId eq id) }) {
                it[state] = BatchResultState.CANCELED
            }
            if (canceledItems > 0) IsbnBatches.update({ IsbnBatches.id eq id }) { it[canceled] = true }
        }
    }

    private fun select(batch: UUID, account: String, after: Instant) = IsbnBatches.selectAll().where {
        (IsbnBatches.id eq batch) and (IsbnBatches.accountId eq account) and (IsbnBatches.createdAt greater after.toSql())
    }.singleOrNull()

    /**
     * Returns a group of ISBNs that wait for [source], or `null` when none waits. The jobs take turns, because the ISBNs
     * with the same position in their jobs come together. So a small job doesn't wait for the end of a large one. The
     * ISBNs of a group that failed come after all others.
     *
     * @param size returns the largest size of a group for its number of splits
     */
    suspend fun next(source: EditionSource, size: (splits: Int) -> Int): BatchGroup? = database.query {
        val waiting = waitsFor(source)
        val splits = IsbnBatchItems.select(IsbnBatchItems.splits).where { waiting }
            .orderBy(IsbnBatchItems.splits).limit(1).singleOrNull()?.get(IsbnBatchItems.splits) ?: return@query null
        val isbns = IsbnBatchItems.innerJoin(IsbnBatches).select(IsbnBatchItems.isbn13)
            .where { waiting and (IsbnBatchItems.splits eq splits) }
            .orderBy(IsbnBatchItems.attempts to SortOrder.ASC, IsbnBatchItems.position to SortOrder.ASC)
            .orderBy(IsbnBatches.createdOrder)
            .limit(size(splits)).map { it[IsbnBatchItems.isbn13] }.distinct()
        BatchGroup(isbns, splits)
    }

    /**
     * Stores the answers of [source] in all jobs that wait for them.
     *
     * @param missing the source answered and has no edition
     * @param unanswered the source has no usable answer
     * @param next the source that the ISBNs without an edition wait for then, or `null` after the last source
     */
    suspend fun finish(
        source: EditionSource,
        found: Map<String, UUID>,
        missing: List<String> = emptyList(),
        unanswered: List<String> = emptyList(),
        next: EditionSource? = null,
    ) {
        change {
            for ((isbn, edition) in found) {
                IsbnBatchItems.update({ waitsFor(source) and (IsbnBatchItems.isbn13 eq isbn) }) {
                    it[state] = BatchResultState.FOUND
                    it[editionId] = edition
                }
            }
            leaveSource(waitsFor(source) and (IsbnBatchItems.isbn13 inList missing), isAnswered = true, next)
            leaveSource(waitsFor(source) and (IsbnBatchItems.isbn13 inList unanswered), isAnswered = false, next)
        }
    }

    /** Counts a failed attempt for [isbns]. The items with [maxAttempts] don't wait for [source] any more. */
    suspend fun fail(source: EditionSource, isbns: List<String>, maxAttempts: Int, next: EditionSource?) {
        change {
            val failed = waitsFor(source) and (IsbnBatchItems.isbn13 inList isbns)
            IsbnBatchItems.update({ failed }) { it[attempts] = attempts + 1 }
            leaveSource(failed and (IsbnBatchItems.attempts greaterEq maxAttempts), isAnswered = false, next)
        }
    }

    /** Puts [isbns] into smaller groups, because one of them can break the request for all. */
    suspend fun split(source: EditionSource, isbns: List<String>, splits: Int) {
        change {
            IsbnBatchItems.update({ waitsFor(source) and (IsbnBatchItems.isbn13 inList isbns) }) {
                it[IsbnBatchItems.splits] = splits
            }
        }
    }

    /** The items of the jobs from [oldest] or before don't wait for [source] any more. */
    suspend fun leaveSource(source: EditionSource, oldest: Instant, next: EditionSource?) {
        change {
            val oldBatches = IsbnBatches.select(IsbnBatches.id).where { IsbnBatches.createdAt lessEq oldest.toSql() }
            leaveSource(waitsFor(source) and (IsbnBatchItems.batchId inSubQuery oldBatches), isAnswered = false, next)
        }
    }

    /** Ends the items that wait for a source that isn't in [sources] any more. */
    suspend fun leaveOtherSources(sources: List<EditionSource>) {
        change {
            val isOther = isPending and (IsbnBatchItems.bookSource notInList sources.map { it.name })
            leaveSource(isOther, isAnswered = true, next = null)
        }
    }

    private fun leaveSource(items: Op<Boolean>, isAnswered: Boolean, next: EditionSource?) {
        if (next != null) {
            IsbnBatchItems.update({ items }) {
                it[bookSource] = next.name
                it[attempts] = 0
                it[splits] = 0
                if (!isAnswered) it[unanswered] = true
            }
            return
        }
        if (isAnswered) {
            IsbnBatchItems.update({ items and (IsbnBatchItems.unanswered eq false) }) {
                it[state] = BatchResultState.NOT_FOUND
            }
        }
        // After the first update, only items with an earlier failure are left.
        IsbnBatchItems.update({ items }) { it[state] = BatchResultState.UNAVAILABLE }
    }

    /** Deletes the jobs that started at [time] or before. */
    suspend fun deleteUntil(time: Instant) {
        change { IsbnBatches.deleteWhere { createdAt lessEq time.toSql() } }
    }

    private val isPending = IsbnBatchItems.state eq BatchResultState.PENDING

    private fun waitsFor(source: EditionSource) = isPending and (IsbnBatchItems.bookSource eq source.name)

    /** Makes one change at a time. So two changes of the same rows can't block each other, and the limits are exact. */
    private suspend fun <T> change(block: JdbcTransaction.() -> T): T = database.write {
        exec("SELECT pg_advisory_xact_lock($LOCK)", explicitStatementType = StatementType.SELECT)
        block()
    }

    private companion object {
        /** The service has no other advisory lock. */
        const val LOCK = 1
    }
}
