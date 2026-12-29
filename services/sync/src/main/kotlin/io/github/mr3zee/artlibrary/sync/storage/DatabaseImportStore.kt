package io.github.mr3zee.artlibrary.sync.storage

import io.github.mr3zee.artlibrary.common.ServiceDatabase
import io.github.mr3zee.artlibrary.sync.ImportEntry
import io.github.mr3zee.artlibrary.sync.ImportRun
import io.github.mr3zee.artlibrary.sync.ImportSource
import io.github.mr3zee.artlibrary.sync.ImportStore
import io.github.mr3zee.artlibrary.sync.Load
import io.github.mr3zee.artlibrary.sync.SourceKind
import io.github.mr3zee.artlibrary.sync.file.SkippedRow
import kotlin.time.Instant
import kotlin.uuid.Uuid
import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.core.and
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.core.lessEq
import org.jetbrains.exposed.v1.jdbc.JdbcTransaction
import org.jetbrains.exposed.v1.jdbc.Query
import org.jetbrains.exposed.v1.jdbc.batchInsert
import org.jetbrains.exposed.v1.jdbc.batchUpsert
import org.jetbrains.exposed.v1.jdbc.deleteWhere
import org.jetbrains.exposed.v1.jdbc.insertIgnore
import org.jetbrains.exposed.v1.jdbc.select
import org.jetbrains.exposed.v1.jdbc.selectAll

/** Keeps the sources in the database of the `sync` service. */
class DatabaseImportStore(private val database: ServiceDatabase) : ImportStore {
    override suspend fun find(accountId: Uuid, kind: SourceKind): ImportSource? = database.query {
        sourceRow(accountId, kind).firstOrNull()?.let { readSource(it) }
    }

    override suspend fun change(accountId: Uuid, kind: SourceKind, block: (ImportSource) -> ImportSource): ImportSource = database.write {
        requireAccount(accountId)
        // A failure of the block rolls this row back too.
        SourceTable.insertIgnore {
            it[id] = Uuid.random()
            it[SourceTable.accountId] = accountId
            it[SourceTable.kind] = kind
        }
        // The lock of the row lets a second change wait, and then the second one reads the result of this one.
        val before = readSource(sourceRow(accountId, kind).forUpdate().single())
        block(before).also { storeChanges(before, it) }
    }

    override suspend fun deleteAccount(accountId: Uuid, now: Instant) {
        database.write {
            lockAccount(accountId)
            DeletedAccountTable.insertIgnore {
                it[DeletedAccountTable.accountId] = accountId
                it[deletedAt] = now.toSql()
            }
            // The rows of the other tables go with the source.
            SourceTable.deleteWhere { SourceTable.accountId eq accountId }
        }
    }

    override suspend fun forgetDeletedUntil(time: Instant) {
        database.write { DeletedAccountTable.deleteWhere { deletedAt lessEq time.toSql() } }
    }

    private fun sourceRow(accountId: Uuid, kind: SourceKind): Query =
        SourceTable.selectAll().where { (SourceTable.accountId eq accountId) and (SourceTable.kind eq kind) }

    private fun JdbcTransaction.readSource(row: ResultRow): ImportSource {
        val id = row[SourceTable.id]
        val entries = readEntries(id)
        return ImportSource(id, row[SourceTable.kind], readRuns(id), entries.associateByTo(LinkedHashMap()) { it.sourceId })
    }

    private fun readEntries(sourceId: Uuid): List<ImportEntry> {
        val facts = readFacts(sourceId)
        return EntryTable.selectAll().where { EntryTable.sourceId eq sourceId }.orderBy(EntryTable.sequence).map { row ->
            val id = row[EntryTable.id]
            ImportEntry(
                id = id,
                sourceId = row[EntryTable.sourceKey],
                facts = facts.getValue(FactsKey(id, isNew = false)),
                newFacts = facts[FactsKey(id, isNew = true)],
                state = row[EntryTable.state],
                load = row[EntryTable.loadKey]?.let { Load(it, row[EntryTable.deliveryId], row[EntryTable.lineId]) },
            )
        }
    }

    private fun readRuns(sourceId: Uuid): List<ImportRun> {
        val changes = (RunEntryTable innerJoin EntryTable).select(RunEntryTable.runId, EntryTable.sourceKey, RunEntryTable.change)
            .where { EntryTable.sourceId eq sourceId }.orderBy(RunEntryTable.position)
            .groupBy({ it[RunEntryTable.runId] }, { it[EntryTable.sourceKey] to it[RunEntryTable.change] })
        val skipped = (RunSkippedRowTable innerJoin RunTable).select(RunSkippedRowTable.columns)
            .where { RunTable.sourceId eq sourceId }.orderBy(RunSkippedRowTable.position)
            .groupBy({ it[RunSkippedRowTable.runId] }, { SkippedRow(it[RunSkippedRowTable.rowNumber], it[RunSkippedRowTable.problem]) })
        return RunTable.selectAll().where { RunTable.sourceId eq sourceId }.orderBy(RunTable.sequence).map { row ->
            val id = row[RunTable.id]
            ImportRun(
                id = id,
                startedAt = row[RunTable.startedAt].toKotlin(),
                endedAt = row[RunTable.endedAt].toKotlin(),
                fileHash = row[RunTable.fileHash],
                result = row[RunTable.result],
                changes = changes[id].orEmpty().toMap(),
                skipped = skipped[id].orEmpty(),
                isEncodingGuess = row[RunTable.isEncodingGuess],
            )
        }
    }

    /** Writes only the differences. An import never removes a run or an entry. */
    private fun storeChanges(before: ImportSource, after: ImportSource) {
        check(after.id == before.id && after.kind == before.kind) { "A change can't replace the source." }
        check(after.runs.take(before.runs.size).map { it.id } == before.runs.map { it.id }) { "A change can't remove a run." }
        check(after.entries.keys.take(before.entries.size) == before.entries.keys.toList()) { "A change can't remove an entry." }

        val changed = after.entries.values.withIndex().filter { (_, entry) -> before.entries[entry.sourceId] != entry }
        EntryTable.batchUpsert(changed, shouldReturnGeneratedValues = false) { (index, entry) ->
            this[EntryTable.id] = entry.id
            this[EntryTable.sourceId] = after.id
            this[EntryTable.sourceKey] = entry.sourceId
            this[EntryTable.sequence] = index
            this[EntryTable.state] = entry.state
            this[EntryTable.loadKey] = entry.load?.key
            this[EntryTable.deliveryId] = entry.load?.deliveryId
            this[EntryTable.lineId] = entry.load?.lineId
        }
        storeFacts(changed.map { it.value }.filter { entry -> before.entries[entry.sourceId].let { it?.facts != entry.facts || it.newFacts != entry.newFacts } })
        // The rows of a run need the rows of its entries.
        storeRuns(after, first = before.runs.size)
    }

    private fun storeRuns(source: ImportSource, first: Int) {
        val runs = source.runs.withIndex().drop(first)
        RunTable.batchInsert(runs, shouldReturnGeneratedValues = false) { (index, run) ->
            this[RunTable.id] = run.id
            this[RunTable.sourceId] = source.id
            this[RunTable.sequence] = index
            this[RunTable.startedAt] = run.startedAt.toSql()
            this[RunTable.endedAt] = run.endedAt.toSql()
            this[RunTable.fileHash] = run.fileHash
            this[RunTable.result] = run.result
            this[RunTable.isEncodingGuess] = run.isEncodingGuess
        }
        for ((_, run) in runs) {
            RunEntryTable.batchInsert(run.changes.entries.withIndex(), shouldReturnGeneratedValues = false) { (index, change) ->
                this[RunEntryTable.runId] = run.id
                this[RunEntryTable.entryId] = source.entries.getValue(change.key).id
                this[RunEntryTable.position] = index
                this[RunEntryTable.change] = change.value
            }
            RunSkippedRowTable.batchInsert(run.skipped.withIndex(), shouldReturnGeneratedValues = false) { (index, row) ->
                this[RunSkippedRowTable.runId] = run.id
                this[RunSkippedRowTable.position] = index
                this[RunSkippedRowTable.rowNumber] = row.number
                this[RunSkippedRowTable.problem] = row.problem
            }
        }
    }
}
