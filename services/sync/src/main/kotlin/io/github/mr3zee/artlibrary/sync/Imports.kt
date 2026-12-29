package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.sync.file.FileProblem
import io.github.mr3zee.artlibrary.sync.file.GoodreadsFile
import io.github.mr3zee.artlibrary.sync.file.readGoodreadsFile
import java.security.MessageDigest
import kotlin.time.Clock
import kotlin.uuid.Uuid

sealed interface ImportResult {
    data class Done(val run: ImportRun) : ImportResult

    /** Nothing is stored. */
    data class Refused(val problem: FileProblem) : ImportResult
}

/** The imports of all accounts. */
class Imports(private val store: ImportStore, private val clock: Clock = Clock.System) {
    /** Returns `null` before the first import. */
    suspend fun source(accountId: Uuid, kind: SourceKind): ImportSource? = store.find(accountId, kind)

    /** Reads an export file of Goodreads. The same file again changes nothing. */
    suspend fun importGoodreads(accountId: Uuid, file: ByteArray): ImportResult {
        val startedAt = clock.now()
        val content = when (val read = readGoodreadsFile(file)) {
            is GoodreadsFile.Refused -> return ImportResult.Refused(read.problem)
            is GoodreadsFile.Books -> read
        }
        val books = content.rows.associate { it.bookId to it.toFacts() }
        val hash = MessageDigest.getInstance("SHA-256").digest(file).toHexString()
        val source = store.change(accountId, SourceKind.GOODREADS) { source ->
            val isSameFile = source.hasFile(hash)
            val comparison = source.compare(if (isSameFile) emptyMap() else books)
            val run = ImportRun(
                id = Uuid.random(),
                startedAt = startedAt,
                endedAt = clock.now(),
                fileHash = hash,
                result = if (isSameFile) RunResult.SAME_FILE else RunResult.COMPLETE,
                changes = comparison.changes,
                skipped = content.skipped,
                isEncodingGuess = content.isEncodingGuess,
            )
            source.copy(runs = source.runs + run, entries = comparison.entries)
        }
        return ImportResult.Done(source.runs.last())
    }
}
