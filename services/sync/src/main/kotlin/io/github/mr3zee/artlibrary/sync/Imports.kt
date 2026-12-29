package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.sync.file.FileLimits
import io.github.mr3zee.artlibrary.sync.file.FileProblem
import io.github.mr3zee.artlibrary.sync.file.GoodreadsFile
import io.github.mr3zee.artlibrary.sync.file.readGoodreadsFile
import java.security.MessageDigest
import java.time.temporal.ChronoUnit
import kotlin.time.Clock
import kotlin.time.Instant
import kotlin.time.toJavaInstant
import kotlin.time.toKotlinInstant
import kotlin.uuid.Uuid

sealed interface ImportResult {
    data class Done(val run: ImportRun) : ImportResult

    /** Nothing is stored. */
    data class Refused(val problem: FileProblem) : ImportResult
}

/**
 * @property deliveryIds the deliveries that this call made, or that an earlier call made without an answer
 * @property waiting the number of books with an ISBN that found no space. The user unpacks a delivery first.
 */
data class DeliveryResult(val deliveryIds: List<Uuid>, val waiting: Int)

/**
 * The imports of all accounts.
 *
 * Each function first asks the library if the account can add a book. An account that can't gets the error of the library, and the import reads and stores
 * nothing. The only exception is [deleteAccount]: the library doesn't know the account any more.
 */
class Imports(
    private val library: OwnLibrary,
    private val store: ImportStore,
    private val clock: Clock = Clock.System,
    private val limits: FileLimits = FileLimits(),
) {
    /** Returns `null` before the first import. */
    suspend fun source(accountId: Uuid, kind: SourceKind): ImportSource? {
        library.checkCanAddBooks(accountId)
        return store.find(accountId, kind)
    }

    /** Without the ones that have no import yet. */
    suspend fun sources(accountId: Uuid): List<ImportSource> {
        library.checkCanAddBooks(accountId)
        return SourceKind.entries.mapNotNull { store.find(accountId, it) }
    }

    /** Deletes everything of an account that `library` deleted. */
    suspend fun deleteAccount(accountId: Uuid) = store.deleteAccount(accountId, clock.nowInMicros())

    /** Reads an export file of Goodreads. The same file again changes nothing. */
    suspend fun importGoodreads(accountId: Uuid, file: ByteArray): ImportResult {
        library.checkCanAddBooks(accountId)
        val startedAt = clock.nowInMicros()
        val content = when (val read = readGoodreadsFile(file, limits)) {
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
                endedAt = clock.nowInMicros(),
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

    /**
     * Makes deliveries for the porter's trolley from the books that have an ISBN and weren't in a delivery yet. A book without an ISBN stays in its state.
     *
     * When a call to the library fails, the books that no delivery brings yet stay too. The next call goes on with them, and makes no delivery two times.
     */
    suspend fun deliver(accountId: Uuid, kind: SourceKind): DeliveryResult {
        library.checkCanAddBooks(accountId)
        if (store.find(accountId, kind) == null) return DeliveryResult(emptyList(), waiting = 0)
        var source = store.change(accountId, kind) { it.withLoads() }
        val deliveryIds = mutableListOf<Uuid>()
        val loads = source.entries.values.filter { it.isReadyForDelivery }.groupBy { checkNotNull(it.load).key }
        for ((key, entries) in loads) {
            val delivery = library.createDelivery(accountId, key, entries.mapNotNull { it.facts.isbn }) ?: break
            source = store.change(accountId, kind) { it.withDelivery(entries, delivery) }
            deliveryIds += delivery.id
        }
        return DeliveryResult(deliveryIds, waiting = source.entries.values.count { it.isReadyForDelivery })
    }
}

/** The current time with the precision of Postgres, so that a stored time and a returned time are equal. */
private fun Clock.nowInMicros(): Instant = now().toJavaInstant().truncatedTo(ChronoUnit.MICROS).toKotlinInstant()
