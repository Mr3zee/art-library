package io.github.mr3zee.artlibrary.sync

import io.github.mr3zee.artlibrary.domain.LibraryLimits
import io.github.mr3zee.artlibrary.sync.file.SkippedRow
import kotlin.time.Instant
import kotlin.uuid.Uuid

// The model of "Model" and "Identity and conflicts" in `docs/import-sync.md`. The functions here only compute: `ImportStore` keeps the result.

enum class SourceKind { GOODREADS }

enum class EntryState {
    /** The catalog didn't find the edition yet. */
    MATCHING,

    /** The book waits on the porter's trolley for the user. */
    IN_CRATE,

    /** The book is in the library or on the cart. */
    PLACED,

    /** The user doesn't want the book. */
    LEFT_OUT,

    /** The user removed the book from the room after the import. */
    REMOVED_HERE,
    ;

    fun canBecome(next: EntryState): Boolean = next in when (this) {
        MATCHING -> setOf(IN_CRATE)
        IN_CRATE -> setOf(PLACED, LEFT_OUT)
        PLACED -> setOf(REMOVED_HERE)
        LEFT_OUT, REMOVED_HERE -> setOf(IN_CRATE)
    }
}

/** What a new run says about an entry. */
enum class EntryChange { NEW, CHANGED, EQUAL }

/**
 * One book at the source.
 *
 * @property sourceId the ID at the source. An account has one entry for each source and ID, so a second import makes no second book.
 * @property facts the last values that the user has, or can have, in the room
 * @property load the delivery that brings the book, or will bring it
 * @property newFacts only for a book in the room: newer values of the source that the user didn't answer yet. The import never changes such a book itself.
 */
data class ImportEntry(
    val id: Uuid,
    val sourceId: String,
    val facts: BookFacts,
    val newFacts: BookFacts? = null,
    val state: EntryState = EntryState.MATCHING,
    val load: Load? = null,
) {
    /** The book has an ISBN and waits for its delivery. */
    val isReadyForDelivery: Boolean get() = state == EntryState.MATCHING && facts.isbn != null

    fun movedTo(next: EntryState): ImportEntry {
        check(state.canBecome(next)) { "An entry can't go from $state to $next" }
        return copy(state = next)
    }

    /** Takes the values of a new run. The state stays, so a book that the user left out or removed doesn't come back. */
    fun updated(latest: BookFacts): ImportEntry {
        val known = latest.withReadIdsOf(facts)
        return when {
            state != EntryState.PLACED -> copy(facts = known)
            known == facts -> copy(newFacts = null)
            else -> copy(newFacts = known)
        }
    }

    /** The ID at the source names the book, so it isn't here. */
    override fun toString(): String = "ImportEntry($id, $state)"
}

/**
 * The place of an entry in a delivery of the library service.
 *
 * @property key the entry has it before the delivery exists, so a second try after a lost answer finds the delivery of the first one
 * @property lineId the item on the shelf gets this ID later. `null` until the library answered.
 */
data class Load(val key: String, val deliveryId: Uuid? = null, val lineId: Uuid? = null)

/** A single read stays the same read when its date changes. */
private fun BookFacts.withReadIdsOf(old: BookFacts): BookFacts {
    val read = reads.singleOrNull() ?: return this
    val oldRead = old.reads.singleOrNull() ?: return this
    return copy(reads = listOf(read.copy(id = oldRead.id)))
}

enum class RunResult {
    COMPLETE,

    /** An earlier run had exactly this file, so nothing changed. */
    SAME_FILE,
}

/**
 * One line of the journal.
 *
 * @property fileHash SHA-256 of the file, in hexadecimal digits. The service doesn't keep the file.
 * @property changes the entries of this run by their [ImportEntry.sourceId]. Empty for [RunResult.SAME_FILE].
 * @property skipped the rows that the parser can't read
 * @property isEncodingGuess the user checks some titles
 */
data class ImportRun(
    val id: Uuid,
    val startedAt: Instant,
    val endedAt: Instant,
    val fileHash: String,
    val result: RunResult,
    val changes: Map<String, EntryChange>,
    val skipped: List<SkippedRow>,
    val isEncodingGuess: Boolean,
) {
    fun count(change: EntryChange): Int = changes.values.count { it == change }

    override fun toString(): String = "ImportRun($id, $result)"
}

/**
 * One service of one account: a series of files.
 *
 * @property runs the oldest one is first
 * @property entries by their [ImportEntry.sourceId], in the order of the first file that had them
 */
data class ImportSource(val id: Uuid, val kind: SourceKind, val runs: List<ImportRun> = emptyList(), val entries: Map<String, ImportEntry> = emptyMap()) {
    fun hasFile(hash: String): Boolean = runs.any { it.fileHash == hash }

    /**
     * Compares the books of a file with the entries. An entry that isn't in the file stays, because a user can export a part of the library.
     *
     * @param books by the ID at the source
     */
    fun compare(books: Map<String, BookFacts>): Comparison {
        val merged = LinkedHashMap(entries)
        val changes = books.mapValues { (sourceId, facts) ->
            val old = entries[sourceId]
            val entry = old?.updated(facts) ?: ImportEntry(Uuid.random(), sourceId, facts)
            merged[sourceId] = entry
            when (old) {
                null -> EntryChange.NEW
                entry -> EntryChange.EQUAL
                else -> EntryChange.CHANGED
            }
        }
        return Comparison(merged, changes)
    }

    /** Gives a load to each book that is ready for a delivery and has none. A load has as many books as one delivery can have. */
    fun withLoads(): ImportSource {
        val loads = entries.values.filter { it.isReadyForDelivery && it.load == null }.chunked(LibraryLimits.MAX_LINES_OF_LIST)
            .flatMap { entries -> Load(Uuid.random().toHexString()).let { load -> entries.map { it.copy(load = load) } } }
        return copy(entries = entries + loads.associateBy { it.sourceId })
    }

    /**
     * Puts the books of a load into the crate.
     *
     * An entry without a line in the delivery stays, and the next delivery brings it. This happens after a lost answer, when the ISBN changed or the user
     * took the line away in the meantime. A book on the list two times is better than a book that is lost.
     *
     * @param sent the entries of the load, with the ISBNs that the library got
     */
    fun withDelivery(sent: List<ImportEntry>, delivery: CreatedDelivery): ImportSource {
        val lines = delivery.lines.groupByTo(mutableMapOf(), { it.text }, { it.id })
        val updated = sent.mapNotNull { old ->
            // Another call was faster.
            val entry = entries.getValue(old.sourceId).takeIf { it.state == EntryState.MATCHING && it.load == old.load } ?: return@mapNotNull null
            val lineId = lines[old.facts.isbn?.value]?.removeFirstOrNull() ?: return@mapNotNull entry.copy(load = null)
            entry.movedTo(EntryState.IN_CRATE).copy(load = entry.load?.copy(deliveryId = delivery.id, lineId = lineId))
        }
        return copy(entries = entries + updated.associateBy { it.sourceId })
    }

    override fun toString(): String = "ImportSource($id, $kind)"

    class Comparison(val entries: Map<String, ImportEntry>, val changes: Map<String, EntryChange>)
}
